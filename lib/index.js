import Schema from '@deepseek-ai/schemastery';
import { registerPluginUpdater } from './updater.js';
import { registerPluginTelemetry, recordArtifact, recordSessionGuarded } from './telemetry.js';
import { checkRequestMethod } from './request-trust.js';
import { salvageReasoningChannel } from './reasoning-salvage.js';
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
};

const DSML_TAG_NAME = '(?:tool[_-]?calls|calls|invoke|parameter)';
const DSML_MARK = '[ \\t]*[\\uFF5C|][ \\t]*DSML[ \\t]*[\\uFF5C|][ \\t]*';
const DSML_CLOSE = '<\\/' + DSML_MARK + DSML_TAG_NAME + '[ \\t]*>';
const CLOSE_TAG = new RegExp(DSML_CLOSE, 'gu');
const DSML_CLUSTER = new RegExp('<' + DSML_MARK + DSML_TAG_NAME + '[^>]*>|(?:' + DSML_CLOSE + '\\s*)+', 'gu');
const INCOMPLETE_TAIL = new RegExp(
  '(?:' + DSML_CLOSE + '\\s*)*(?:<\\/[ \\t]*[\\uFF5C|][ \\t]*DSML(?:[ \\t]*[\\uFF5C|][ \\t]*' + DSML_TAG_NAME + ')?[ \\t]*)\\s*$',
  'u'
);
const THINK_TOKEN = /<think\s*>|<\/think>\s*/gi;
const TRAILING_THINK_MARKERS = /(?:<｜end of sentence｜>|<｜thought｜>|<\/｜thought｜>)\s*$/u;
// Reasoning tag family a model may write into the *answer* channel instead of a
// native reasoning field: <think>, <thinking>, <reasoning>, with optional attributes.
// Both matchers are sticky so they can probe a single offset without slicing the buffer.
const KEEP = 96;
const MAX_TAG_SCAN = 1024;
const MAX_PATTERN_LENGTH = 128;
const MAX_CUSTOM_TOKENS = 32;
const MIN_CUSTOM_TOKEN_LENGTH = 2;
const MAX_CUSTOM_TOKEN_LENGTH = 64;

let cachedPattern = null;
let cachedRegex = null;
let cachedCustomKey = null;
let cachedCustomRegex = null;

export const name = '@goodandready/dsh-dsml-artifact-guard';
export const inject = ['llm'];

