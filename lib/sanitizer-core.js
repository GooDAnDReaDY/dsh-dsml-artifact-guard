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
export const KEEP = 96;
const MAX_TAG_SCAN = 1024;
const MAX_CUSTOM_TOKENS = 32;
const MIN_CUSTOM_TOKEN_LENGTH = 2;
const MAX_CUSTOM_TOKEN_LENGTH = 64;
export const MAX_ABORT_HOLD = 64 * 1024;

import { cloneFenceState, fenceStateAt, fenceStateOf, findOpenInlineCodeStartBefore, isInsideInlineCode, setFenceState } from './text-fence.js';
import { SEAM_SENTINEL, processSpecialMarkersSegment, processXmlToolClosersSegment, tidySeams } from './r2-cleaners.js';
import { resolveCustomTokens } from './presets.js';

let cachedCustomKey = null;
let cachedCustomRegex = null;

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

export function adjustCustomTokenCut(buffer, cut, tokens) {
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

// Strips user-provided literal artifacts outside code fences and inline code
function processCustomSegment(segment, fenceBase, tokens, { mode = 'sanitize', onArtifact, provider = '', model = '', channel } = {}) {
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
    return mode === 'sanitize' ? SEAM_SENTINEL : match;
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
      ...(channel ? { channel } : {}),
    });
  }
  return out;
}

// Tracks <think> nesting depth across segments so orphan </think> tags can be stripped (Issue #82)
function processThinkSegment(segment, state, { mode = 'sanitize', onArtifact, provider = '', model = '', channel } = {}) {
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
        return mode === 'sanitize' ? SEAM_SENTINEL : match;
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
    return mode === 'sanitize' ? SEAM_SENTINEL : match;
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
      ...(channel ? { channel } : {}),
    });
  }
  return out;
}

// Strips orphan DSML leaks mid-stream or at tail, preserving tag balance and fail-open (#81)
function sanitizeDsmlSegment(text, state, { mode = 'sanitize', onArtifact, provider = '', model = '', channel } = {}) {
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
        ...(channel ? { channel } : {}),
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
      return keptEnd > 0 ? match.slice(0, keptEnd) + SEAM_SENTINEL : SEAM_SENTINEL;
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
      ...(channel ? { channel } : {}),
    });
    return mode === 'sanitize' ? SEAM_SENTINEL : match;
  });

  setFenceState(state, fenceStateAt(text, text.length, initialFence));

  return out;
}

export function createSanitizeState() {
  return {
    totalOpen: 0,
    totalClose: 0,
    fenceChar: '',
    fenceLength: 0,
    thinkDepth: 0,
    thinkOpenHasContent: false,
    xmlToolOpen: Object.create(null),
  };
}

export function findUnclosedDsmlOpenStart(text, initialFence = { char: '', length: 0 }) {
  DSML_CLUSTER.lastIndex = 0;
  const stack = [];
  let match;
  while ((match = DSML_CLUSTER.exec(text)) !== null) {
    if (fenceStateAt(text, match.index, initialFence).length > 0) continue;
    if (isInsideInlineCode(text, match.index)) continue;
    if (!match[0].startsWith('</')) {
      stack.push(match.index);
    } else {
      const closes = (match[0].match(CLOSE_TAG) || []).length || 1;
      for (let k = 0; k < closes && stack.length > 0; k += 1) stack.pop();
    }
  }
  DSML_CLUSTER.lastIndex = 0;
  return stack.length > 0 ? stack[0] : -1;
}

