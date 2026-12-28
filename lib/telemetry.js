import fs from 'node:fs';
import path from 'node:path';
import { checkRequestMethod, getConnection, isTrustedRequest } from './request-trust.js';

export { getConnection };

const STATS_HEADER = 'x-dsh-plugin-stats';
const MAX_RECENT_EVENTS = 20;
const MAX_TARGETS = 50;
const TELEMETRY_FILE = 'dsh-dsml-artifact-guard-telemetry.json';

const telemetryConfig = {
  redactTelemetrySamples: false,
  persistTelemetry: false,
  filePath: null,
  loadedPath: null,
  debounceMs: 5000,
};
let persistTimer = null;

function createStats() {
  return {
    totalDetected: 0,
    totalCleaned: 0,
    sessionsGuarded: 0,
    auxiliarySessions: 0,
    emptyResponses: 0,
    lastCleanedAt: null,
    lastModel: null,
    lastProvider: null,
    recent: [],
    byTarget: new Map(),
    detectedByType: { dsml: 0 },
  };
}

let stats = createStats();

function clearPersistTimer() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
}

function serializeAggregates() {
  return JSON.stringify({
    version: 1,
    totalDetected: stats.totalDetected,
    totalCleaned: stats.totalCleaned,
    sessionsGuarded: stats.sessionsGuarded,
    auxiliarySessions: stats.auxiliarySessions,
    emptyResponses: stats.emptyResponses,
    lastCleanedAt: stats.lastCleanedAt,
    lastModel: stats.lastModel,
    lastProvider: stats.lastProvider,
    byTarget: [...stats.byTarget.values()].map((entry) => ({
      ...entry,
      types: { ...entry.types },
    })),
  });
}

