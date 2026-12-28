import { checkRequestMethod, isTrustedRequest } from './request-trust.js';
import { sanitizeDsmlArtifacts } from './sanitizer.js';
import { salvageReasoningChannel } from './reasoning-salvage.js';
import {
  conversationIsNonLatin,
  salvageNakedReasoning,
  wrapExplicitEnglishReasoning,
} from './naked-reasoning.js';
import { salvageToolCalls } from './tool-salvage.js';
import { findMatchingRule, resolveEffectiveConfig } from './rules.js';

const MAX_BODY_BYTES = 64 * 1024;
const DRY_RUN_HEADER = 'x-dsh-plugin-dryrun';

function salvageModeOf(value) {
  if (value === true) return 'all';
  if (value === false || value === undefined || value === null) return 'off';
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'all' || normalized === 'true' || normalized === 'on') return 'all';
    if (normalized === 'tags') return 'tags';
  }
  return 'off';
}

function patternMatches(pattern, model) {
  if (pattern.length > 128) return model.toLowerCase().includes(pattern.toLowerCase());
  try {
    return new RegExp(pattern, 'i').test(model);
  } catch {
    return model.toLowerCase().includes(pattern.toLowerCase());
  }
}

function readProviders(value) {
  if (Array.isArray(value)) return value.map((p) => String(p).trim()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return value.split(',').map((p) => p.trim()).filter(Boolean);
  return [];
}

export function evaluateDryRunScope(input = {}, config = {}, matchedRule = false) {
  const source = config && typeof config === 'object' ? config : {};
  if (String(source.mode || 'sanitize') === 'disabled') {
    return { matchedScope: false, matchedBy: 'disabled' };
  }
  if (matchedRule) return { matchedScope: true, matchedBy: 'rule' };
  const provider = String(input.providerId ?? input.provider?.id ?? input.provider ?? '').trim();
  const model = String(input.modelId ?? input.model?.id ?? input.model?.name ?? input.model ?? '').trim();
  if (!provider && !model) return { matchedScope: false, matchedBy: 'no-match' };
  if (source.providerId && provider === String(source.providerId).trim()) {
    return { matchedScope: true, matchedBy: 'legacy-provider' };
  }
  if (source.modelId && model === String(source.modelId).trim()) {
    return { matchedScope: true, matchedBy: 'legacy-model' };
  }
  const providers = readProviders(source.providers);
  if (providers.length > 0 && !providers.includes(provider)) {
    return { matchedScope: false, matchedBy: 'provider-filtered' };
  }
  const rawPattern = source.modelPattern !== undefined && source.modelPattern !== null
    ? String(source.modelPattern).trim()
    : 'deepseek';
  const pattern = rawPattern || 'deepseek';
  if (patternMatches(pattern, model)) return { matchedScope: true, matchedBy: 'pattern' };
  return { matchedScope: false, matchedBy: 'no-match' };
}

async function* singleTextStream(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text };
  yield { type: 'block-end', index: 0, block: { type: 'text', text } };
  yield { type: 'finish', reason: { kind: 'stop' } };
}

export async function runDryRun(input = {}, baseConfig = {}) {
  const mergedBase = baseConfig && typeof baseConfig === 'object' ? baseConfig : {};
  const override = input.config && typeof input.config === 'object' && !Array.isArray(input.config) ? input.config : {};
  const base = { ...mergedBase, ...override };
  const identity = { providerId: input.providerId, modelId: input.modelId };
  let config = base;
  let matchedRule = false;
  if (base.mode !== 'disabled') {
    const rule = findMatchingRule(identity, base.rules);
    if (rule) {
      config = resolveEffectiveConfig(identity, base);
      matchedRule = true;
    }
  }
  const scope = evaluateDryRunScope(input, config, matchedRule);
  const text = typeof input.text === 'string' ? input.text : '';
  if (!scope.matchedScope || String(config.mode || 'sanitize') === 'disabled') {
    return { ...scope, outputText: text, reasoningText: '', events: [] };
  }
  const mode = config.mode === 'audit' ? 'audit' : 'sanitize';
  const provider = String(input.providerId ?? input.provider?.id ?? input.provider ?? '').trim();
  const model = String(input.modelId ?? input.model?.id ?? input.model?.name ?? input.model ?? '').trim();
  const events = [];
  const onArtifact = (event) => events.push(event);
  const messages = Array.isArray(input.messages)
    ? input.messages
    : (typeof input.userMessage === 'string' ? [{ role: 'user', content: input.userMessage }] : []);
  const salvageMode = salvageModeOf(config.salvageReasoning);
  let upstreamSawReasoning = false;
  const rawStream = singleTextStream(text);
  const explicit = salvageMode === 'all' ? wrapExplicitEnglishReasoning(rawStream) : rawStream;
  const channel = salvageMode !== 'off'
    ? salvageReasoningChannel(explicit, {
      mode,
      provider,
      model,
      onArtifact,
      onUpstreamReasoning: () => { upstreamSawReasoning = true; },
    })
    : explicit;
  const naked = salvageMode === 'all'
    ? salvageNakedReasoning(channel, {
      mode,
      provider,
      model,
      onArtifact,
      conversationNonLatin: conversationIsNonLatin(messages),
      hasUpstreamReasoning: () => upstreamSawReasoning,
    })
    : channel;
  const tool = config.salvageToolCalls
    ? salvageToolCalls(naked, { mode, onArtifact, provider, model })
    : naked;
  const finalStream = sanitizeDsmlArtifacts(tool, {
    mode,
    cleanThinkArtifacts: Boolean(config.cleanThinkArtifacts),
    sanitizeReasoningStream: Boolean(config.sanitizeReasoningStream),
    cleanSpecialMarkers: Boolean(config.cleanSpecialMarkers),
    cleanXmlToolClosers: Boolean(config.cleanXmlToolClosers),
    tidySeamWhitespace: config.tidySeamWhitespace !== false,
    stripAbortedDsml: Boolean(config.stripAbortedDsml),
    suppressEmptyCleanedBlocks: Boolean(config.suppressEmptyCleanedBlocks),
    customTokens: config.customTokens,
    tokenPresets: config.tokenPresets,
    provider,
    model,
    onArtifact,
  });
  let outputText = '';
  let reasoningText = '';
  for await (const chunk of finalStream) {
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') outputText += chunk.text;
    if (chunk?.type === 'reasoning-delta' && typeof chunk.text === 'string') reasoningText += chunk.text;
  }
  return {
    matchedScope: scope.matchedScope,
    matchedBy: scope.matchedBy,
    outputText,
    reasoningText,
    events,
  };
}

