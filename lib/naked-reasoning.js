/**
 * Heuristic detector and stream stage for unmarked ("naked") reasoning prose
 * leaked into the assistant answer channel by OpenAI-compatible gateways that
 * flatten chain-of-thought into `delta.content` without reasoning fields or tags.
 *
 * Designed around precision-first principles:
 * - Only activates for non-Latin conversations (CJK, Cyrillic, Kana, Hangul, Arabic)
 *   where the candidate block is unstructured, nearly zero non-Latin script, and
 *   carries explicit first-person/meta narration cues.
 * - Never activates when the upstream stream already emitted native reasoning deltas
 *   or for auxiliary background requests (`o.purpose` present).
 * - Never moves markdown-structured answers, JSON payloads, code fences, or error banners.
 * - Releases native-script or structured replies immediately without waiting for buffer fill.
 * - Supports both explicit block-start/block-end streams and delta-only streams, preserving
 *   strictly non-negative, collision-free block indices compatible with AssistantStreamAccumulator.
 */

import { withIdleTicks } from './idle.js';

const NON_LATIN_SCRIPT = /[\u0400-\u04ff\u0600-\u06ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;

const OPENER = /^(?:thinking(?:\s+process)?\s*:|reasoning\s*:|let me\b|let's\b|let us\b|first[,\s]+(?:let me|let's|i need to|i should|i'll)\b|now[,\s]+(?:let|let's|i)\b|wait\b|hmm+\b|actually\b|okay[,\s]+(?:let|i|the|so)\b|ok[,\s]+(?:let|i|the|so)\b|i need to\b|i should\b|i'll\b|i will (?:check|look|read|inspect|search|examine|verify|test)\b|we need to\b|next,?\s+i\b|looking at\b|checking\b|reading\b|searching\b|inspecting\b)/i;

const META = /\b(let me|let's|let us|i need to|i should|i'll|we need|the user|the question|the request|the task|wait\b|hmm+|actually\b|so the|now let|next step|i see\b|looks like)\b/gi;

const CONTINUATION_VERB = /\b(let me|let's|check|search|read|inspect|look for|verify|profile|config|source|issue|error)\b/i;

const ERROR_BANNER = /^\s*(?:the model returned an empty response\b|error:|warning:|rate limit\b|service unavailable\b|bad gateway\b|gateway timeout\b|http\s+[45]\d\d\b|request failed\b)/i;

const STRUCTURE = [
  /^#{1,6}\s/m,
  /^\s*[-*+]\s+/m,
  /^\s*\d+[.)]\s+/m,
  /^\s*\|.*\|/m,
  /^\s*>/m,
  /^```/m,
  /\n```/,
  /\*\*[^*\n]+\*\*/,
];

export const DEFAULT_NAKED_DECIDE_CHARS = 96;
const FAST_RELEASE_MIN_CHARS = 8;
const EXPLICIT_ENGLISH_HEADERS = ['thinking process:', 'chain of thought:'];
const EXPLICIT_TRANSITION = /\r?\n[ \t]*(?:Final Answer|Answer)\s*:/i;
const WRAP_HOLD_TAIL = 28;

function explicitHeaderMatch(text) {
  const trimmed = String(text || '').trimStart().toLowerCase();
  return EXPLICIT_ENGLISH_HEADERS.some((prefix) => trimmed.startsWith(prefix));
}

function explicitHeaderPossible(text) {
  const source = String(text || '');
  const trimmed = source.trimStart().toLowerCase();
  if (!trimmed) return true;
  if (source.includes('\n')) return false;
  return EXPLICIT_ENGLISH_HEADERS.some((prefix) => prefix.startsWith(trimmed));
}

/**
 * Wraps explicit English `Thinking Process:` / `Chain of Thought:` sections into
 * synthetic <think> tags before the channel salvage stage, so `Final Answer:` /
 * `Answer:` transitions keep their text channel and get fresh block indices from
 * the standard allocator. Non-explicit text passes through without rewriting.
 */
export async function* wrapExplicitEnglishReasoning(s) {
  let mode = 'idle';
  let index;
  let prefix = '';
  let pending = '';

  const emitText = (out, text, at = index) => {
    if (text) out.push({ type: 'text-delta', index: at, text });
  };

  const scanWrapped = (out, input, final) => {
    const combined = pending + input;
    const transition = combined.match(EXPLICIT_TRANSITION);
    if (transition) {
      const before = combined.slice(0, transition.index);
      const after = combined.slice(transition.index);
      pending = '';
      emitText(out, before + '</think>' + after);
      mode = 'closed';
      return;
    }
    if (final) {
      emitText(out, combined);
      pending = '';
      return;
    }
    if (combined.length <= WRAP_HOLD_TAIL) {
      pending = combined;
      return;
    }
    emitText(out, combined.slice(0, combined.length - WRAP_HOLD_TAIL));
    pending = combined.slice(combined.length - WRAP_HOLD_TAIL);
  };

  const flushBlock = (out) => {
    if (mode === 'decide') {
      if (prefix) {
        emitText(out, prefix, index);
        prefix = '';
      }
      mode = 'pass';
      return;
    }
    if (mode === 'wrapped') {
      scanWrapped(out, '', true);
      mode = 'pass';
    }
  };

  for await (const c of s) {
    const out = [];
    if (c?.type === 'block-start') {
      flushBlock(out);
      mode = (!c.blockType || c.blockType === 'text') ? 'decide' : 'pass';
      index = c.index;
      prefix = '';
      pending = '';
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }
    if (c?.type === 'text-delta' && typeof c.text === 'string') {
      if (mode === 'idle') {
        mode = 'decide';
        index = c.index;
        prefix = '';
        pending = '';
      }
      if (index === undefined) index = c.index;
      if (mode === 'decide') {
        prefix += c.text;
        if (explicitHeaderMatch(prefix)) {
          mode = 'wrapped';
          pending = '<think>' + prefix;
          prefix = '';
          scanWrapped(out, '', false);
        } else if (!explicitHeaderPossible(prefix) || prefix.length > 40) {
          emitText(out, prefix, index);
          prefix = '';
          mode = 'pass';
        }
      } else if (mode === 'wrapped') {
        scanWrapped(out, c.text, false);
      } else {
        out.push(c);
      }
      if (out.length > 0) yield* out;
      continue;
    }
    if (c?.type === 'block-end') {
      flushBlock(out);
      mode = 'idle';
      index = undefined;
      prefix = '';
      pending = '';
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }
    if (c?.type === 'finish') {
      flushBlock(out);
      mode = 'idle';
      index = undefined;
      prefix = '';
      pending = '';
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }
    if (mode === 'decide' && prefix) {
      emitText(out, prefix, index);
      prefix = '';
      mode = 'pass';
    }
    if (mode === 'wrapped') {
      scanWrapped(out, '', true);
      mode = 'pass';
    }
    out.push(c);
    if (out.length > 0) yield* out;
  }
  const tail = [];
  flushBlock(tail);
  if (tail.length > 0) yield* tail;
}

/**
 * Fraction of non-Latin language script characters (CJK, Kana, Hangul, Cyrillic, Arabic).
 */
export function nonLatinRatio(text) {
  if (typeof text !== 'string' || text.length === 0) return 0;
  const hits = text.match(NON_LATIN_SCRIPT);
  return (hits ? hits.length : 0) / text.length;
}

/** Whether text carries markdown formatting typical of a formatted reply. */
export function hasStructure(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  const body = text.startsWith('```') ? '' : text;
  return STRUCTURE.some((re) => re.test(body)) || /```/.test(text);
}

/** Count distinct meta-narration markers in a span. */
export function metaStrength(text) {
  if (typeof text !== 'string' || text.length === 0) return 0;
  const seen = new Set();
  for (const m of text.matchAll(META)) seen.add(m[1].toLowerCase());
  return seen.size;
}

/** Whether text looks like a provider/gateway status or error notice that must remain visible. */
export function looksLikeErrorBanner(text) {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (ERROR_BANNER.test(trimmed)) return true;
  if (/please retry\.?\s*$/i.test(trimmed) && trimmed.length < 140 && !OPENER.test(trimmed) && metaStrength(trimmed) === 0) {
    return true;
  }
  return false;
}

/** Extract visible text from the latest real user turn (ignoring system reminders). */
export function conversationIsNonLatin(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const message = list[i];
    if (!message || message.role !== 'user') continue;
    const content = message.content;
    let text = '';
    if (typeof content === 'string') text = content;
    else if (Array.isArray(content)) {
      text = content
        .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n');
    }
    if (!text.trim()) continue;
    const withoutReminders = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
    const probe = withoutReminders.trim();
    if (!probe) continue;
    return nonLatinRatio(probe) >= 0.25;
  }
  return false;
}

/**
 * Classify a buffered text block in streaming or finalized state.
 * @returns {'pending' | 'reasoning' | 'text'}
 */
export function classifyNakedText(text, {
  conversationNonLatin = false,
  seenNativeReasoning = false,
  final = false,
  minChars = DEFAULT_NAKED_DECIDE_CHARS,
} = {}) {
  const body = typeof text === 'string' ? text : '';
  if (seenNativeReasoning) return 'text';
  const trimmed = body.trim();
  if (trimmed.length === 0) return final ? 'text' : 'pending';
  const trimmedStart = body.trimStart();
  const lowerStart = trimmedStart.toLowerCase();
  const explicitHeader = EXPLICIT_ENGLISH_HEADERS.some((prefix) => lowerStart.startsWith(prefix));
  const possibleHeaderPrefix = !explicitHeader && EXPLICIT_ENGLISH_HEADERS.some((prefix) => prefix.startsWith(lowerStart)) && !body.includes('\n');
  if (!conversationNonLatin) {
    if (explicitHeader) return !final && trimmedStart.length < 24 ? 'pending' : 'reasoning';
    if (possibleHeaderPrefix && !final) return 'pending';
    return 'text';
  }
  if (explicitHeader) return !final && trimmedStart.length < 24 ? 'pending' : 'reasoning';
  if (possibleHeaderPrefix && !final) return 'pending';
  if (/^\s*[[{]/.test(body)) return 'text';
  if (hasStructure(body)) return 'text';
  if (looksLikeErrorBanner(body)) return 'text';

  const ratio = nonLatinRatio(body);
  // Genuine target-language answers release immediately once clear script signal appears.
  if (ratio >= 0.25 && (trimmed.length >= FAST_RELEASE_MIN_CHARS || final)) return 'text';

  const decideAt = Number.isFinite(minChars) && minChars > 0 ? minChars : DEFAULT_NAKED_DECIDE_CHARS;
  if (!final && body.length < decideAt) return 'pending';

  if (ratio >= 0.05) return 'text';

  if (OPENER.test(trimmedStart)) return 'reasoning';
  if (metaStrength(body) >= 1 && trimmed.length >= 24) return 'reasoning';
  if (/^[a-z]/.test(trimmedStart) && CONTINUATION_VERB.test(body) && trimmed.length >= 40) return 'reasoning';

  return 'text';
}

/**
 * Stream transformer moving unmarked ("naked") English internal-monologue blocks
 * out of the text channel into reasoning blocks during non-Latin conversations.
 */
export async function* salvageNakedReasoning(s, {
  mode = 'sanitize',
  onArtifact,
  provider = '',
  model = '',
  conversationNonLatin = false,
  hasUpstreamReasoning,
  minChars = DEFAULT_NAKED_DECIDE_CHARS,
  maxHoldMs = 0,
} = {}) {
  if (mode === 'disabled') {
    for await (const c of s) yield c;
    return;
  }

  const rewrite = mode === 'sanitize';
  const decideAt = Number.isFinite(minChars) && minChars > 0 ? minChars : DEFAULT_NAKED_DECIDE_CHARS;
  const trackInternalReasoning = typeof hasUpstreamReasoning !== 'function';

  let hold = null;
  let seenNativeReasoning = false;
  let rewritten = false;

  const isNativeReasoningSeen = () => seenNativeReasoning || Boolean(hasUpstreamReasoning?.());

  const safeIndex = (idx) => (typeof idx === 'number' && Number.isSafeInteger(idx) && idx >= 0 ? idx : 0);

  const report = (sample) => {
    onArtifact?.({
      mode,
      detected: 1,
      removed: 0,
      sample: sample.slice(0, 160),
      provider,
      model,
      type: 'naked-reasoning',
    });
  };

  const resolveHold = (out, force) => {
    if (!hold || hold.kind) return;
    const verdict = classifyNakedText(hold.text, {
      conversationNonLatin,
      seenNativeReasoning: isNativeReasoningSeen(),
      final: force === true,
      minChars: decideAt,
    });
    if (verdict === 'pending' && !force) return;

    const idx = hold.index;
    if (verdict === 'reasoning') {
      report(hold.text);
      if (rewrite) {
        rewritten = true;
        hold.kind = 'reasoning';
        out.push({ type: 'block-start', index: idx, blockType: 'reasoning' });
        hold.emitted = hold.text;
        if (hold.text) out.push({ type: 'reasoning-delta', index: idx, text: hold.text });
        hold.rawChunks = [];
        hold.text = '';
        return;
      }
    }

    hold.kind = 'text';
    if (hold.start) out.push(hold.start);
    if (hold.rawChunks.length > 0) out.push(...hold.rawChunks);
    else if (hold.text) out.push({ type: 'text-delta', index: idx, text: hold.text });
    hold.rawChunks = [];
    hold.text = '';
  };

  const flushHold = (out) => {
    if (!hold) return;
    resolveHold(out, true);
    if (hold.kind === 'reasoning') {
      out.push({ type: 'block-end', index: hold.index, block: { type: 'reasoning', text: hold.emitted } });
    }
    hold = null;
  };

  for await (const c of withIdleTicks(s, maxHoldMs)) {
    const out = [];

    if (c?.type === '__idle__') {
      if (hold && hold.kind === null && !/<\s*$/.test(hold.text)) {
        const verdict = classifyNakedText(hold.text, {
          conversationNonLatin,
          seenNativeReasoning: isNativeReasoningSeen(),
          final: true,
          minChars: decideAt,
        });
        if (verdict !== 'reasoning') {
          hold.kind = 'text';
          if (hold.start) out.push(hold.start);
          if (hold.rawChunks.length > 0) out.push(...hold.rawChunks);
          else if (hold.text) out.push({ type: 'text-delta', index: hold.index, text: hold.text });
          hold.rawChunks = [];
          hold.text = '';
        }
      }
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'block-start') {
      flushHold(out);
      if (c.blockType === 'reasoning') {
        if (trackInternalReasoning) seenNativeReasoning = true;
        out.push(c);
      } else if (!c.blockType || c.blockType === 'text') {
        if (isNativeReasoningSeen()) {
          out.push(c);
        } else {
          hold = { start: c, index: safeIndex(c.index), text: '', rawChunks: [], kind: null, emitted: '' };
        }
      } else {
        out.push(c);
      }
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'text-delta' && typeof c.text === 'string') {
      const idx = safeIndex(c.index);
      if (!hold && !isNativeReasoningSeen()) {
        hold = { start: null, index: idx, text: '', rawChunks: [], kind: null, emitted: '' };
      }
      if (hold) {
        if (hold.index !== idx) {
          flushHold(out);
          hold = isNativeReasoningSeen() ? null : { start: null, index: idx, text: '', rawChunks: [], kind: null, emitted: '' };
        }
        if (hold) {
          if (hold.kind === null) {
            hold.text += c.text;
            hold.rawChunks.push(c);
            resolveHold(out, false);
          } else if (hold.kind === 'reasoning') {
            hold.emitted += c.text;
            if (c.text) out.push({ type: 'reasoning-delta', index: hold.index, text: c.text });
          } else {
            out.push(c);
          }
          if (out.length > 0) yield* out;
          continue;
        }
      }
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'reasoning-delta') {
      flushHold(out);
      if (trackInternalReasoning) seenNativeReasoning = true;
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'tool-call-delta') {
      flushHold(out);
      out.push(c);
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'block-end') {
      if (hold && hold.index === safeIndex(c.index)) {
        const held = hold;
        resolveHold(out, true);
        if (held.kind === 'reasoning') {
          out.push({ type: 'block-end', index: held.index, block: { type: 'reasoning', text: held.emitted } });
        } else {
          out.push(c);
        }
        hold = null;
      } else {
        out.push(c);
      }
      if (out.length > 0) yield* out;
      continue;
    }

    if (c?.type === 'finish') {
      flushHold(out);
      if (rewritten && c.replayState !== undefined) {
        const rest = { ...c };
        delete rest.replayState;
        out.push(rest);
      } else {
        out.push(c);
      }
      if (out.length > 0) yield* out;
      continue;
    }

    flushHold(out);
    out.push(c);
    if (out.length > 0) yield* out;
  }

  const tail = [];
  flushHold(tail);
  if (tail.length > 0) yield* tail;
}