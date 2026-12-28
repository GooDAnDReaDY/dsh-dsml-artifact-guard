import { checkRequestMethod, isTrustedRequest } from './request-trust.js';
import { isTrustedTelemetryRequest } from './telemetry.js';

const MAX_CAPTURED = 3;
const MAX_CHUNKS_PER_STREAM = 500;
const MAX_TOTAL_BYTES = 128 * 1024;
const CAPTURE_TTL_MS = 5 * 60 * 1000;
const CAPTURE_HEADER = 'x-dsh-plugin-capture';

function safeTagTokens(text) {
  const tags = [];
  const re = /<[^>]*(?:DSML|think|thinking|reasoning|thought|tool_calls?|function_calls|invoke|parameter)[^>]*>/gi;
  let match;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const closing = /^<\s*\//.test(raw);
    const plain = raw.match(/^<\s*\/?\s*(think|thinking|reasoning|thought|tool_calls?|function_calls|invoke|parameter)\b/i);
    const name = plain ? plain[1].toLowerCase() : (raw.includes('DSML') || raw.includes('｜') ? 'DSML' : 'tag');
    tags.push(`<${closing ? '/' : ''}${name}>`);
  }
  return tags;
}

export function anonymizeText(value) {
  const text = typeof value === 'string' ? value : '';
  const tags = safeTagTokens(text);
  const bounds = `${text.includes('`') ? '`' : ''}${/[<>]/.test(text) ? '<>' : ''}`;
  return `[text:${text.length}]${tags.length ? `[tags:${tags.join('')}]` : ''}[bounds:${bounds}]`;
}

function anonymizeToolArguments(value) {
  let size = 0;
  if (typeof value === 'string') size = value.length;
  else {
    try { size = JSON.stringify(value ?? '').length; } catch { size = 0; }
  }
  return `[args:${size}]`;
}

function anonymizeToolField(label, value) {
  return `[${label}:${String(value).length}]`;
}

function anonymizeReason(reason) {
  if (!reason || typeof reason !== 'object') return reason === undefined ? undefined : '[reason]';
  return typeof reason.kind === 'string' ? { kind: reason.kind } : {};
}

export function anonymizeChunk(chunk) {
  if (!chunk || typeof chunk !== 'object') return chunk;
  const type = String(chunk.type || 'unknown');
  const out = { type };
  if (typeof chunk.index === 'number' && Number.isSafeInteger(chunk.index)) out.index = chunk.index;
  if (type === 'block-start') {
    if (typeof chunk.blockType === 'string') out.blockType = chunk.blockType;
    if (chunk.replayState !== undefined) out.hasReplayState = true;
    return out;
  }
  if (type === 'text-delta' || type === 'reasoning-delta') {
    out.text = anonymizeText(chunk.text);
    return out;
  }
  if (type === 'tool-call-delta') {
    if (chunk.id !== undefined) out.id = anonymizeToolField('id', chunk.id);
    if (chunk.name !== undefined) out.name = anonymizeToolField('name', chunk.name);
    out.argumentsDelta = anonymizeToolArguments(chunk.argumentsDelta);
    return out;
  }
  if (type === 'block-end') {
    const block = chunk.block;
    if (block && typeof block === 'object') {
      if (block.type === 'text' || block.type === 'reasoning') {
        out.block = { type: block.type, text: anonymizeText(block.text) };
      } else if (block.type === 'tool-call') {
        out.block = {
          type: 'tool-call',
          ...(block.id !== undefined ? { id: anonymizeToolField('id', block.id) } : {}),
          ...(block.name !== undefined ? { name: anonymizeToolField('name', block.name) } : {}),
          arguments: anonymizeToolArguments(block.arguments),
        };
      } else {
        out.block = { type: String(block.type || 'unknown') };
      }
    }
    if (chunk.replayState !== undefined) out.hasReplayState = true;
    return out;
  }
  if (type === 'finish') {
    const reason = anonymizeReason(chunk.reason);
    if (reason !== undefined) out.reason = reason;
    if (chunk.replayState !== undefined) out.hasReplayState = true;
    return out;
  }
  if (type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
    out.usage = {};
    for (const [key, value] of Object.entries(chunk.usage)) {
      if (typeof value === 'number' && Number.isFinite(value)) out.usage[key] = value;
    }
  }
  if (Array.isArray(chunk.items)) out.items = chunk.items.slice(0, 5).map(() => '[item]');
  return out;
}

function clampStreams(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(MAX_CAPTURED, Math.trunc(n)));
}

