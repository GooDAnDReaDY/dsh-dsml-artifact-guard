import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRequestMethod, isLoopback, isTrustedRequest } from './request-trust.js';
import { compareSemver, satisfiesDshRange } from './semver-range.js';

export { isLoopback };

const UPDATE_HEADER = 'x-dsh-plugin-update';
const UPDATE_TIMEOUT_MS = 10 * 60000;
const VERSION_CACHE_MS = 5 * 60000;
let latestCache;
const previousVersions = new Map();

export function isTrustedUpdateRequest(request, targetCtx = null, peer = undefined) {
  return isTrustedRequest(request, {
    targetCtx,
    requiredHeader: UPDATE_HEADER,
    requireHeaderOnOmittedMethod: true,
    requireLoopbackOnMutation: true,
  }, peer);
}

function validProfileName(value) {
  return typeof value === 'string' && value !== '' && value !== '.' && value !== '..'
    && !value.includes('/') && !value.includes('\\') && !/[\0-\x1f\x7f]/.test(value);
}

function profileNameFromArgv(argv) {
  for (let index = 2; index < argv.length; index += 1) {
    if (argv[index] === '--profile') return argv[index + 1];
    if (argv[index]?.startsWith('--profile=')) return argv[index].slice('--profile='.length);
  }
  // DSH profile subcommand: `dsh web`, `dsh desktop`, ...
  if (argv[2] === 'web' || argv[2] === 'desktop') return argv[2];
  return undefined;
}

function realOrSelf(value) {
  try {
    return realpathSync(value);
  } catch {
    return value;
  }
}

function findDshCliEntry(value, cwd) {
  if (typeof value !== 'string' || value === '') return undefined;
  const resolved = value.startsWith('file:') ? fileURLToPath(value) : resolve(cwd, value);
  if (!existsSync(resolved)) return undefined;
  const entry = realOrSelf(resolved);
  for (let directory = dirname(entry); ; directory = dirname(directory)) {
    const manifestPath = resolve(directory, 'package.json');
    if (existsSync(manifestPath)) {
      let manifest = null;
      try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      } catch {
        manifest = null;
      }
      if (manifest) {
        const bin = typeof manifest.bin === 'string'
          ? manifest.bin
          : (typeof manifest.bin === 'object' && manifest.bin !== null ? manifest.bin.dsh : undefined);
        if (manifest.name === '@deepseek-ai/dsh' && typeof bin === 'string'
          && !isAbsolute(bin) && realOrSelf(resolve(directory, bin)) === entry) {
          return entry;
        }
      }
    }
    const parent = dirname(directory);
    if (parent === directory) return undefined;
  }
}

export function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    // SemVer numeric identifiers are unbounded; keep them as decimal strings
    // so core version components never lose precision through Number().
    major: match[1],
    minor: match[2],
    patch: match[3],
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

