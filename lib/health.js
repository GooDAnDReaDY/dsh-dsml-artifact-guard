import fs from 'node:fs';
import { checkRequestMethod } from './request-trust.js';
import { isTrustedTelemetryRequest } from './telemetry.js';
import { analyzeConfig } from './validation.js';

export function registerPluginHealth(ctx, {
  endpoint = '/api/dsh-dsml-artifact-guard/health',
  getConfig = () => ({}),
  manifestUrl = new URL('../package.json', import.meta.url),
} = {}) {
  let version = 'unknown';
  try {
    version = JSON.parse(fs.readFileSync(manifestUrl, 'utf8')).version || version;
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] health version read failed: ${String(error)}`);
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
          res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin health request.' }));
          return;
        }
        const config = getConfig() || {};
        const payload = {
          ok: true,
          version,
          mode: String(config.mode || 'sanitize'),
          ...analyzeConfig(config),
        };
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-dsml-artifact-guard] health error: ${String(error)}`);
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Internal health error' }));
      }
    },
  });
}
