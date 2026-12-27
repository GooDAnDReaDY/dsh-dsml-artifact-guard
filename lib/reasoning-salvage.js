import { withIdleTicks } from './idle.js';

const REASONING_TAGS = 'think|thinking|reasoning|thought';
const REASONING_OPEN = new RegExp('<(' + REASONING_TAGS + ')(?:\\s[^>]*)?>', 'iy');
const REASONING_CLOSE = new RegExp('</(' + REASONING_TAGS + ')\\s*>', 'iy');
const REASONING_SPECIAL = [
  { family: 'triangle', open: '◁think▷', close: '◁/think▷', openRe: /◁think▷/iy, closeRe: /◁\/think▷/iy },
  { family: 'bracket', open: '[THINK]', close: '[/THINK]', openRe: /\[THINK\]/iy, closeRe: /\[\/THINK\]/iy },
];
const REASONING_HOLD = 24;
const MAX_REASONING_TAG_HOLD = 1024;
const FENCE_MIN = 3;

function matchReasoningOpenAt(text, at) {
  const ch = text[at];
  if (ch === '<') {
    REASONING_OPEN.lastIndex = at;
    const m = REASONING_OPEN.exec(text);
    if (m && m.index === at) {
      return { family: 'xml', tag: m[1].toLowerCase(), text: m[0] };
    }
    return null;
  }
  for (const delimiter of REASONING_SPECIAL) {
    if (ch === delimiter.open[0]) {
      delimiter.openRe.lastIndex = at;
      const m = delimiter.openRe.exec(text);
      if (m && m.index === at) return { family: delimiter.family, text: m[0] };
    }
  }
  return null;
}

function matchReasoningCloseAt(text, at, active) {
  if (!active) return null;
  if (active.family === 'xml') {
    if (text[at] !== '<') return null;
    REASONING_CLOSE.lastIndex = at;
    const m = REASONING_CLOSE.exec(text);
    if (m && m.index === at && m[1].toLowerCase() === active.tag) return m[0];
    return null;
  }
  const delimiter = REASONING_SPECIAL.find((entry) => entry.family === active.family);
  if (!delimiter || text[at] !== delimiter.close[0]) return null;
  delimiter.closeRe.lastIndex = at;
  const m = delimiter.closeRe.exec(text);
  return m && m.index === at ? m[0] : null;
}

function couldBeReasoningOpenPrefix(tail) {
  if (!tail) return false;
  const lower = tail.toLowerCase();
  if (lower[0] === '<') {
    if (lower.includes('>')) return false;
    const tagLike = ['<think', '<thinking', '<reasoning', '<thought'].some((prefix) => prefix.startsWith(lower) || lower.startsWith(prefix));
    return tail.length <= (tagLike ? MAX_REASONING_TAG_HOLD : REASONING_HOLD);
  }
  for (const delimiter of REASONING_SPECIAL) {
    const open = delimiter.open.toLowerCase();
    if (open.startsWith(lower)) return lower.length < open.length && tail.length <= REASONING_HOLD;
  }
  return false;
}

function couldBeReasoningClosePrefix(tail, active) {
  if (!tail || !active) return false;
  const lower = tail.toLowerCase();
  if (active.family === 'xml') {
    if (lower[0] !== '<' || lower.includes('>')) return false;
    return tail.length <= REASONING_HOLD;
  }
  const delimiter = REASONING_SPECIAL.find((entry) => entry.family === active.family);
  if (!delimiter) return false;
  const close = delimiter.close.toLowerCase();
  return close.startsWith(lower) && tail.length <= REASONING_HOLD;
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
  maxHoldMs = 0,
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
  let fenceDelimiterChar = '';
  let fenceDelimiterLength = 0;
  let inlineDelimiterLength = 0;
  let activeDelimiter = null;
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

  const openReasoning = (out, tag, delimiter = null) => {
    report(tag);
    activeDelimiter = delimiter;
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
    activeDelimiter = null;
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

      if (ch === '`' || ch === '~') {
        let j = i;
        while (j < buf.length && buf[j] === ch) j += 1;
        const runLength = j - i;
        if (runLength >= FENCE_MIN) {
          if (fenceDelimiterLength === 0) {
            fenceDelimiterChar = ch;
            fenceDelimiterLength = runLength;
          } else if (fenceDelimiterChar === ch && runLength >= fenceDelimiterLength) {
            fenceDelimiterChar = '';
            fenceDelimiterLength = 0;
          }
          inlineDelimiterLength = 0;
          i = j;
          continue;
        }
        if (!final && j === buf.length) {
          holdFrom = i;
          break;
        }
        if (ch === '`' && fenceDelimiterLength === 0) {
          let escaped = 0;
          for (let k = i - 1; k >= 0 && buf[k] === '\\'; k -= 1) escaped += 1;
          if (escaped % 2 === 0) {
            if (inlineDelimiterLength === 0) inlineDelimiterLength = runLength;
            else if (inlineDelimiterLength === runLength) inlineDelimiterLength = 0;
          }
        }
        i = j;
        continue;
      }
      if (fenceDelimiterLength === 0 && inlineDelimiterLength === 0 && channel) {
        const tail = buf.slice(i);
        if (channel === 'text') {
          const tag = matchReasoningOpenAt(buf, i);
          if (tag && !rewrite) {
            report(tag.text);
            i += 1;
            continue;
          }
          if (tag) {
            pushText(out, buf.slice(emitFrom, i));
            openReasoning(out, tag.text, tag);
            i += tag.text.length;
            emitFrom = i;
            continue;
          }
          if (!final && couldBeReasoningOpenPrefix(tail)) {
            holdFrom = i;
            break;
          }
        } else if (channel === 'reasoning' && activeDelimiter) {
          const closeTag = matchReasoningCloseAt(buf, i, activeDelimiter);
          if (closeTag) {
            pushText(out, buf.slice(emitFrom, i));
            openText(out);
            i += closeTag.length;
            emitFrom = i;
            continue;
          }
          if (!final && couldBeReasoningClosePrefix(tail, activeDelimiter)) {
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

  for await (const c of withIdleTicks(s, maxHoldMs)) {
    const out = [];

    if (c?.type === '__idle__') {
      if (buf) {
        let end = buf.length;
        const scanStart = Math.max(0, buf.length - 24);
        for (let start = scanStart; start < buf.length; start += 1) {
          const tail = buf.slice(start);
          const hold = (channel === 'text' && couldBeReasoningOpenPrefix(tail))
            || (channel === 'reasoning' && activeDelimiter && couldBeReasoningClosePrefix(tail, activeDelimiter));
          if (hold) { end = start; break; }
        }
        if (end > 0) {
          pushText(out, buf.slice(0, end));
          buf = buf.slice(end);
        }
      }
      if (out.length > 0) yield* out;
      continue;
    }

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
        activeDelimiter = null;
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
      activeDelimiter = null;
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
      activeDelimiter = null;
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
      activeDelimiter = null;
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