// End-of-stream tail sanitizer
function sanitizeTailArtifacts(text, state, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  isStreamEnd = false,
  stripAbortedDsml = false,
  abnormalEnding = false,
  autoCloseThink = true,
  initialFence = { char: '', length: 0 },
  onArtifact,
  provider = '',
  model = '',
  channel,
} = {}) {
  if (!text) return text;
  let result = text;
  const channelField = channel ? { channel } : {};

  if (stripAbortedDsml && abnormalEnding && state.fenceLength === 0 && state.totalOpen > state.totalClose) {
    const openStart = findUnclosedDsmlOpenStart(result, initialFence);
    if (openStart >= 0 && !isInsideInlineCode(result, openStart)) {
      onArtifact?.({
        mode,
        detected: 1,
        removed: mode === 'sanitize' ? 1 : 0,
        sample: result.slice(openStart, openStart + 160),
        provider,
        model,
        type: 'aborted-dsml',
        ...channelField,
      });
      if (mode === 'sanitize') {
        result = result.slice(0, openStart) + SEAM_SENTINEL;
        state.totalClose = state.totalOpen;
      }
    }
  }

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
      ...channelField,
    });
    if (mode === 'sanitize') result = result.replace(INCOMPLETE_TAIL, SEAM_SENTINEL);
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
        ...channelField,
      });
      if (mode === 'sanitize') result = result.slice(0, brokenStart) + SEAM_SENTINEL;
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
        ...channelField,
      });
      if (mode === 'sanitize') result = result.replace(TRAILING_THINK_MARKERS, SEAM_SENTINEL);
    }

    if (autoCloseThink && isStreamEnd && state.fenceLength === 0 && state.thinkDepth > 0) {
      onArtifact?.({
        mode,
        detected: 1,
        removed: 0,
        sample: 'auto-closed unclosed <think>',
        provider,
        model,
        type: 'think-repair',
        ...channelField,
      });
      if (mode === 'sanitize') result += '\n</think>\n';
      state.thinkDepth = 0;
    }
  }

  return result;
}

function runSecondaryCleaners(text, fenceBase, state, opts) {
  let out = text;
  if (opts.cleanSpecialMarkers) out = processSpecialMarkersSegment(out, fenceBase, opts);
  if (opts.cleanXmlToolClosers) out = processXmlToolClosersSegment(out, fenceBase, state, opts);
  return out;
}

export function processStreamSegment(raw, state, tokens, opts, {
  applyThink = true,
  applyTail = false,
  isStreamEnd = false,
  abnormalEnding = false,
} = {}) {
  let source = raw;
  let sentinelPlaceholder = null;
  if (source.includes(SEAM_SENTINEL)) {
    let index = 0;
    do {
      sentinelPlaceholder = '\uE001SEAM' + index + '\uE001';
      index += 1;
    } while (source.includes(sentinelPlaceholder));
    source = source.split(SEAM_SENTINEL).join(sentinelPlaceholder);
  }
  let text = source;
  if (applyThink && opts.cleanThinkArtifacts) text = processThinkSegment(text, state, opts);
  const fenceBase = cloneFenceState(fenceStateOf(state));
  text = sanitizeDsmlSegment(text, state, opts);
  text = runSecondaryCleaners(text, fenceBase, state, opts);
  text = processCustomSegment(text, fenceBase, tokens, opts);
  if (applyTail) {
    text = sanitizeTailArtifacts(text, state, {
      ...opts,
      customTokens: tokens,
      isStreamEnd,
      abnormalEnding,
      initialFence: fenceBase,
      autoCloseThink: opts.autoCloseThink !== false,
    });
  }
  let result = tidySeams(text, opts.tidySeamWhitespace !== false);
  if (sentinelPlaceholder) result = result.split(sentinelPlaceholder).join(SEAM_SENTINEL);
  return result;
}

export function sanitizeStandaloneText(text, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  cleanSpecialMarkers = false,
  cleanXmlToolClosers = false,
  tidySeamWhitespace = true,
  stripAbortedDsml = false,
  autoCloseThink = true,
  skipThinkProcess = false,
  tokenPresets = [],
  onArtifact,
  provider = '',
  model = '',
  channel,
} = {}) {
  if (!text || typeof text !== 'string') return text;
  const state = createSanitizeState();
  const opts = {
    mode,
    cleanThinkArtifacts,
    cleanSpecialMarkers,
    cleanXmlToolClosers,
    tidySeamWhitespace,
    stripAbortedDsml,
    autoCloseThink,
    onArtifact,
    provider,
    model,
    channel,
  };
  const tokens = resolveCustomTokens(customTokens, tokenPresets);
  return processStreamSegment(text, state, tokens, opts, {
    applyThink: !skipThinkProcess,
    applyTail: true,
    isStreamEnd: true,
    abnormalEnding: false,
  });
}

export function safeCutIndex(buffer, targetCut) {
  const minScan = Math.max(0, targetCut - MAX_TAG_SCAN);
  const lastGt = buffer.lastIndexOf('>', targetCut - 1);
  const searchFrom = Math.max(lastGt + 1, minScan);
  const tagStart = buffer.indexOf('<', searchFrom);
  let cut = targetCut;
  if (tagStart !== -1 && tagStart < targetCut) cut = tagStart;
  const inlineStart = findOpenInlineCodeStartBefore(buffer, cut);
  if (inlineStart >= 0) cut = Math.min(cut, inlineStart);
  return cut;
}

