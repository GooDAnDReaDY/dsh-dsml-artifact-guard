import { isIP } from 'node:net';

function normalizedAddress(value) {
  if (typeof value !== 'string') return '';
  let address = value.trim().toLowerCase();
  if (address.startsWith('[') && address.endsWith(']')) address = address.slice(1, -1);
  if (isIP(address) === 6) {
    try {
      address = new URL(`http://[${address}]/`).hostname.slice(1, -1);
    } catch {
      return '';
    }
  }
  return address;
}

function mappedIpv4(address) {
  if (!address.startsWith('::ffff:')) return '';
  const candidate = address.slice(7);
  if (isIP(candidate) === 4) return candidate;
  const words = candidate.split(':');
  const isHexWord = (word) => word.length > 0 && word.length <= 4
    && [...word].every((char) => '0123456789abcdef'.includes(char));
  if (words.length !== 2 || !words.every(isHexWord)) return '';
  const high = Number.parseInt(words[0], 16);
  const low = Number.parseInt(words[1], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

function header(request, name) {
  const value = request?.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

export function isLoopback(value) {
  const address = normalizedAddress(value);
  if (address === 'localhost' || address === 'localhost.') return true;
  const ipv4 = isIP(address) === 4 ? address : mappedIpv4(address);
  if (ipv4) return Number(ipv4.split('.')[0]) === 127;
  return isIP(address) === 6 && address === '::1';
}

export function isPrivateLan(value) {
  const address = normalizedAddress(value);
  const ipv4 = isIP(address) === 4 ? address : mappedIpv4(address);
  if (!ipv4) return false;
  const [first, second] = ipv4.split('.').map(Number);
  return first === 10
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

export function checkRequestMethod(req, expected = 'POST') {
  return Boolean(req && req.method === expected);
}

export function getConnection(ctx) {
  try {
    const fromCtx = ctx?.reflect?.get
      ? (ctx.reflect.get('connection') || ctx?.connection)
      : (ctx?.get ? (ctx.get('connection') || ctx?.connection) : Reflect.get(ctx || {}, 'connection'));
    if (fromCtx) return fromCtx;
    if (ctx?.root) {
      return getConnection(ctx.root);
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function isLocalOrLanHost(hostHeader) {
  if (!hostHeader) return true;
  try {
    const url = new URL(`http://${hostHeader}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    return isLoopback(url.hostname) || isPrivateLan(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Validates HTTP requests against DSH core session authentication (`connection.requestRejection`)
 * when available, falling back strictly to loopback + local/same-origin checks otherwise.
 */
export function isTrustedRequest(request, {
  targetCtx = null,
  requiredHeader = null,
  requireHeaderOnOmittedMethod = false,
  requireLoopbackOnMutation = false,
} = {}, admittedPeer = undefined) {
  const method = request?.method;
  const isRead = method === 'GET' || method === 'HEAD';
  const isMutating = method === 'POST' || (method === undefined && requireHeaderOnOmittedMethod);

  if (admittedPeer !== undefined) {
    const owner = Boolean(admittedPeer) && admittedPeer.principal?.kind === 'owner';
    if (!owner) return false;
    if (isMutating && requireLoopbackOnMutation && !isLoopback(request?.socket?.remoteAddress)) return false;
    if (isMutating && requiredHeader && header(request, requiredHeader) !== '1') return false;
    return true;
  }

  // Never admit explicit cross-site browser fetches even if a connection service is permissive
  const site = header(request, 'sec-fetch-site');
  if (isMutating) {
    if (site !== undefined && site !== 'same-origin') return false;
  } else if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    return false;
  }

  // Mutating operations that change server state (e.g. package updates) strictly require loopback (#84)
  if (isMutating && requireLoopbackOnMutation) {
    const remoteAddr = request?.socket?.remoteAddress;
    if (!isLoopback(remoteAddr)) return false;
  }

  const conn = getConnection(targetCtx);
  let hasCoreAuth = Boolean(conn && typeof conn.requestRejection === 'function');
  if (hasCoreAuth) {
    let rejection;
    try {
      rejection = conn.requestRejection(request);
    } catch {
      return false;
    }
    if (rejection !== undefined) return false;
  } else if (conn && typeof conn.isTrustedRequest === 'function') {
    // 0.3.x removed requestRejection; the deployment source policy is the core gate (#117).
    let trusted = false;
    try {
      trusted = conn.isTrustedRequest(request) === true;
    } catch {
      return false;
    }
    if (!trusted) return false;
    hasCoreAuth = true;
  } else {
    if (!isLoopback(request?.socket?.remoteAddress)) return false;
    const origin = header(request, 'origin');
    const isDesktopApp = origin === 'dsh-app://app' || origin === 'dsh-app://app/';
    if (!isDesktopApp) {
      // Headerless reads (curl, systemd probes, local scripts) are legitimate loopback traffic (#117).
      const headerlessRead = isRead && site === undefined;
      if (!headerlessRead && site !== 'same-origin' && (!isRead || site !== 'none')) return false;
      if (!isLocalOrLanHost(header(request, 'host'))) return false;
    }
  }

  if (isMutating) {
    if (requiredHeader && header(request, requiredHeader) !== '1') return false;
    const origin = header(request, 'origin');
    const host = header(request, 'host');
    if (origin === undefined || host === undefined) return false;
    try {
      const url = new URL(origin);
      if (url.protocol === 'dsh-app:' && url.hostname === 'app') {
        return isLoopback(request?.socket?.remoteAddress);
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
      if (url.host.toLowerCase() !== host.toLowerCase()) return false;
      if (!hasCoreAuth && !isLoopback(url.hostname) && !isPrivateLan(url.hostname)) return false;
      return true;
    } catch {
      return false;
    }
  }

  return true;
}

