import fs from 'node:fs';
import { checkRequestMethod } from './request-trust.js';
import { getTelemetryStats, isTrustedTelemetryRequest } from './telemetry.js';

export function escapePrometheusLabel(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

export function formatPrometheusMetrics(stats = {}, version = 'unknown') {
  const lines = [];
  lines.push('# HELP dsh_dsml_guard_sessions_guarded_total Guarded completed sessions');
  lines.push('# TYPE dsh_dsml_guard_sessions_guarded_total counter');
  lines.push(`dsh_dsml_guard_sessions_guarded_total ${Number(stats.sessionsGuarded) || 0}`);
  lines.push('# HELP dsh_dsml_guard_artifacts_detected_total Detected artifacts by type');
  lines.push('# TYPE dsh_dsml_guard_artifacts_detected_total counter');
  const byType = stats.detectedByType && typeof stats.detectedByType === 'object' ? stats.detectedByType : {};
  const keys = Object.keys(byType).sort();
  if (keys.length === 0) {
    lines.push('dsh_dsml_guard_artifacts_detected_total{type="dsml"} 0');
  } else {
    for (const key of keys) {
      lines.push(`dsh_dsml_guard_artifacts_detected_total{type="${escapePrometheusLabel(key)}"} ${Number(byType[key]) || 0}`);
    }
  }
  lines.push('# HELP dsh_dsml_guard_artifacts_cleaned_total Cleaned artifact count');
  lines.push('# TYPE dsh_dsml_guard_artifacts_cleaned_total counter');
  lines.push(`dsh_dsml_guard_artifacts_cleaned_total ${Number(stats.totalCleaned) || 0}`);
  lines.push('# HELP dsh_dsml_guard_info Plugin build information');
  lines.push('# TYPE dsh_dsml_guard_info gauge');
  lines.push(`dsh_dsml_guard_info{version="${escapePrometheusLabel(version)}"} 1`);
  return `${lines.join('\n')}\n`;
}

export function registerPluginMetrics(ctx, {
  endpoint = '/api/dsh-dsml-artifact-guard/metrics',
  manifestUrl = new URL('../package.json', import.meta.url),
} = {}) {
  let version = 'unknown';
  try {
    version = JSON.parse(fs.readFileSync(manifestUrl, 'utf8')).version || version;
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] metrics version read failed: ${String(error)}`);
  }
  return ctx.webServer.register({
    kind: 'exact',
    path: endpoint,
    handler: async (req, res, peer) => {
      try {
        if (!checkRequestMethod(req, 'GET') && !checkRequestMethod(req, 'HEAD')) {
          res.writeHead(405, { allow: 'GET, HEAD' });
          res.end();
          return;
        }
        if (!isTrustedTelemetryRequest(req, ctx, peer)) {
          res.writeHead(403, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin metrics request.' }));
          return;
        }
        const body = formatPrometheusMetrics(getTelemetryStats(), version);
        res.writeHead(200, {
          'content-type': 'text/plain; version=0.0.4; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] metrics error: ${String(error)}`);
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Internal metrics error\n');
      }
    },
  });
}