function writePersistedTelemetry() {
  if (!telemetryConfig.persistTelemetry || !telemetryConfig.filePath) return;
  const tempPath = `${telemetryConfig.filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(telemetryConfig.filePath), { recursive: true });
    fs.writeFileSync(tempPath, serializeAggregates(), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, telemetryConfig.filePath);
  } catch (error) {
    try { fs.rmSync(tempPath, { force: true }); } catch (cleanupError) { void cleanupError; }
    void error;
  }
}

function loadPersistedTelemetry(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return;
    for (const key of ['totalDetected', 'totalCleaned', 'sessionsGuarded', 'auxiliarySessions', 'emptyResponses']) {
      const value = Number(parsed[key]);
      if (Number.isFinite(value) && value >= 0) stats[key] = value;
    }
    if (parsed.lastCleanedAt === null || typeof parsed.lastCleanedAt === 'string') stats.lastCleanedAt = parsed.lastCleanedAt;
    if (parsed.lastModel === null || typeof parsed.lastModel === 'string') stats.lastModel = parsed.lastModel;
    if (parsed.lastProvider === null || typeof parsed.lastProvider === 'string') stats.lastProvider = parsed.lastProvider;
    if (Array.isArray(parsed.byTarget)) {
      stats.byTarget = new Map();
      for (const entry of parsed.byTarget) {
        if (!entry || typeof entry !== 'object') continue;
        const provider = String(entry.provider || '');
        const model = String(entry.model || '');
        const key = provider + '\u0000' + model;
        if (stats.byTarget.size >= MAX_TARGETS) break;
        stats.byTarget.set(key, {
          provider,
          model,
          detected: Number(entry.detected) || 0,
          cleaned: Number(entry.cleaned) || 0,
          sessions: Number(entry.sessions) || 0,
          types: entry.types && typeof entry.types === 'object' ? { ...entry.types } : {},
          lastIncidentAt: typeof entry.lastIncidentAt === 'string' ? entry.lastIncidentAt : null,
        });
      }
    }
  } catch (error) {
    void error;
  }
}

function schedulePersist() {
  if (!telemetryConfig.persistTelemetry || !telemetryConfig.filePath) return;
  if (telemetryConfig.debounceMs <= 0) {
    clearPersistTimer();
    writePersistedTelemetry();
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    writePersistedTelemetry();
  }, telemetryConfig.debounceMs);
  persistTimer.unref?.();
}

export function configureTelemetry(options = {}) {
  telemetryConfig.redactTelemetrySamples = Boolean(options.redactTelemetrySamples);
  const persist = Boolean(options.persistTelemetry);
  const profileDir = typeof options.profileDir === 'string' && options.profileDir
    ? path.resolve(options.profileDir)
    : null;
  const nextPath = persist && profileDir ? path.join(profileDir, TELEMETRY_FILE) : null;
  const debounce = Number(options.debounceMs);
  telemetryConfig.debounceMs = Number.isFinite(debounce) ? Math.max(0, debounce) : 5000;
  telemetryConfig.persistTelemetry = persist;
  telemetryConfig.filePath = nextPath;
  if (!persist || !nextPath) {
    clearPersistTimer();
    telemetryConfig.loadedPath = null;
    return;
  }
  if (telemetryConfig.loadedPath !== nextPath) {
    loadPersistedTelemetry(nextPath);
    telemetryConfig.loadedPath = nextPath;
  }
  schedulePersist();
}

export function flushTelemetryPersistence() {
  clearPersistTimer();
  writePersistedTelemetry();
}

function touchTarget(provider = '', model = '') {
  const p = String(provider || '');
  const m = String(model || '');
  if (!p && !m) return null;
  const key = p + '\u0000' + m;
  let entry = stats.byTarget.get(key);
  if (entry) {
    stats.byTarget.delete(key);
  } else {
    entry = {
      provider: p,
      model: m,
      detected: 0,
      cleaned: 0,
      sessions: 0,
      types: {},
      lastIncidentAt: null,
    };
  }
  stats.byTarget.set(key, entry);
  while (stats.byTarget.size > MAX_TARGETS) {
    const oldest = stats.byTarget.keys().next().value;
    stats.byTarget.delete(oldest);
  }
  return entry;
}

const telemetrySubscribers = new Set();
let broadcastTimer = null;
let lastBroadcastAt = 0;
const BROADCAST_THROTTLE_MS = 250;

function broadcastNow() {
  lastBroadcastAt = Date.now();
  if (telemetrySubscribers.size === 0) return;
  const snapshot = getTelemetryStats();
  for (const listener of [...telemetrySubscribers]) {
    try { listener(snapshot); } catch (error) { void error; }
  }
}

function scheduleBroadcast(immediate = false) {
  if (telemetrySubscribers.size === 0) return;
  const now = Date.now();
  const wait = immediate || now - lastBroadcastAt >= BROADCAST_THROTTLE_MS
    ? 0
    : BROADCAST_THROTTLE_MS - (now - lastBroadcastAt);
  if (wait <= 0) {
    if (broadcastTimer) {
      clearTimeout(broadcastTimer);
      broadcastTimer = null;
    }
    broadcastNow();
    return;
  }
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    broadcastNow();
  }, wait);
  broadcastTimer.unref?.();
}

export function subscribeTelemetry(listener) {
  if (typeof listener !== 'function') return () => {};
  telemetrySubscribers.add(listener);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    telemetrySubscribers.delete(listener);
    if (telemetrySubscribers.size === 0 && broadcastTimer) {
      clearTimeout(broadcastTimer);
      broadcastTimer = null;
    }
  };
}

export function recordArtifact({
  mode = 'sanitize',
  detected = 1,
  removed = 1,
  sample = '',
  provider = '',
  model = '',
  type = 'dsml',
  channel = '',
  purpose = '',
  redactSamples = false,
} = {}) {
  const eventType = String(type);
  const parsedDetected = Number(detected);
  const parsedRemoved = Number(removed);
  const detectedCount = Number.isFinite(parsedDetected) && parsedDetected >= 0
    ? parsedDetected
    : (Number.isFinite(parsedRemoved) && parsedRemoved >= 0 ? parsedRemoved : 1);
  const removedCount = mode === 'sanitize'
    ? (Number.isFinite(parsedRemoved) && parsedRemoved >= 0 ? parsedRemoved : 0)
    : 0;

  stats.totalDetected += detectedCount;
  stats.totalCleaned += removedCount;
  stats.detectedByType[eventType] = (stats.detectedByType[eventType] || 0) + detectedCount;
  if (eventType === 'empty-after-sanitize') stats.emptyResponses += 1;
  stats.lastCleanedAt = new Date().toISOString();
  if (model) stats.lastModel = String(model);
  if (provider) stats.lastProvider = String(provider);

  const target = touchTarget(provider, model);
  if (target) {
    target.detected += detectedCount;
    target.cleaned += removedCount;
    target.types[eventType] = (target.types[eventType] || 0) + detectedCount;
    target.lastIncidentAt = stats.lastCleanedAt;
  }

  const shouldRedact = redactSamples === true || telemetryConfig.redactTelemetrySamples;
  const rawSample = typeof sample === 'string' ? sample : '';
  const renderedSample = shouldRedact ? `[redacted len=${rawSample.length}]` : rawSample.slice(0, 160);
  const nowMs = Date.now();
  const eventMode = String(mode);
  const eventProvider = String(provider || '');
  const eventModel = String(model || '');
  const eventChannel = channel ? String(channel) : '';
  const eventPurpose = purpose ? String(purpose) : '';
  const previous = stats.recent[0];
  const previousMs = previous ? Date.parse(previous.timestamp) : NaN;
  if (previous && previous.type === eventType && previous.mode === eventMode
    && previous.provider === eventProvider && previous.model === eventModel
    && (previous.channel || '') === eventChannel
    && (previous.purpose || '') === eventPurpose
    && Number.isFinite(previousMs) && nowMs - previousMs <= 2000) {
    previous.count = (previous.count || 1) + 1;
    previous.detected += detectedCount;
    previous.removed += removedCount;
    previous.timestamp = stats.lastCleanedAt;
    if (!previous.sample && renderedSample) previous.sample = renderedSample;
    schedulePersist();
    scheduleBroadcast(false);
    return;
  }
  const event = {
    id: nowMs.toString(36) + Math.random().toString(36).slice(2, 6),
    timestamp: stats.lastCleanedAt,
    mode: eventMode,
    detected: detectedCount,
    removed: removedCount,
    type: eventType,
    sample: renderedSample,
    provider: eventProvider,
    model: eventModel,
    ...(eventChannel ? { channel: eventChannel } : {}),
    ...(eventPurpose ? { purpose: eventPurpose } : {}),
    count: 1,
  };

  stats.recent.unshift(event);
  if (stats.recent.length > MAX_RECENT_EVENTS) {
    stats.recent.length = MAX_RECENT_EVENTS;
  }
  schedulePersist();
  scheduleBroadcast(false);
}

export function recordSessionGuarded({ provider = '', model = '', purpose = '' } = {}) {
  if (String(purpose || '').trim()) stats.auxiliarySessions += 1;
  else stats.sessionsGuarded += 1;
  if (model) stats.lastModel = String(model);
  if (provider) stats.lastProvider = String(provider);
  const target = touchTarget(provider, model);
  if (target) target.sessions += 1;
  schedulePersist();
  scheduleBroadcast(false);
}

export function getTelemetryStats() {
  return {
    totalDetected: stats.totalDetected,
    totalCleaned: stats.totalCleaned,
    sessionsGuarded: stats.sessionsGuarded,
    auxiliarySessions: stats.auxiliarySessions,
    emptyResponses: stats.emptyResponses,
    lastCleanedAt: stats.lastCleanedAt,
    lastModel: stats.lastModel,
    lastProvider: stats.lastProvider,
    recent: [...stats.recent],
    detectedByType: { ...stats.detectedByType },
    byTarget: [...stats.byTarget.values()].map((entry) => ({
      ...entry,
      types: { ...entry.types },
    })),
  };
}

export function resetTelemetryStats() {
  clearPersistTimer();
  stats = createStats();
  if (telemetryConfig.filePath) {
    try { fs.rmSync(telemetryConfig.filePath, { force: true }); } catch (error) { void error; }
  }
  scheduleBroadcast(true);
  return getTelemetryStats();
}

export function isTrustedTelemetryRequest(request, targetCtx = null, peer = undefined) {
  return isTrustedRequest(request, {
    targetCtx,
    requiredHeader: STATS_HEADER,
    requireHeaderOnOmittedMethod: false,
  }, peer);
}

export const isTrustedStatsRequest = isTrustedTelemetryRequest;

export function registerPluginTelemetry(ctx, options = {}) {
  const endpoint = options.endpoint || '/api/dsh-dsml-artifact-guard/stats';
  return ctx.webServer.register({
    kind: 'exact',
    path: endpoint,
    handler: async (req, res, peer) => {
      try {
        if (!isTrustedStatsRequest(req, ctx, peer)) {
          res.writeHead(403, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin telemetry request.' }));
          return;
        }

        if (req.method === 'GET' || req.method === 'HEAD') {
          const payload = getTelemetryStats();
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

        const updatedStats = resetTelemetryStats();
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify({ ok: true, stats: updatedStats }));
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] telemetry error: ${String(error)}`);
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Internal telemetry error' }));
      }
    },
  });
}