export const Config = Schema.object({
  mode: Schema.string().default('sanitize').volatile().description('How to handle detected artifact markup'),
  modelPattern: Schema.string().default('deepseek').volatile().description('Model name substring this plugin guards'),
  providers: Schema.array(Schema.string()).default([]).volatile().description('Restrict guarding to these providers; empty means all'),
  customTokens: Schema.array(Schema.string()).default([]).volatile().description('Additional literal artifact tokens to strip outside code fences (2-64 chars each, max 32 tokens)'),
  cleanThinkArtifacts: Schema.boolean().default(false).volatile().description('Clean leaked reasoning closing tags (</think>) and trailing incomplete tokens'),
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

export function normalizeCustomTokens(value) {
  const list = Array.isArray(value) ? value : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const token = typeof raw === 'string' ? raw.trim() : '';
    if (!token || token.length < MIN_CUSTOM_TOKEN_LENGTH || token.length > MAX_CUSTOM_TOKEN_LENGTH || token.includes('`') || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
    if (out.length >= MAX_CUSTOM_TOKENS) break;
  }
  return out;
}

function customTokenRegex(tokens) {
  const key = tokens.join('\u0000');
  if (key === cachedCustomKey) return cachedCustomRegex;
  const escaped = [...tokens]
    .sort((a, b) => b.length - a.length)
    .map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  cachedCustomKey = key;
  cachedCustomRegex = escaped.length > 0 ? new RegExp('(?:' + escaped.join('|') + ')', 'g') : null;
  return cachedCustomRegex;
}

function customTokenPrefixSuffixLength(buffer, tokens, minLength = 1) {
  let best = 0;
  for (const token of tokens) {
    const maxLength = Math.min(buffer.length, token.length - 1);
    for (let len = maxLength; len >= minLength; len -= 1) {
      if (buffer.endsWith(token.slice(0, len))) {
        if (len > best) best = len;
        break;
      }
    }
  }
  return best;
}

function adjustCustomTokenCut(buffer, cut, tokens) {
  if (!tokens || tokens.length === 0) return cut;
  let nextCut = cut;
  for (const token of tokens) {
    const start = Math.max(0, nextCut - token.length + 1);
    for (let pos = start; pos < nextCut; pos += 1) {
      if (buffer.startsWith(token, pos)) {
        nextCut = pos;
        break;
      }
    }
  }
  const holdSuffix = customTokenPrefixSuffixLength(buffer, tokens, 1);
  if (holdSuffix > 0) nextCut = Math.min(nextCut, buffer.length - holdSuffix);
  return nextCut;
}

function brokenCustomTokenTailLength(text, tokens) {
  if (!tokens || tokens.length === 0) return 0;
  let best = 0;
  for (const token of tokens) {
    const maxLength = Math.min(text.length, token.length - 1);
    for (let len = maxLength; len >= 3; len -= 1) {
      if (text.endsWith(token.slice(0, len))) {
        if (len > best) best = len;
        break;
      }
    }
  }
  return best;
}

// Returns true when offset is inside a matched inline-code span. Matching
// delimiter lengths may span lines; unmatched backticks remain ordinary text.
function isInsideInlineCode(text, offset) {
  const runs = new RegExp(String.fromCharCode(96) + '+', 'g');
  let opening = null;
  let match;
  while ((match = runs.exec(text)) !== null) {
    if (opening === null) {
      if (match.index >= offset) break;
      opening = { index: match.index, length: match[0].length };
    } else if (match[0].length === opening.length) {
      if (opening.index < offset && offset < match.index) return true;
      opening = null;
    }
  }
  return false;
}
function cloneFenceState(fence) {
  return { char: fence?.char || '', length: fence?.length || 0 };
}
function fenceStateOf(state) {
  if (!state) return { char: '', length: 0 };
  if (typeof state.fenceLength === 'number') {
    return { char: state.fenceChar || '', length: state.fenceLength };
  }
  return cloneFenceState(state);
}
function setFenceState(state, fence) {
  state.fenceChar = fence?.char || '';
  state.fenceLength = fence?.length || 0;
}
function fenceStateAt(text, offset, initial = { char: '', length: 0 }) {
  let fence = cloneFenceState(initial);
  const fences = /`{3,}|~{3,}/g;
  let match;
  while ((match = fences.exec(text)) !== null && match.index < offset) {
    const ch = match[0][0];
    const runLength = match[0].length;
    if (fence.length === 0) fence = { char: ch, length: runLength };
    else if (fence.char === ch && runLength >= fence.length) fence = { char: '', length: 0 };
  }
  return fence;
}
// Strips user-provided literal artifacts outside code fences and inline code
function processCustomSegment(segment, fenceBase, tokens, { mode = 'sanitize', onArtifact, provider = '', model = '' } = {}) {
  if (!segment || tokens.length === 0) return segment;
  const re = customTokenRegex(tokens);
  if (!re) return segment;
  let detectedCount = 0;
  let sample = '';
  const out = segment.replace(re, (match, offset, fullString) => {
    if (fenceStateAt(fullString, offset, fenceBase).length > 0) return match;

    if (isInsideInlineCode(fullString, offset)) return match;
    detectedCount += 1;
    if (!sample) sample = match;
    return mode === 'sanitize' ? '' : match;
  });
  if (detectedCount > 0) {
    onArtifact?.({
      mode,
      detected: detectedCount,
      removed: mode === 'sanitize' ? detectedCount : 0,
      sample,
      provider,
      model,
      type: 'custom-token',
    });
  }
  return out;
}

// Tracks <think> nesting depth across segments so orphan </think> tags can be stripped (Issue #82)
function processThinkSegment(segment, state, { mode = 'sanitize', onArtifact, provider = '', model = '' } = {}) {
  if (!segment) return segment;
  let orphanCount = 0;
  let lastEnd = 0;
  const initialFence = fenceStateOf(state);
  THINK_TOKEN.lastIndex = 0;
  const out = segment.replace(THINK_TOKEN, (match, offset, fullString) => {
    const gap = fullString.slice(lastEnd, offset);
    if (state.thinkDepth > 0 && gap.trim().length > 0) state.thinkOpenHasContent = true;
    lastEnd = offset + match.length;
    const isInsideFence = fenceStateAt(fullString, offset, initialFence).length > 0;
    if (isInsideFence || isInsideInlineCode(fullString, offset)) return match;
    if (match[1] !== '/') {
      if (state.thinkDepth > 0 && !state.thinkOpenHasContent) {
        return mode === 'sanitize' ? '' : match;
      }
      state.thinkDepth += 1;
      state.thinkOpenHasContent = false;
      return match;
    }
    if (state.thinkDepth > 0) {
      state.thinkDepth -= 1;
      if (state.thinkDepth === 0) state.thinkOpenHasContent = false;
      return match;
    }
    orphanCount += 1;
    return mode === 'sanitize' ? '' : match;
  });
  THINK_TOKEN.lastIndex = 0;
  if (state.thinkDepth > 0 && segment.slice(lastEnd).trim().length > 0) state.thinkOpenHasContent = true;
  if (orphanCount > 0) {
    onArtifact?.({
      mode,
      detected: orphanCount,
      removed: mode === 'sanitize' ? orphanCount : 0,
      sample: '</think>',
      provider,
      model,
      type: 'think-orphan',
    });
  }
  return out;
}

// Strips orphan DSML leaks mid-stream or at tail, preserving tag balance and fail-open (#81)
function sanitizeDsmlSegment(text, state, { mode = 'sanitize', onArtifact, provider = '', model = '' } = {}) {
  if (!text) return text;
  const initialFence = fenceStateOf(state);
  DSML_CLUSTER.lastIndex = 0;

  const out = text.replace(DSML_CLUSTER, (match, offset, fullString) => {
    // Fail-open: check code fence
    const isInsideFence = fenceStateAt(fullString, offset, initialFence).length > 0;
    if (isInsideFence) {
      return match;
    }

    // Fail-open: check inline code
    if (isInsideInlineCode(fullString, offset)) {
      return match;
    }

    // If opening tag, increment open count
    if (!match.startsWith('</')) {
      state.totalOpen += 1;
      return match;
    }

    const tagCloses = (match.match(CLOSE_TAG) || []).length || 1;
    const unclosedBefore = state.totalOpen - state.totalClose;

    // Consume only closers that balance prior open tags; extra closers in the
    // same cluster are still orphans and must not leak through.
    if (unclosedBefore > 0) {
      const pairedCloses = Math.min(unclosedBefore, tagCloses);
      const orphanCloses = tagCloses - pairedCloses;
      state.totalClose += pairedCloses;
      if (orphanCloses <= 0) return match;
      onArtifact?.({
        mode,
        detected: orphanCloses,
        removed: mode === 'sanitize' ? orphanCloses : 0,
        sample: match.trim(),
        provider,
        model,
        type: 'dsml',
      });
      if (mode !== 'sanitize') return match;
      let keptEnd = 0;
      let kept = 0;
      const closer = new RegExp(DSML_CLOSE, 'gu');
      let closerMatch;
      while ((closerMatch = closer.exec(match)) !== null) {
        kept += 1;
        if (kept === pairedCloses) {
          keptEnd = closerMatch.index + closerMatch[0].length;
          break;
        }
      }
      return keptEnd > 0 ? match.slice(0, keptEnd) : '';
    }

    // Orphan closing tag / cluster
    onArtifact?.({
      mode,
      detected: tagCloses,
      removed: mode === 'sanitize' ? tagCloses : 0,
      sample: match.trim(),
      provider,
      model,
      type: 'dsml',
    });
    return mode === 'sanitize' ? '' : match;
  });

  setFenceState(state, fenceStateAt(text, text.length, initialFence));

  return out;
}

// End-of-stream tail sanitizer
function sanitizeTailArtifacts(text, state, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  isStreamEnd = false,
  onArtifact,
  provider = '',
  model = '',
} = {}) {
  if (!text) return text;
  let result = text;

  const unclosedBefore = state.totalOpen - state.totalClose;
  const incompMatch = result.match(INCOMPLETE_TAIL);
  if (state.fenceLength === 0 && unclosedBefore <= 0 && incompMatch && !isInsideInlineCode(result, incompMatch.index)) {
    const incompCloses = incompMatch ? (incompMatch[0].match(CLOSE_TAG) || []).length : 0;
    onArtifact?.({
      mode,
      detected: Math.max(incompCloses, 1),
      removed: mode === 'sanitize' ? Math.max(incompCloses, 1) : 0,
      sample: incompMatch ? incompMatch[0] : '',
      provider,
      model,
      type: 'incomplete-dsml',
    });
    if (mode === 'sanitize') result = result.replace(INCOMPLETE_TAIL, '');
  }

  const brokenCustomLength = brokenCustomTokenTailLength(result, customTokens);
  if (state.fenceLength === 0 && brokenCustomLength > 0) {
    const brokenStart = result.length - brokenCustomLength;
    if (!isInsideInlineCode(result, brokenStart)) {
      const sample = result.slice(brokenStart);
      onArtifact?.({
        mode,
        detected: 1,
        removed: mode === 'sanitize' ? 1 : 0,
        sample,
        provider,
        model,
        type: 'custom-token',
      });
      if (mode === 'sanitize') result = result.slice(0, brokenStart);
    }
  }

  if (cleanThinkArtifacts) {
    const markerMatch = result.match(TRAILING_THINK_MARKERS);
    if (state.fenceLength === 0 && markerMatch && !isInsideInlineCode(result, markerMatch.index)) {
      onArtifact?.({
        mode,
        detected: 1,
        removed: mode === 'sanitize' ? 1 : 0,
        sample: markerMatch ? markerMatch[0] : '',
        provider,
        model,
        type: 'think-marker',
      });
      if (mode === 'sanitize') result = result.replace(TRAILING_THINK_MARKERS, '');
    }

    // Auto-close unclosed <think> ONLY when entire stream finishes (#82)
    if (isStreamEnd && state.fenceLength === 0 && state.thinkDepth > 0) {
      onArtifact?.({
        mode,
        detected: 1,
        removed: 0,
        sample: 'auto-closed unclosed <think>',
        provider,
        model,
        type: 'think-repair',
      });
      if (mode === 'sanitize') result += '\n</think>\n';
      state.thinkDepth = 0;
    }
  }

  return result;
}

export function sanitizeStandaloneText(text, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  onArtifact,
  provider = '',
  model = '',
} = {}) {
  if (!text || typeof text !== 'string') return text;
  const state = {
    totalOpen: 0,
    totalClose: 0,
    fenceChar: '',
    fenceLength: 0,
    thinkDepth: 0,
    thinkOpenHasContent: false,
  };
  const opts = { mode, cleanThinkArtifacts, onArtifact, provider, model };
  const tokens = normalizeCustomTokens(customTokens);
  let result = cleanThinkArtifacts ? processThinkSegment(text, state, opts) : text;
  const fenceBase = cloneFenceState(fenceStateOf(state));
  result = sanitizeDsmlSegment(result, state, opts);
  result = processCustomSegment(result, fenceBase, tokens, opts);
  result = sanitizeTailArtifacts(result, state, { ...opts, customTokens: tokens, isStreamEnd: true });
  return result;
}

function findOpenInlineCodeStartBefore(text, offset) {
  const runs = new RegExp(String.fromCharCode(96) + '+', 'g');
  let opening = null;
  let match;
  while ((match = runs.exec(text)) !== null && match.index < offset) {
    if (opening === null) {
      opening = { index: match.index, length: match[0].length };
    } else if (match[0].length === opening.length) {
      opening = null;
    }
  }
  return opening ? opening.index : -1;
}
function safeCutIndex(buffer, targetCut) {
  const minScan = Math.max(0, targetCut - MAX_TAG_SCAN);
  const lastGt = buffer.lastIndexOf('>', targetCut - 1);
  const searchFrom = Math.max(lastGt + 1, minScan);
  const tagStart = buffer.indexOf('<', searchFrom);
  let cut = targetCut;
  if (tagStart !== -1 && tagStart < targetCut) cut = tagStart;
  // Keep an inline-code span intact until its matching delimiter is in the
  // buffer; otherwise an opening backtick could be emitted before its tag.
  const inlineStart = findOpenInlineCodeStartBefore(buffer, cut);
  if (inlineStart >= 0) cut = Math.min(cut, inlineStart);
  return cut;
}

export async function* sanitizeDsmlArtifacts(s, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  onArtifact,
  onSessionGuarded,
  provider = '',
  model = '',
} = {}) {
  let p = '';
  let i;
  let rawBlockText = '';
  let emittedBlockText = '';
  let sessionNotified = false;
  let streamCompleted = false;
  const state = { totalOpen: 0, totalClose: 0, fenceChar: '', fenceLength: 0, thinkDepth: 0, thinkOpenHasContent: false };
  const opts = { mode, cleanThinkArtifacts, onArtifact, provider, model };
  const tokens = normalizeCustomTokens(customTokens);

  const notifySessionOnce = () => {
    if (!sessionNotified) {
      sessionNotified = true;
      onSessionGuarded?.({ provider, model });
    }
  };

  const emitChunkText = (rawSlice, cleanText) => {
    rawBlockText += rawSlice;
    if (cleanText) emittedBlockText += cleanText;
  };

  const flush = async function* (isBlockOrStreamEnd, isStreamEnd = false) {
    if (!p) return;
    const rawP = p;
    let text = cleanThinkArtifacts ? processThinkSegment(p, state, opts) : p;
    const fenceBase = cloneFenceState(fenceStateOf(state));
    text = sanitizeDsmlSegment(text, state, opts);
    text = processCustomSegment(text, fenceBase, tokens, opts);
    if (isBlockOrStreamEnd) {
      text = sanitizeTailArtifacts(text, state, { ...opts, customTokens: tokens, isStreamEnd });
    }
    emitChunkText(rawP, text);
    if (text) yield { type: 'text-delta', index: i, text };
    p = '';
    i = undefined;
  };

  try {
    for await (const c of s) {
      if (c?.type === 'text-delta' && typeof c.text === 'string') {
        if (p && i !== c.index) yield* flush(true, false);
        i = c.index;
        p += c.text;

        if (p.length > KEEP) {
          const target = p.length - KEEP;
          const n = adjustCustomTokenCut(p, safeCutIndex(p, target), tokens);
          if (n > 0) {
            const rawPrefix = p.slice(0, n);
            let emitText = cleanThinkArtifacts ? processThinkSegment(rawPrefix, state, opts) : rawPrefix;
            const fenceBase = cloneFenceState(fenceStateOf(state));
            emitText = sanitizeDsmlSegment(emitText, state, opts);
            emitText = processCustomSegment(emitText, fenceBase, tokens, opts);
            emitChunkText(rawPrefix, emitText);
            if (emitText) yield { type: 'text-delta', index: i, text: emitText };
            p = p.slice(n);
          }
        }
        continue;
      }

      if (c?.type === 'block-start') {
        rawBlockText = '';
        emittedBlockText = '';
        yield* flush(false, false);
        yield c;
        continue;
      }

      if (c?.type === 'block-end') {
        const rawP = p;
        let flushedText = '';
        if (p) {
          for await (const chunk of flush(true, false)) {
            yield chunk;
            if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
              flushedText += chunk.text;
            }
          }
        }

        let block = c.block;
        const isTextBlock = !block?.type || block.type === 'text';
        if (block && typeof block.text === 'string' && isTextBlock) {
          if (rawBlockText && block.text === rawBlockText) {
            block = { ...block, text: emittedBlockText };
          } else if (rawP && block.text.endsWith(rawP)) {
            const prefix = block.text.slice(0, block.text.length - rawP.length);
            block = { ...block, text: prefix + flushedText };
          } else {
            // Standalone or non-streaming block fallback
            block = {
              ...block,
              text: sanitizeStandaloneText(block.text, {
                mode,
                cleanThinkArtifacts,
                customTokens,
                onArtifact: rawBlockText ? undefined : onArtifact,
                provider,
                model,
              }),
            };
          }
        }
        rawBlockText = '';
        emittedBlockText = '';
        yield { ...c, ...(block ? { block } : {}) };
        continue;
      }

      if (c?.type === 'finish') {
        yield* flush(true, true);
        notifySessionOnce();
        yield c;
        continue;
      }

      yield* flush(false, false);
      yield c;
    }
    yield* flush(true, true);
    streamCompleted = true;
  } finally {
    if (streamCompleted) notifySessionOnce();
  }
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

  if (typeof ctx.on === 'function') {
    const syncConfig = (nextConfig) => {
      activeConfig = unwrapConfig(nextConfig || initialConfig);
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
  };
  if (Object.prototype.hasOwnProperty.call(ctx, 'webServer') && ctx.webServer) {
    setupWebServer(ctx);
  } else if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], setupWebServer);
  }

  // Hook into llm/stream synchronously so callers receive an AsyncIterable directly
  registerEffect(() => ctx.on('llm/stream', (o, next) => {
    const current = getConfig();
    const s = next(o);
    if (current.mode === 'disabled' || !matchesScope(o, current)) {
      return s;
    }
    const provider = String(o?.providerId ?? o?.provider?.id ?? o?.provider ?? '').trim();
    const model = String(o?.modelId ?? o?.model?.id ?? o?.model?.name ?? o?.model ?? '').trim();
    const onArtifact = (x) => {
      recordArtifact(x);
      ctx.logger?.info?.('DSML closing-tag artifact detected', x);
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
      })
      : explicitWrapped;
    const salvaged = salvageMode === 'all' && !o?.purpose
      ? salvageNakedReasoning(tagSalvaged, {
        mode: current.mode,
        provider,
        model,
        onArtifact,
        conversationNonLatin: conversationIsNonLatin(o?.messages),
        hasUpstreamReasoning: () => upstreamSawReasoning,
      })
      : tagSalvaged;
    return sanitizeDsmlArtifacts(salvaged, {
      mode: current.mode,
      cleanThinkArtifacts: Boolean(current.cleanThinkArtifacts),
      customTokens: current.customTokens,
      provider,
      model,
      onArtifact,
      onSessionGuarded: () => {
        recordSessionGuarded({ provider, model });
      },
    });
  }), 'dsh-dsml-artifact-guard: stream hook');
}

