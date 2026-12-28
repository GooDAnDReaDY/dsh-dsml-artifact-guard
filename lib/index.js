import Schema from '@deepseek-ai/schemastery';
import { registerPluginUpdater, runtime } from './updater.js';
import { configureTelemetry, flushTelemetryPersistence, recordArtifact, recordSessionGuarded, registerPluginTelemetry, registerPluginTelemetryStream } from './telemetry.js';
import { registerPluginMetrics } from './metrics.js';
import { captureRecorder, captureStream, registerPluginCapture } from './capture.js';
import { checkRequestMethod } from './request-trust.js';
import { salvageReasoningChannel } from './reasoning-salvage.js';
import { salvageToolCalls } from './tool-salvage.js';
import { findMatchingRule, resolveEffectiveConfig } from './rules.js';
import { registerPluginHealth } from './health.js';
import { registerPluginDryRun } from './dry-run.js';
import { analyzeConfig, getConfigWarnings } from './validation.js';
import { normalizeCustomTokens, sanitizeStandaloneText, sanitizeDsmlArtifacts } from './sanitizer.js';
import {
  conversationIsNonLatin,
  salvageNakedReasoning,
  wrapExplicitEnglishReasoning,
} from './naked-reasoning.js';

export {
  checkRequestMethod,
  conversationIsNonLatin,
  salvageNakedReasoning,
  salvageReasoningChannel,
  wrapExplicitEnglishReasoning,
  salvageToolCalls,
  normalizeCustomTokens,
  sanitizeStandaloneText,
  sanitizeDsmlArtifacts,
  findMatchingRule,
  resolveEffectiveConfig,
  analyzeConfig,
  getConfigWarnings,
};

// Reasoning tag family a model may write into the *answer* channel instead of a
// native reasoning field: <think>, <thinking>, <reasoning>, with optional attributes.
// Both matchers are sticky so they can probe a single offset without slicing the buffer.
const MAX_PATTERN_LENGTH = 128;

let cachedPattern = null;
let cachedRegex = null;

export const name = '@goodandready/dsh-dsml-artifact-guard';
export const inject = ['llm'];

export const Config = Schema.object({
  mode: Schema.string().default('sanitize').volatile().description('How to handle detected artifact markup'),
  modelPattern: Schema.string().default('deepseek').volatile().description('Model name substring this plugin guards'),
  providers: Schema.array(Schema.string()).default([]).volatile().description('Restrict guarding to these providers; empty means all'),
  customTokens: Schema.array(Schema.string()).default([]).volatile().description('Additional literal artifact tokens to strip outside code fences (2-64 chars each, max 32 tokens)'),
  tokenPresets: Schema.array(Schema.string()).default([]).volatile().description('Named literal token presets (qwen-chatml, llama3, mistral, gemma, glm, harmony)'),
  suppressEmptyCleanedBlocks: Schema.boolean().default(false).volatile().description('Suppress a text block that became empty after cleaning when reasoning/tool-call blocks exist'),
  salvageToolCalls: Schema.boolean().default(false).volatile().description('Move valid leaked DSML/<tool_call> calls into native tool-call chunks'),
  excludePurposes: Schema.array(Schema.string()).default([]).volatile().description('Skip streams whose purpose matches one of these values (e.g. compaction, session-title)'),
  rules: Schema.array(Schema.any()).default([]).volatile().description('Per-provider/model first-match overrides for mode, cleanThinkArtifacts, salvageReasoning and tokens'),
  redactTelemetrySamples: Schema.boolean().default(false).volatile().description('Redact recent event sample text to metadata only'),
  persistTelemetry: Schema.boolean().default(false).volatile().description('Persist aggregate telemetry counters atomically in the DSH profile; recent samples are never written'),
  maxHoldMs: Schema.number().default(0).volatile().description('Anti-stall: release safe buffered text after this many ms of silence (0 disables)'),
  cleanThinkArtifacts: Schema.boolean().default(false).volatile().description('Clean leaked reasoning closing tags (</think>) and trailing incomplete tokens'),
  sanitizeReasoningStream: Schema.boolean().default(false).volatile().description('Also sanitize DSML/custom/reasoning markers inside the reasoning channel'),
  cleanSpecialMarkers: Schema.boolean().default(false).volatile().description('Strip DeepSeek template sentinels and NUL bytes outside code fences'),
  cleanXmlToolClosers: Schema.boolean().default(false).volatile().description('Strip orphan XML tool-call closing tags outside code fences'),
  tidySeamWhitespace: Schema.boolean().default(true).volatile().description('Normalize whitespace only at removed-artifact seams'),
  stripAbortedDsml: Schema.boolean().default(false).volatile().description('Strip unclosed DSML protocol tail on abnormal stream completion'),
  salvageReasoning: Schema.union([Schema.boolean(), Schema.string()]).default(false).volatile().description('Reasoning salvage mode: false/off, true/all, or tags'),
  showTelemetry: Schema.boolean().default(true).volatile().description('Display activity and telemetry dashboard in settings'),
  providerId: Schema.string().volatile().description('Legacy exact provider id match'),
  modelId: Schema.string().volatile().description('Legacy exact model id match'),
});