export function createCaptureRecorder({
  maxCaptured = MAX_CAPTURED,
  maxChunksPerStream = MAX_CHUNKS_PER_STREAM,
  maxTotalBytes = MAX_TOTAL_BYTES,
  ttlMs = CAPTURE_TTL_MS,
} = {}) {
  let enabled = false;
  let remaining = 0;
  let expiresAt = null;
  let captures = [];
  let sequence = 0;

  const expireIfNeeded = () => {
    if (enabled && expiresAt !== null && Date.now() >= expiresAt) {
      enabled = false;
      remaining = 0;
      expiresAt = null;
    }
  };
  const totalBytes = () => captures.reduce((sum, item) => sum + (item.bytes || 0), 0);
  const trimCaptures = () => {
    while (captures.length > maxCaptured) captures.shift();
    while (captures.length > 0 && totalBytes() > maxTotalBytes) captures.shift();
  };

  return {
    isEnabled() {
      expireIfNeeded();
      return enabled && remaining > 0;
    },
    enable(streams = 1) {
      remaining = clampStreams(streams);
      enabled = true;
      expiresAt = Date.now() + ttlMs;
      return this.status();
    },
    disable() {
      enabled = false;
      remaining = 0;
      expiresAt = null;
      return this.status();
    },
    reset() {
      enabled = false;
      remaining = 0;
      expiresAt = null;
      captures = [];
      sequence = 0;
      return this.status();
    },
    commitStream(chunks = [], { truncated = false, streamId = null } = {}) {
      expireIfNeeded();
      if (!enabled || remaining <= 0) return null;
      const capture = {
        id: streamId || `capture_${++sequence}`,
        capturedAt: new Date().toISOString(),
        truncated: Boolean(truncated),
        chunks: chunks.slice(0, maxChunksPerStream),
      };
      capture.bytes = Buffer.byteLength(JSON.stringify(capture), 'utf8');
      captures.push(capture);
      trimCaptures();
      remaining -= 1;
      if (remaining <= 0) {
        enabled = false;
        remaining = 0;
        expiresAt = null;
      }
      return capture;
    },
    maxChunksPerStream,
    maxTotalBytes,
    maxCaptured,
    status() {
      expireIfNeeded();
      return {
        enabled,
        remaining,
        expiresAt: enabled ? expiresAt : null,
        maxCaptured,
        maxChunks: maxChunksPerStream,
        maxBytes: maxTotalBytes,
        totalBytes: totalBytes(),
        captures: captures.map((item) => ({ ...item, chunks: [...item.chunks] })),
      };
    },
    getCaptures() {
      return this.status().captures;
    },
  };
}

export const captureRecorder = createCaptureRecorder();

export async function* captureStream(source, recorder = captureRecorder) {
  if (!recorder || typeof recorder.isEnabled !== 'function' || !recorder.isEnabled()) {
    yield* source;
    return;
  }
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  try {
    for await (const chunk of source) {
      if (!truncated && recorder.isEnabled()) {
        const skeleton = anonymizeChunk(chunk);
        const chunkBytes = Buffer.byteLength(JSON.stringify(skeleton), 'utf8');
        if (chunks.length >= recorder.maxChunksPerStream || bytes + chunkBytes > recorder.maxTotalBytes) {
          truncated = true;
        } else {
          chunks.push(skeleton);
          bytes += chunkBytes;
        }
      }
      yield chunk;
    }
  } finally {
    recorder.commitStream(chunks, { truncated });
  }
}

async function readJsonBody(req, maxBytes = 8 * 1024) {
  if (req && Object.prototype.hasOwnProperty.call(req, 'body')) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) {
      if (Buffer.byteLength(req.body) > maxBytes) return {};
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
        if (size <= maxBytes) chunks.push(buffer);
      });
      req.on('end', () => {
        if (size > maxBytes) { resolvePromise({}); return; }
        try { resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolvePromise({}); }
      });
      req.on('error', () => resolvePromise({}));
    });
  }
  return {};
}

export function registerPluginCapture(ctx, {
  endpoint = '/api/dsh-dsml-artifact-guard/capture',
  recorder = captureRecorder,
} = {}) {
  return ctx.webServer.register({
    kind: 'exact',
    path: endpoint,
    handler: async (req, res, peer) => {
      try {
        const isRead = checkRequestMethod(req, 'GET') || checkRequestMethod(req, 'HEAD');
        const isWrite = checkRequestMethod(req, 'POST');
        if (!isRead && !isWrite) {
          res.writeHead(405, { allow: 'GET, HEAD, POST' });
          res.end();
          return;
        }
        if (isRead) {
          if (!isTrustedTelemetryRequest(req, ctx, peer)) {
            res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin capture request.' }));
            return;
          }
          const payload = recorder.status();
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true, ...payload }));
          return;
        }
        const trusted = isTrustedRequest(req, {
          targetCtx: ctx,
          requiredHeader: CAPTURE_HEADER,
          requireHeaderOnOmittedMethod: false,
          requireLoopbackOnMutation: true,
        }, peer);
        if (!trusted) {
          res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'Rejected untrusted capture control request.' }));
          return;
        }
        const body = await readJsonBody(req);
        if (body?.action === 'disable') recorder.disable();
        else if (body?.action === 'reset') recorder.reset();
        else recorder.enable(body?.streams ?? 1);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ ok: true, ...recorder.status() }));
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] capture error: ${String(error)}`);
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Internal capture error' }));
      }
    },
  });
}