function compareNumericIdentifiers(a, b) {
  const left = a.replace(/^0+/, '') || '0';
  const right = b.replace(/^0+/, '') || '0';
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function compareIdentifiers(a, b) {
  const isNumeric = (value) => value.length > 0
    && [...value].every((char) => char >= '0' && char <= '9');
  const aIsNum = isNumeric(a);
  const bIsNum = isNumeric(b);
  if (aIsNum && bIsNum) {
    const left = a.replace(/^0+/, '') || '0';
    const right = b.replace(/^0+/, '') || '0';
    if (left.length !== right.length) return left.length < right.length ? -1 : 1;
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  }
  if (aIsNum) return -1;
  if (bIsNum) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function isNewerVersion(current, latest) {
  const c = parseSemver(current);
  const l = parseSemver(latest);
  if (!c || !l) return false;
  for (const key of ['major', 'minor', 'patch']) {
    const diff = compareNumericIdentifiers(l[key], c[key]);
    if (diff !== 0) return diff > 0;
  }
  if (c.prerelease.length === 0 && l.prerelease.length === 0) return false;
  if (c.prerelease.length === 0) return false;
  if (l.prerelease.length === 0) return true;
  const len = Math.max(c.prerelease.length, l.prerelease.length);
  for (let idx = 0; idx < len; idx += 1) {
    if (c.prerelease[idx] === undefined) return true;
    if (l.prerelease[idx] === undefined) return false;
    const diff = compareIdentifiers(l.prerelease[idx], c.prerelease[idx]);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

export function runtime(options = {}) {
  const env = options.env ?? process.env;
  const argv = options.argv ?? process.argv;
  const cwd = options.cwd ?? process.cwd();
  const dshHome = isAbsolute(env.DSH_HOME ?? '') ? env.DSH_HOME : resolve(homedir(), '.dsh');

  let profileName;
  let profileDir;
  if (isAbsolute(env.DSH_PROFILE_DIR ?? '')) {
    const candidate = resolve(env.DSH_PROFILE_DIR);
    if (validProfileName(basename(candidate))) {
      profileDir = candidate;
      profileName = basename(candidate);
    }
  }
  if (!profileName) {
    const selected = profileNameFromArgv(argv);
    if (validProfileName(selected)) profileName = selected;
    else if (validProfileName(env.DSH_PROFILE)) profileName = env.DSH_PROFILE;
  }
  if (!profileName) {
    const directPatch = resolve(cwd, 'cordis.patch.yml');
    const directConfig = resolve(cwd, 'cordis.yml');
    if (existsSync(directPatch) || existsSync(directConfig)) profileName = basename(cwd);
  }
  if (!profileName) profileName = 'web';
  if (!profileDir) profileDir = resolve(dshHome, 'profiles', profileName);

  return { profileName, profileDir, cliEntry: findDshCliEntry(argv[1], cwd) };
}

export async function getLatestReleaseInfo(packageName, registry = 'https://registry.npmjs.org', { fetchFn = fetch } = {}) {
  if (latestCache && latestCache.packageName === packageName && latestCache.registry === registry && latestCache.expiresAt > Date.now()) {
    return { version: latestCache.version, enginesDsh: latestCache.enginesDsh ?? null };
  }
  const cleanRegistry = registry.replace(/\/+$/, '');
  const url = `${cleanRegistry}/${packageName.replace('/', '%2f')}/latest`;
  try {
    const res = await fetchFn(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return undefined;
    const value = await res.json();
    if (typeof value.version !== 'string' || value.version === '') return undefined;
    const enginesDsh = typeof value?.engines?.dsh === 'string' ? value.engines.dsh : null;
    latestCache = { packageName, registry, version: value.version, enginesDsh, expiresAt: Date.now() + VERSION_CACHE_MS };
    return { version: value.version, enginesDsh };
  } catch {
    return undefined;
  }
}

export async function latestVersion(packageName, registry = 'https://registry.npmjs.org', { fetchFn = fetch } = {}) {
  const info = await getLatestReleaseInfo(packageName, registry, { fetchFn });
  return info?.version;
}

export function detectHostDshVersion(target = runtime(), override = undefined) {
  if (typeof override === 'string' && override.trim()) return override.trim();
  if (typeof target?.hostDshVersion === 'string' && target.hostDshVersion.trim()) return target.hostDshVersion.trim();
  const candidates = [];
  if (typeof target?.cliEntry === 'string' && target.cliEntry) {
    let directory = dirname(realOrSelf(target.cliEntry));
    for (;;) {
      candidates.push(resolve(directory, 'package.json'));
      const parent = dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  }
  if (typeof target?.profileDir === 'string' && target.profileDir) {
    candidates.push(resolve(target.profileDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'));
  }
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const manifest = JSON.parse(readFileSync(candidate, 'utf8'));
      if (manifest?.name === '@deepseek-ai/dsh' && typeof manifest.version === 'string' && manifest.version.trim()) {
        return manifest.version.trim();
      }
    } catch (error) {
      void error;
    }
  }
  return null;
}

export async function getPublishedVersions(packageName, registry = 'https://registry.npmjs.org', { fetchFn = fetch } = {}) {
  const cleanRegistry = registry.replace(/\/+$/, '');
  const url = `${cleanRegistry}/${packageName.replace('/', '%2f')}`;
  try {
    const res = await fetchFn(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return {};
    const value = await res.json();
    const source = value && typeof value === 'object' && value.versions && typeof value.versions === 'object' ? value.versions : {};
    const out = {};
    for (const [version, meta] of Object.entries(source)) {
      if (!parseSemver(version)) continue;
      const enginesDsh = typeof meta?.engines?.dsh === 'string' ? meta.engines.dsh : null;
      out[version] = { enginesDsh };
    }
    return out;
  } catch {
    return {};
  }
}

export async function getRollbackVersion(packageName, current, hostVersion, registry = 'https://registry.npmjs.org', { fetchFn = fetch, previousVersion = null } = {}) {
  const versions = await getPublishedVersions(packageName, registry, { fetchFn });
  const isCompatible = (entry) => !(entry?.enginesDsh && hostVersion) || satisfiesDshRange(hostVersion, entry.enginesDsh);
  if (typeof previousVersion === 'string' && parseSemver(previousVersion) && parseSemver(previousVersion).prerelease.length === 0
    && compareSemver(previousVersion, current) < 0) {
    const meta = versions[previousVersion];
    if (!meta || isCompatible(meta)) return previousVersion;
  }
  const candidates = Object.entries(versions)
    .filter(([version]) => {
      const parsed = parseSemver(version);
      return parsed && parsed.prerelease.length === 0 && compareSemver(version, current) < 0;
    })
    .filter(([, meta]) => isCompatible(meta))
    .map(([version]) => version)
    .sort((a, b) => compareSemver(b, a));
  return candidates[0] ?? null;
}

export async function currentVersion(manifestUrl) {
  const raw = await readFile(manifestUrl, 'utf8');
  const value = JSON.parse(raw);
  if (typeof value.version !== 'string' || value.version === '') throw new Error('Cannot read current plugin version.');
  return value.version;
}

export async function getUpdateStatus(options, target = runtime(), { fetchFn = fetch, hostDshVersion = undefined } = {}) {
  const current = await currentVersion(options.manifestUrl);
  const registry = options.registry ?? 'https://registry.npmjs.org';
  const latestInfo = await getLatestReleaseInfo(options.packageName, registry, { fetchFn });
  const latest = latestInfo?.version;
  const hostVersion = detectHostDshVersion(target, hostDshVersion);
  const latestEnginesDsh = latestInfo?.enginesDsh ?? null;
  const engineCompatible = hostVersion !== null && latestEnginesDsh !== null
    ? satisfiesDshRange(hostVersion, latestEnginesDsh)
    : null;
  const rollbackVersion = latest === undefined
    ? null
    : await getRollbackVersion(options.packageName, current, hostVersion, registry, {
      fetchFn,
      previousVersion: options.previousVersion ?? previousVersions.get(options.packageName) ?? null,
    });
  return {
    packageName: options.packageName,
    currentVersion: current,
    ...(latest === undefined ? {} : { latestVersion: latest }),
    latestCheckFailed: latest === undefined,
    updateAvailable: latest !== undefined && isNewerVersion(current, latest),
    profileName: target.profileName,
    canAutoUpdate: target.cliEntry !== undefined,
    hostDshVersion: hostVersion,
    latestEnginesDsh,
    engineCompatible,
    rollbackVersion,
  };
}

export async function installExact(target, packageSpec, options = {}, { spawnFn = spawn } = {}) {
  if (target.cliEntry === undefined) throw new Error('Automatic update is unavailable in this runtime.');
  if (!existsSync(target.profileDir)) throw new Error(`DSH profile directory not found: ${target.profileDir}`);
  return new Promise((resolvePromise, reject) => {
    const args = [
      target.cliEntry, 'plugin', '--profile', target.profileName, 'add',
      packageSpec,
      `--registry=${options.registry ?? 'https://registry.npmjs.org/'}`,
    ];
    const child = spawnFn(process.execPath, args, {
      cwd: target.profileDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    let detail = '';
    let spawnError;
    let timedOut = false;
    let killTimer;
    child.stdout?.on('data', chunk => { detail = (detail + String(chunk)).slice(-4000); });
    child.stderr?.on('data', chunk => { detail = (detail + String(chunk)).slice(-4000); });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch (error) { detail = (detail + ` kill SIGTERM: ${String(error)}`).slice(-4000); }
      // Keep the caller's per-handler install lock until the process actually
      // closes; otherwise another POST can start a second install while this
      // process is still running after a timeout.
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch (error) { detail = (detail + ` kill SIGKILL: ${String(error)}`).slice(-4000); }
      }, options.killGraceMs ?? 5000);
      killTimer.unref?.();
    }, options.timeoutMs ?? UPDATE_TIMEOUT_MS);
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (timedOut) {
        reject(new Error('Update timed out; use the normal DSH update flow.'));
      } else if (spawnError) {
        reject(spawnError);
      } else if (code === 0) {
        resolvePromise();
      } else {
        reject(new Error(detail.trim() || `Update exited with code ${String(code)}.`));
      }
    });
  });
}

async function readRequestJson(req) {
  if (Object.prototype.hasOwnProperty.call(req || {}, 'body')) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) {
      try { return JSON.parse(req.body); } catch { return {}; }
    }
  }
  if (typeof req?.on === 'function') {
    return await new Promise((resolvePromise) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        size += buffer.length;
        if (size <= 16 * 1024) chunks.push(buffer);
      });
      req.on('end', () => {
        if (size > 16 * 1024) { resolvePromise({}); return; }
        try { resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolvePromise({}); }
      });
      req.on('error', () => resolvePromise({}));
    });
  }
  return {};
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export function registerPluginUpdater(ctx, options = {}, { spawnFn = spawn, fetchFn = fetch } = {}) {
  let installing = false;
  return ctx.webServer.register({
    kind: 'exact',
    path: options.endpoint || '/api/dsh-dsml-artifact-guard/update',
    handler: async (req, res, peer) => {
      try {
        if (!isTrustedUpdateRequest(req, ctx, peer)) {
          ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] Rejected untrusted or non-loopback updater request: method=${req?.method} remote=${req?.socket?.remoteAddress}`);
          sendJson(res, 403, { ok: false, error: 'Untrusted or cross-origin request rejected.' });
          return;
        }
        const target = typeof options.getTarget === 'function' ? options.getTarget() : (options.target || runtime());
        const statusOptions = { fetchFn, hostDshVersion: options.hostDshVersion };
        if (req.method === 'GET' || req.method === 'HEAD') {
          const payload = await getUpdateStatus(options, target, statusOptions);
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
          return;
        }
        if (!checkRequestMethod(req, 'POST')) {
          res.writeHead(405, { allow: 'GET, HEAD, POST' });
          res.end();
          return;
        }
        if (installing) {
          sendJson(res, 409, { ok: false, error: 'This plugin is already updating.' });
          return;
        }
        installing = true;
        try {
          const requestBody = await readRequestJson(req);
          const action = requestBody?.action === 'rollback' ? 'rollback' : 'update';
          const before = await getUpdateStatus(options, target, statusOptions);
          if (action === 'rollback') {
            const targetVersion = requestBody.targetVersion;
            const parsedTarget = typeof targetVersion === 'string' ? parseSemver(targetVersion) : null;
            const versions = await getPublishedVersions(options.packageName, options.registry ?? 'https://registry.npmjs.org', { fetchFn });
            if (!parsedTarget || !Object.prototype.hasOwnProperty.call(versions, targetVersion)
              || compareSemver(targetVersion, before.currentVersion) >= 0) {
              sendJson(res, 400, { ok: false, error: 'Invalid rollback target version.' });
              return;
            }
            const targetEngine = versions[targetVersion]?.enginesDsh;
            if (targetEngine && before.hostDshVersion && !satisfiesDshRange(before.hostDshVersion, targetEngine)) {
              sendJson(res, 400, { ok: false, error: 'Rollback target is not compatible with this DSH version.' });
              return;
            }
            ctx.logger?.info?.(`[dsh-dsml-artifact-guard] Rolling back ${options.packageName}@${before.currentVersion} to ${targetVersion} on profile ${target.profileName}`);
            await installExact(target, `${options.packageName}@${targetVersion}`, options, { spawnFn });
            sendJson(res, 200, {
              ...before,
              ok: true,
              rollback: true,
              updated: true,
              updatedVersion: targetVersion,
              previousVersion: before.currentVersion,
              restartRequired: true,
            });
            return;
          }
          if (before.latestVersion === undefined) {
            sendJson(res, 503, { ok: false, error: 'The latest version is temporarily unavailable.' });
            return;
          }
          if (!before.updateAvailable) {
            sendJson(res, 200, { ...before, ok: true, updated: false, message: 'Already up to date.' });
            return;
          }
          if (before.engineCompatible === false) {
            sendJson(res, 409, {
              ...before,
              ok: false,
              error: 'The latest version requires a different DSH version.',
              engineCompatible: false,
            });
            return;
          }
          ctx.logger?.info?.(`[dsh-dsml-artifact-guard] Installing update ${options.packageName}@${before.latestVersion} on profile ${target.profileName}`);
          await installExact(target, `${options.packageName}@${before.latestVersion}`, options, { spawnFn });
          previousVersions.set(options.packageName, before.currentVersion);
          sendJson(res, 200, {
            ...before,
            ok: true,
            updated: true,
            updatedVersion: before.latestVersion,
            restartRequired: true,
          });
        } finally {
          installing = false;
        }
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] plugin updater failed: ${String(error)}`);
        sendJson(res, 503, { ok: false, error: 'Plugin update failed; see server logs.' });
      }
    },
  });
}