export function plainConfig(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plainConfig);
  if (typeof value.get === 'function') return plainConfig(value.get());
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plainConfig(v)]));
}

export function normalizeSalvageReasoning(value) {
  if (value === true) return 'all';
  if (value === false || value === undefined || value === null) return 'off';
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'all' || normalized === 'true' || normalized === 'on') return 'all';
    if (normalized === 'tags') return 'tags';
  }
  return 'off';
}

export function normalizeExcludePurposes(value) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' && value.trim() ? value.split(',') : []);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const item = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

export function matchesScope(o, c) {
  if (!c || c.mode === 'disabled') return false;
  const provider = String(o?.providerId ?? o?.provider?.id ?? o?.provider ?? '').trim();
  const model = String(o?.modelId ?? o?.model?.id ?? o?.model?.name ?? o?.model ?? '').trim();
  if (!model && !provider) return false;

  // Backward compatibility: legacy providerId/modelId rule (#85: OR-semantics)
  if (c.providerId && provider === c.providerId) {
    return true;
  }
  if (c.modelId && model === c.modelId) {
    return true;
  }

  const providersList = Array.isArray(c.providers)
    ? c.providers.map(p => String(p).trim()).filter(Boolean)
    : (typeof c.providers === 'string' && c.providers.trim() ? c.providers.split(',').map(p => p.trim()).filter(Boolean) : []);

  if (providersList.length > 0 && !providersList.includes(provider)) {
    return false;
  }

  const pattern = (c.modelPattern !== undefined && c.modelPattern !== null && String(c.modelPattern).trim() !== '')
    ? String(c.modelPattern).trim()
    : 'deepseek';

  if (pattern.length > MAX_PATTERN_LENGTH) {
    return model.toLowerCase().includes(pattern.toLowerCase());
  }

  if (cachedPattern !== pattern) {
    cachedPattern = pattern;
    try {
      cachedRegex = new RegExp(pattern, 'i');
    } catch {
      cachedRegex = null;
    }
  }

  if (cachedRegex) {
    return cachedRegex.test(model);
  }
  return model.toLowerCase().includes(pattern.toLowerCase());
}

export function unwrapConfig(conf) {
  if (!conf) return {};
  if (typeof conf.get === 'function') {
    try {
      const inner = conf.get();
      const plain = plainConfig(inner);
      return plain && typeof plain === 'object' ? plain : {};
    } catch {
      return {};
    }
  }
  try {
    return plainConfig(Config(conf));
  } catch {
    const plain = plainConfig(conf);
    return plain && typeof plain === 'object' ? plain : {};
  }
}