export function registerPluginTelemetryStream(ctx, options = {}) {
  const endpoint = options.endpoint || '/api/dsh-dsml-artifact-guard/stats/stream';
  const heartbeatMs = Number(options.heartbeatMs) > 0 ? Number(options.heartbeatMs) : 25000;
  const active = new Set();
  const route = ctx.webServer.register({
    kind: 'exact',
    path: endpoint,
    handler: async (req, res, peer) => {
      try {
        if (req.method !== 'GET') {
          res.writeHead(405, { allow: 'GET' });
          res.end();
          return;
        }
        if (!isTrustedStatsRequest(req, ctx, peer)) {
          res.writeHead(403, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin telemetry stream request.' }));
          return;
        }
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        });
        res.flushHeaders?.();
        let closed = false;
        let unsubscribe = null;
        let heartbeat = null;
        const connection = {
          close() {
            if (closed) return;
            closed = true;
            active.delete(connection);
            if (unsubscribe) { unsubscribe(); unsubscribe = null; }
            if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
            try { res.end?.(); } catch (error) { void error; }
          },
        };
        active.add(connection);
        const onClose = () => connection.close();
        req.on?.('close', onClose);
        res.on?.('close', onClose);
        const writeStats = (stats) => {
          if (closed) return;
          try { res.write(`event: stats\ndata: ${JSON.stringify(stats)}\n\n`); } catch (error) { connection.close(); void error; }
        };
        writeStats(getTelemetryStats());
        if (closed) return;
        unsubscribe = subscribeTelemetry(writeStats);
        heartbeat = setInterval(() => {
          if (closed) return;
          try { res.write(': ping\n\n'); } catch (error) { connection.close(); void error; }
        }, heartbeatMs);
        heartbeat.unref?.();
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] telemetry stream error: ${String(error)}`);
        try {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Internal telemetry stream error' }));
        } catch (writeError) { void writeError; }
      }
    },
  });
  return () => {
    for (const connection of [...active]) connection.close();
    if (typeof route === 'function') route();
  };
}