class BodyTooLargeError extends Error {}
class BodyAbortedError extends Error {}

async function readRequestBody(request, maxBytes) {
  if (Object.prototype.hasOwnProperty.call(request || {}, 'body')) {
    const body = request.body;
    if (typeof body === 'string') {
      if (Buffer.byteLength(body) > maxBytes) throw new BodyTooLargeError('too large');
      return body;
    }
    if (Buffer.isBuffer(body)) {
      if (body.length > maxBytes) throw new BodyTooLargeError('too large');
      return body.toString('utf8');
    }
    const encoded = JSON.stringify(body);
    if (Buffer.byteLength(encoded) > maxBytes) throw new BodyTooLargeError('too large');
    return encoded;
  }
  const declared = Number(request?.headers?.['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError('too large');
  if (typeof request?.[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > maxBytes) throw new BodyTooLargeError('too large');
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  if (typeof request?.on === 'function') {
    return await new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      request.on('data', (chunk) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        size += buffer.length;
        if (size > maxBytes) {
          fail(new BodyTooLargeError('too large'));
          return;
        }
        chunks.push(buffer);
      });
      request.on('end', () => {
        if (settled) return;
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      request.on('error', fail);
      request.on('aborted', () => fail(new BodyAbortedError('aborted')));
    });
  }
  if (typeof request?.read === 'function') {
    const chunks = [];
    let size = 0;
    let chunk;
    while ((chunk = request.read()) !== null) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > maxBytes) throw new BodyTooLargeError('too large');
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return '';
}

export function registerPluginDryRun(ctx, {
  endpoint = '/api/dsh-dsml-artifact-guard/dry-run',
  getConfig = () => ({}),
} = {}) {
  return ctx.webServer.register({
    kind: 'exact',
    path: endpoint,
    handler: async (req, res, peer) => {
      try {
        const trusted = isTrustedRequest(req, {
          targetCtx: ctx,
          requiredHeader: DRY_RUN_HEADER,
          requireHeaderOnOmittedMethod: false,
        }, peer);
        if (!trusted) {
          res.writeHead(403, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          res.end(JSON.stringify({ ok: false, error: 'Rejected non-local or cross-origin dry-run request.' }));
          return;
        }
        if (!checkRequestMethod(req, 'POST')) {
          res.writeHead(405, { allow: 'POST' });
          res.end();
          return;
        }
        const rawBody = await readRequestBody(req, MAX_BODY_BYTES);
        let input;
        try {
          input = JSON.parse(rawBody || '{}');
        } catch {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid JSON body.' }));
          return;
        }
        if (!input || typeof input !== 'object' || typeof input.text !== 'string') {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'Body must include a string text field.' }));
          return;
        }
        const result = await runDryRun(input, getConfig());
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(JSON.stringify({ ok: true, ...result }));
      } catch (error) {
        const status = error instanceof BodyTooLargeError ? 413 : (error instanceof BodyAbortedError ? 400 : 500);
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: status === 413 ? 'Body exceeds 64 KiB limit.' : (status === 400 ? 'Request body aborted.' : 'Internal dry-run error.') }));
      }
    },
  });
}