export function apply(ctx, initialConfig = {}) {
  let activeConfig = unwrapConfig(initialConfig);
  const getConfig = () => (typeof initialConfig?.get === 'function' ? unwrapConfig(initialConfig) : activeConfig);
  const registerEffect = (fn, label) => (typeof ctx.effect === 'function' ? ctx.effect(fn, label) : fn());
  const profile = runtime();
  const syncTelemetryConfig = (cfg) => configureTelemetry({
    profileDir: profile.profileDir,
    persistTelemetry: Boolean(cfg?.persistTelemetry),
    redactTelemetrySamples: Boolean(cfg?.redactTelemetrySamples),
  });
  syncTelemetryConfig(activeConfig);
  registerEffect(() => () => flushTelemetryPersistence(), 'dsh-dsml-artifact-guard: telemetry flush');

  if (typeof ctx.on === 'function') {
    const syncConfig = (nextConfig) => {
      activeConfig = unwrapConfig(nextConfig || initialConfig);
      syncTelemetryConfig(activeConfig);
    };
    registerEffect(() => {
      const unsubVolatile = ctx.on('loader/volatile-update', () => syncConfig());
      const unsubConfig = ctx.on('config', (nextConfig) => syncConfig(nextConfig));
      return () => {
        if (typeof unsubVolatile === 'function') unsubVolatile();
        if (typeof unsubConfig === 'function') unsubConfig();
      };
    }, 'dsh-dsml-artifact-guard: live config');
  }

  // Dynamic SettingsForms configuration if settings service is available
  const setupSettings = (sctx) => {
    if (sctx.settings && typeof sctx.settings.configure === 'function') {
      const eff = typeof sctx.effect === 'function' ? sctx.effect.bind(sctx) : registerEffect;
      eff(() => sctx.settings.configure({ auto: false }, sctx.fiber), 'dsh-dsml-artifact-guard: settings policy');
    }
  };
  if (Object.prototype.hasOwnProperty.call(ctx, 'settings') && ctx.settings) {
    setupSettings(ctx);
  } else if (typeof ctx.inject === 'function') {
    ctx.inject(['settings'], setupSettings);
  }

  // Dynamic webServer routes registration if webServer service is available (#90)
  const setupWebServer = (wctx) => {
    if (!wctx.webServer || typeof wctx.webServer.register !== 'function') return;
    const eff = typeof wctx.effect === 'function' ? wctx.effect.bind(wctx) : registerEffect;
    eff(() => registerPluginUpdater(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/update',
      packageName: '@goodandready/dsh-dsml-artifact-guard',
      manifestUrl: new URL('../package.json', import.meta.url),
    }), 'dsh-dsml-artifact-guard: plugin updater');

    eff(() => registerPluginTelemetry(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/stats',
    }), 'dsh-dsml-artifact-guard: plugin telemetry');

    eff(() => registerPluginHealth(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/health',
      getConfig,
    }), 'dsh-dsml-artifact-guard: plugin health');

    eff(() => registerPluginDryRun(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/dry-run',
      getConfig,
    }), 'dsh-dsml-artifact-guard: plugin dry-run');

    eff(() => registerPluginTelemetryStream(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/stats/stream',
    }), 'dsh-dsml-artifact-guard: plugin telemetry stream');

    eff(() => registerPluginMetrics(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/metrics',
    }), 'dsh-dsml-artifact-guard: plugin metrics');

    eff(() => registerPluginCapture(wctx, {
      endpoint: '/api/dsh-dsml-artifact-guard/capture',
      recorder: captureRecorder,
    }), 'dsh-dsml-artifact-guard: plugin capture');
  };
  if (Object.prototype.hasOwnProperty.call(ctx, 'webServer') && ctx.webServer) {
    setupWebServer(ctx);
  } else if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], setupWebServer);
  }

  // Hook into llm/stream synchronously so callers receive an AsyncIterable directly
  registerEffect(() => ctx.on('llm/stream', (o, next) => {
    const baseConfig = getConfig();
    const rawStream = next(o);
    const s = captureRecorder.isEnabled() ? captureStream(rawStream, captureRecorder) : rawStream;
    const purpose = String(o?.purpose ?? '').trim();
    if (baseConfig.mode === 'disabled') return s;
    const matchedRule = findMatchingRule(o, baseConfig.rules);
    if (!matchedRule && !matchesScope(o, baseConfig)) return s;
    const current = matchedRule ? resolveEffectiveConfig(o, baseConfig) : baseConfig;
    if (current.mode === 'disabled' || normalizeExcludePurposes(current.excludePurposes).includes(purpose.toLowerCase())) {
      return s;
    }
    const provider = String(o?.providerId ?? o?.provider?.id ?? o?.provider ?? '').trim();
    const model = String(o?.modelId ?? o?.model?.id ?? o?.model?.name ?? o?.model ?? '').trim();
    const onArtifact = (x) => {
      let event = purpose && !x?.purpose ? { ...x, purpose } : x;
      if (current.redactTelemetrySamples) event = { ...event, redactSamples: true };
      recordArtifact(event);
      if (event?.type === 'empty-after-sanitize') ctx.logger?.warn?.('Empty text block after sanitization', event);
      else ctx.logger?.info?.('DSML closing-tag artifact detected', event);
    };
    // Salvage first: once the sanitizer has stripped markup the block boundaries
    // the reasoning channel needs are gone.
    let upstreamSawReasoning = false;
    const salvageMode = normalizeSalvageReasoning(current.salvageReasoning);
    const explicitWrapped = salvageMode === 'all' && !o?.purpose && current.mode !== 'audit'
      ? wrapExplicitEnglishReasoning(s)
      : s;
    const tagSalvaged = salvageMode !== 'off'
      ? salvageReasoningChannel(explicitWrapped, {
        mode: current.mode,
        provider,
        model,
        onArtifact,
        onUpstreamReasoning: () => { upstreamSawReasoning = true; },
        maxHoldMs: Number(current.maxHoldMs) || 0,
      })
      : explicitWrapped;
    const salvaged = salvageMode === 'all' && !purpose
      ? salvageNakedReasoning(tagSalvaged, {
        mode: current.mode,
        provider,
        model,
        onArtifact,
        conversationNonLatin: conversationIsNonLatin(o?.messages),
        hasUpstreamReasoning: () => upstreamSawReasoning,
        maxHoldMs: Number(current.maxHoldMs) || 0,
      })
      : tagSalvaged;
    const toolSalvaged = current.salvageToolCalls
      ? salvageToolCalls(salvaged, { mode: current.mode, onArtifact, provider, model })
      : salvaged;
    return sanitizeDsmlArtifacts(toolSalvaged, {
      mode: current.mode,
      cleanThinkArtifacts: Boolean(current.cleanThinkArtifacts),
      sanitizeReasoningStream: Boolean(current.sanitizeReasoningStream),
      cleanSpecialMarkers: Boolean(current.cleanSpecialMarkers),
      cleanXmlToolClosers: Boolean(current.cleanXmlToolClosers),
      tidySeamWhitespace: current.tidySeamWhitespace !== false,
      stripAbortedDsml: Boolean(current.stripAbortedDsml),
      suppressEmptyCleanedBlocks: Boolean(current.suppressEmptyCleanedBlocks),
      customTokens: current.customTokens,
      tokenPresets: current.tokenPresets,
      maxHoldMs: Number(current.maxHoldMs) || 0,
      provider,
      model,
      onArtifact,
      onSessionGuarded: () => {
        recordSessionGuarded({ provider, model, purpose });
      },
    });
  }), 'dsh-dsml-artifact-guard: stream hook');
}

