import { checkRequestMethod, getConnection, isTrustedRequest } from './request-trust.js';

export { getConnection };

const STATS_HEADER = 'x-dsh-plugin-stats';
const MAX_RECENT_EVENTS = 20;

let stats = {
  totalDetected: 0,
  totalCleaned: 0,
  sessionsGuarded: 0,
  auxiliarySessions: 0,
  emptyResponses: 0,
  lastCleanedAt: null,
  lastModel: null,
  lastProvider: null,
  recent: [],
};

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
} = {}) {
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
  if (String(type) === 'empty-after-sanitize') stats.emptyResponses += 1;
  stats.lastCleanedAt = new Date().toISOString();
  if (model) stats.lastModel = String(model);
  if (provider) stats.lastProvider = String(provider);

  const nowMs = Date.now();
  const eventType = String(type);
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
    if (!previous.sample && typeof sample === 'string') previous.sample = sample.slice(0, 160);
    return;
  }
  const event = {
    id: nowMs.toString(36) + Math.random().toString(36).slice(2, 6),
    timestamp: stats.lastCleanedAt,
    mode: eventMode,
    detected: detectedCount,
    removed: removedCount,
    type: eventType,
    sample: typeof sample === 'string' ? sample.slice(0, 160) : '',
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
}

export function recordSessionGuarded({ provider = '', model = '', purpose = '' } = {}) {
  if (String(purpose || '').trim()) stats.auxiliarySessions += 1;
  else stats.sessionsGuarded += 1;
  if (model) stats.lastModel = String(model);
  if (provider) stats.lastProvider = String(provider);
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
  };
}

export function resetTelemetryStats() {
  stats = {
    totalDetected: 0,
    totalCleaned: 0,
    sessionsGuarded: 0,
    auxiliarySessions: 0,
    emptyResponses: 0,
    lastCleanedAt: null,
    lastModel: null,
    lastProvider: null,
    recent: [],
  };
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

