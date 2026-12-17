import Schema from '@deepseek-ai/schemastery';
import { registerPluginUpdater } from './updater.js';
import { registerPluginTelemetry, recordArtifact, recordSessionGuarded } from './telemetry.js';
import { checkRequestMethod } from './request-trust.js';
import {
  conversationIsNonLatin,
  salvageNakedReasoning,
} from './naked-reasoning.js';

export { checkRequestMethod, conversationIsNonLatin, salvageNakedReasoning };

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
const REASONING_TAGS = 'think|thinking|reasoning';
const REASONING_OPEN = new RegExp('<(' + REASONING_TAGS + ')(?:\\s[^>]*)?>', 'iy');
const REASONING_CLOSE = new RegExp('</(?:' + REASONING_TAGS + ')\\s*>', 'iy');
const REASONING_HOLD = 24;
const MAX_REASONING_TAG_HOLD = 1024;
const FENCE_MIN = 3;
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
  salvageReasoning: Schema.boolean().default(false).volatile().description('Move leaked reasoning spans (think, thinking or reasoning tags) out of the answer channel into a reasoning block'),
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
function fenceLengthAt(text, offset, initialLength = 0) {
  const fences = /`{3,}/g;
  let length = initialLength;
  let match;
  while ((match = fences.exec(text)) !== null && match.index < offset) {
    const runLength = match[0].length;
    if (length === 0) length = runLength;
    else if (runLength >= length) length = 0;
  }
  return length;
}
// Strips user-provided literal artifacts outside code fences and inline code
function processCustomSegment(segment, fenceBase, tokens, { mode = 'sanitize', onArtifact, provider = '', model = '' } = {}) {
  if (!segment || tokens.length === 0) return segment;
  const re = customTokenRegex(tokens);
  if (!re) return segment;
  let detectedCount = 0;
  let sample = '';
  const out = segment.replace(re, (match, offset, fullString) => {
    if (fenceLengthAt(fullString, offset, fenceBase) > 0) return match;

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
  THINK_TOKEN.lastIndex = 0;
  const out = segment.replace(THINK_TOKEN, (match, offset, fullString) => {
    // Fail-open: check code fence
    const isInsideFence = fenceLengthAt(fullString, offset, state.fenceLength) > 0;
    if (isInsideFence || isInsideInlineCode(fullString, offset)) return match;

    if (match[1] !== '/') {
      state.thinkDepth += 1;
      return match;
    }
    if (state.thinkDepth > 0) {
      state.thinkDepth -= 1;
      return match;
    }
    orphanCount += 1;
    return mode === 'sanitize' ? '' : match;
  });
  THINK_TOKEN.lastIndex = 0;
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
  DSML_CLUSTER.lastIndex = 0;

  const out = text.replace(DSML_CLUSTER, (match, offset, fullString) => {
    // Fail-open: check code fence
    const isInsideFence = fenceLengthAt(fullString, offset, state.fenceLength) > 0;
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

  state.fenceLength = fenceLengthAt(text, text.length, state.fenceLength);

  return out;
}

// End-of-stream tail sanitizer
function sanitizeTailArtifacts(text, state, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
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
    fenceLength: 0,
    thinkDepth: 0,
  };
  const opts = { mode, cleanThinkArtifacts, onArtifact, provider, model };
  const tokens = normalizeCustomTokens(customTokens);
  let result = cleanThinkArtifacts ? processThinkSegment(text, state, opts) : text;
  const fenceBase = state.fenceLength;
  result = sanitizeDsmlSegment(result, state, opts);
  result = processCustomSegment(result, fenceBase, tokens, opts);
  result = sanitizeTailArtifacts(result, state, { ...opts, isStreamEnd: true });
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
  const state = { totalOpen: 0, totalClose: 0, fenceLength: 0, thinkDepth: 0 };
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
    const fenceBase = state.fenceLength;
    text = sanitizeDsmlSegment(text, state, opts);
    text = processCustomSegment(text, fenceBase, tokens, opts);
    if (isBlockOrStreamEnd) {
      text = sanitizeTailArtifacts(text, state, { ...opts, isStreamEnd });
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
          const n = safeCutIndex(p, target);
          if (n > 0) {
            const rawPrefix = p.slice(0, n);
            let emitText = cleanThinkArtifacts ? processThinkSegment(rawPrefix, state, opts) : rawPrefix;
            const fenceBase = state.fenceLength;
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

// Probes a sticky matcher at one offset, so a tag split across deltas can still
// be recognised without re-scanning from the start of the buffer.
function matchAt(re, text, at) {
  re.lastIndex = at;
  const m = re.exec(text);
  return m && m.index === at ? m[0] : null;
}

/**
 * Moves reasoning spans a model wrote into the answer channel into a native
 * reasoning block.
 *
 * One upstream chunk in, at most one short tail held back: only a '<' that may
 * still grow into a tag, or an incomplete fence marker, is carried to the next
 * delta. A text block that starts with an open tag never becomes a block at all
 * — its block-start is withheld until the first content decides — so a leaked
 * block turns into a reasoning block instead of an empty text block followed by
 * one. Blocks that were not rewritten pass through untouched, original
 * block-end included; a response that was rewritten drops replayState, which
 * the assembler aligns to block positions one for one.
 */
export async function* salvageReasoningChannel(s, {
  mode = 'sanitize',
  onArtifact,
  onUpstreamReasoning,
  provider = '',
  model = '',
} = {}) {
  if (mode === 'disabled') {
    for await (const c of s) yield c;
    return;
  }

  const rewrite = mode === 'sanitize';
  let buf = '';
  let channel = null;
  let currentIndex;
  let upstreamIndex;
  let upstreamOutIndex;
  let ownsCurrentBlock = false;
  let pendingStart = null;
  let pendingBlock = null;
  let fenceDelimiterLength = 0;
  let inlineDelimiterLength = 0;
  let rewritten = false;
  const emitted = new Map();
  const swallowed = new Set();
  const usedIndices = new Set();
  const indexMap = new Map();
  let nextIndexCursor = 0;

  const markUsed = (idx) => {
    usedIndices.add(idx);
    if (idx >= nextIndexCursor) nextIndexCursor = idx + 1;
  };

  const allocFreshIndex = () => {
    while (usedIndices.has(nextIndexCursor)) nextIndexCursor += 1;
    const idx = nextIndexCursor;
    usedIndices.add(idx);
    nextIndexCursor += 1;
    return idx;
  };

  // Preserve upstream non-negative indices verbatim unless an earlier split
  // already claimed that integer, in which case remap the incoming block cleanly.
  const bindUpstreamIndex = (rawIdx) => {
    if (indexMap.has(rawIdx)) return indexMap.get(rawIdx);
    if (typeof rawIdx === 'number' && Number.isSafeInteger(rawIdx) && rawIdx >= 0 && !usedIndices.has(rawIdx)) {
      markUsed(rawIdx);
      indexMap.set(rawIdx, rawIdx);
      return rawIdx;
    }
    const fresh = allocFreshIndex();
    indexMap.set(rawIdx, fresh);
    return fresh;
  };

  const withIndex = (chunk, idx) => (chunk.index === idx ? chunk : { ...chunk, index: idx });

  const report = (sample) => {
    onArtifact?.({ mode, detected: 1, removed: 0, sample, provider, model, type: 'think-salvage' });
  };

  const pushText = (out, text) => {
    if (!text) return;
    if (pendingStart) {
      out.push(pendingStart);
      pendingStart = null;
    }
    if (pendingBlock) {
      out.push(pendingBlock);
      pendingBlock = null;
    }
    out.push({ type: channel === 'reasoning' ? 'reasoning-delta' : 'text-delta', index: currentIndex, text });
    emitted.set(currentIndex, (emitted.get(currentIndex) ?? '') + text);
  };

  const releaseStart = (out) => {
    if (!pendingStart) return;
    out.push(pendingStart);
    pendingStart = null;
  };

  // Closes the block the buffer writes to. An upstream block is also remembered so
  // its own block-end is swallowed; a synthetic start that never received content
  // is dropped instead of being emitted empty.
  const closeChannel = (out) => {
    if (channel === null) return;
    if (pendingBlock) {
      pendingBlock = null;
      channel = null;
      currentIndex = undefined;
      ownsCurrentBlock = false;
      return;
    }
    if (!ownsCurrentBlock && upstreamIndex !== undefined) swallowed.add(upstreamIndex);
    out.push({ type: 'block-end', index: currentIndex, block: { type: channel, text: emitted.get(currentIndex) ?? '' } });
    channel = null;
    currentIndex = undefined;
    ownsCurrentBlock = false;
  };

  // Closes a block this stage opened; an untouched upstream block closes through
  // its own block-end so adapter-private fields survive.
  const closeSynthetic = (out) => {
    if (!ownsCurrentBlock) return;
    closeChannel(out);
  };

  const openReasoning = (out, tag) => {
    report(tag);
    rewritten = true;
    if (pendingStart) {
      // The block began with the tag: reuse its reserved index cleanly.
      swallowed.add(upstreamIndex);
      currentIndex = pendingStart.index;
      pendingStart = null;
      channel = null;
    } else if (emitted.has(currentIndex)) {
      closeChannel(out);
      currentIndex = allocFreshIndex();
    } else {
      // Delta-only block that started directly with the reasoning tag.
      if (upstreamIndex !== undefined) swallowed.add(upstreamIndex);
      if (currentIndex === undefined) currentIndex = allocFreshIndex();
    }
    channel = 'reasoning';
    ownsCurrentBlock = true;
    // Opened on first content: an empty span (<thinking></thinking>) yields no block.
    pendingBlock = { type: 'block-start', index: currentIndex, blockType: 'reasoning' };
  };

  const openText = (out) => {
    rewritten = true;
    if (channel === 'reasoning') {
      // An empty reasoning span never became a block, so nothing is closed here.
      if (pendingBlock) pendingBlock = null;
      else out.push({ type: 'block-end', index: currentIndex, block: { type: 'reasoning', text: emitted.get(currentIndex) ?? '' } });
      channel = null;
      currentIndex = undefined;
      ownsCurrentBlock = false;
    }
    channel = 'text';
    currentIndex = allocFreshIndex();
    ownsCurrentBlock = true;
    pendingBlock = { type: 'block-start', index: currentIndex, blockType: 'text' };
  };

  // Emits everything except reasoning tags seen outside code fences and inline
  // code. With final unset an ambiguous tail stays buffered for the next delta.
  const drain = (final) => {
    const out = [];
    let i = 0;
    let emitFrom = 0;
    let holdFrom = -1;
    while (i < buf.length) {
      const ch = buf[i];

      if (ch === '`') {
        let j = i;
        while (j < buf.length && buf[j] === '`') j += 1;
        if (j - i >= FENCE_MIN) {
          const runLength = j - i;
          if (fenceDelimiterLength === 0) fenceDelimiterLength = runLength;
          else if (runLength >= fenceDelimiterLength) fenceDelimiterLength = 0;
          inlineDelimiterLength = 0;
          i = j;
          continue;
        }
        if (!final && j === buf.length) {
          holdFrom = i;
          break;
        }
        if (fenceDelimiterLength === 0) {
          let escaped = 0;
          for (let k = i - 1; k >= 0 && buf[k] === '\\'; k -= 1) escaped += 1;
          if (escaped % 2 === 0) {
            const runLength = j - i;
            if (inlineDelimiterLength === 0) inlineDelimiterLength = runLength;
            else if (inlineDelimiterLength === runLength) inlineDelimiterLength = 0;
          }
        }
        i = j;
        continue;
      }
      if (ch === '<' && fenceDelimiterLength === 0 && inlineDelimiterLength === 0 && channel) {
        const tag = channel === 'text' ? matchAt(REASONING_OPEN, buf, i) : matchAt(REASONING_CLOSE, buf, i);
        if (tag && !rewrite) {
          // Audit mode: report the span, leave the text exactly as it came.
          report(tag);
          i += 1;
          continue;
        }
        if (tag) {
          pushText(out, buf.slice(emitFrom, i));
          if (channel === 'text') openReasoning(out, tag);
          else openText(out);
          i += tag.length;
          emitFrom = i;
          continue;
        }
        if (!final && buf.indexOf('>', i) === -1) {
          const tail = buf.slice(i).toLowerCase();
          const isReasoningTagPrefix = ['<think', '<thinking', '<reasoning'].some((t) =>
            tail.startsWith(t) || t.startsWith(tail)
          );
          const holdLimit = isReasoningTagPrefix ? MAX_REASONING_TAG_HOLD : REASONING_HOLD;
          if (buf.length - i <= holdLimit) {
            holdFrom = i;
            break;
          }
        }
      }
      i += 1;
    }
    const end = holdFrom >= 0 ? holdFrom : buf.length;
    pushText(out, buf.slice(emitFrom, end));
    buf = holdFrom >= 0 ? buf.slice(holdFrom) : '';
    return out;
  };

  for await (const c of s) {
    const out = [];

    if (c?.type === 'text-delta' && typeof c.text === 'string') {
      if (c.text === '' && !ownsCurrentBlock && (channel === null || upstreamIndex === c.index)) {
        // Empty deltas do not end a block. Keep any ambiguous tag tail buffered
        // so the next non-empty delta can complete it.
        out.push(...drain(false));
        if (channel === null) {
          upstreamOutIndex = bindUpstreamIndex(c.index);
          channel = 'text';
          currentIndex = upstreamOutIndex;
        }
        upstreamIndex = c.index;
        if (!pendingStart && buf.length === 0) out.push(withIndex(c, currentIndex));
        yield* out;
        continue;
      }
      if (upstreamIndex !== undefined && c.index !== upstreamIndex) {
        // Delta-only protocols can open a block without a block-start; only a
        // block this stage invented is closed here.
        out.push(...drain(true));
        closeSynthetic(out);
        releaseStart(out);
        indexMap.delete(upstreamIndex);
        channel = null;
        currentIndex = undefined;
        upstreamOutIndex = undefined;
      }
      if (channel === null) {
        upstreamOutIndex = bindUpstreamIndex(c.index);
        channel = 'text';
        currentIndex = upstreamOutIndex;
      }
      upstreamIndex = c.index;
      buf += c.text;
      out.push(...drain(false));
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'block-start') {
      out.push(...drain(true));
      closeSynthetic(out);
      releaseStart(out);
      if (upstreamIndex !== undefined) indexMap.delete(upstreamIndex);
      inlineDelimiterLength = 0;
      upstreamIndex = c.index;
      const mapped = bindUpstreamIndex(c.index);
      upstreamOutIndex = mapped;
      if (c.blockType === 'reasoning') onUpstreamReasoning?.();
      if (rewrite && (!c.blockType || c.blockType === 'text')) {
        // Withheld until the first content shows whether the block is reasoning.
        pendingStart = withIndex(c, mapped);
        channel = 'text';
        currentIndex = mapped;
        ownsCurrentBlock = false;
      } else {
        channel = null;
        currentIndex = undefined;
        ownsCurrentBlock = false;
        out.push(withIndex(c, mapped));
      }
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'reasoning-delta' || c?.type === 'tool-call-delta') {
      if (c.type === 'reasoning-delta') onUpstreamReasoning?.();
      out.push(...drain(false));
      const mapped = bindUpstreamIndex(c.index);
      out.push(withIndex(c, mapped));
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'block-end') {
      out.push(...drain(true));
      closeSynthetic(out);
      inlineDelimiterLength = 0;
      const mapped = bindUpstreamIndex(c.index);
      if (pendingStart && pendingStart.index === mapped) releaseStart(out);
      channel = null;
      currentIndex = undefined;
      ownsCurrentBlock = false;
      if (!swallowed.has(c.index)) out.push(withIndex(c, mapped));
      indexMap.delete(c.index);
      upstreamIndex = undefined;
      upstreamOutIndex = undefined;
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'finish') {
      out.push(...drain(true));
      closeSynthetic(out);
      releaseStart(out);
      inlineDelimiterLength = 0;
      if (rewritten && c.replayState !== undefined) {
        const rest = { ...c };
        delete rest.replayState;
        out.push(rest);
      } else {
        out.push(c);
      }
      channel = null;
      currentIndex = undefined;
      ownsCurrentBlock = false;
      if (out.length > 0) yield* out;
      continue;
    }

    out.push(...drain(false));
    out.push(c);
    if (out.length > 0) yield* out;
  }

  const tail = [];
  tail.push(...drain(true));
  closeSynthetic(tail);
  releaseStart(tail);
  if (tail.length > 0) yield* tail;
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
    const tagSalvaged = current.salvageReasoning
      ? salvageReasoningChannel(s, {
        mode: current.mode,
        provider,
        model,
        onArtifact,
        onUpstreamReasoning: () => { upstreamSawReasoning = true; },
      })
      : s;
    const salvaged = current.salvageReasoning && !o?.purpose && conversationIsNonLatin(o?.messages)
      ? salvageNakedReasoning(tagSalvaged, {
        mode: current.mode,
        provider,
        model,
        onArtifact,
        conversationNonLatin: true,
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

