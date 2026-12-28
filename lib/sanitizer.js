import { fenceStateOf } from './text-fence.js';
import { resolveCustomTokens } from './presets.js';
import { withIdleTicks } from './idle.js';
import {
  KEEP,
  MAX_ABORT_HOLD,
  adjustCustomTokenCut,
  createSanitizeState,
  findUnclosedDsmlOpenStart,
  normalizeCustomTokens,
  processStreamSegment,
  safeCutIndex,
  sanitizeStandaloneText,
} from './sanitizer-core.js';

export { normalizeCustomTokens, sanitizeStandaloneText };

export async function* sanitizeDsmlArtifacts(s, {
  mode = 'sanitize',
  cleanThinkArtifacts = false,
  customTokens = [],
  sanitizeReasoningStream = false,
  cleanSpecialMarkers = false,
  cleanXmlToolClosers = false,
  tidySeamWhitespace = true,
  stripAbortedDsml = false,
  suppressEmptyCleanedBlocks = false,
  tokenPresets = [],
  maxHoldMs = 0,
  onArtifact,
  onSessionGuarded,
  provider = '',
  model = '',
} = {}) {
  let p = '';
  let i;
  let rawBlockText = '';
  let emittedBlockText = '';
  let pendingTextStart = null;
  let pendingEmptyBlock = null;
  let hasMeaningfulBlock = false;
  let reasoningP = '';
  let reasoningIndex;
  let rawReasoningBlockText = '';
  let emittedReasoningBlockText = '';
  let sessionNotified = false;
  let streamCompleted = false;
  let sawFinish = false;
  const state = createSanitizeState();
  const reasoningState = createSanitizeState();
  const tokens = resolveCustomTokens(customTokens, tokenPresets);
  const textOpts = {
    mode,
    cleanThinkArtifacts,
    cleanSpecialMarkers,
    cleanXmlToolClosers,
    tidySeamWhitespace,
    stripAbortedDsml,
    onArtifact,
    provider,
    model,
  };
  const reasoningArtifact = (event) => {
    onArtifact?.({ ...event, channel: 'reasoning' });
  };
  const reasoningOpts = {
    ...textOpts,
    onArtifact: reasoningArtifact,
    channel: 'reasoning',
    autoCloseThink: false,
    stripAbortedDsml: false,
  };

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
  const emitReasoningChunk = (rawSlice, cleanText) => {
    rawReasoningBlockText += rawSlice;
    if (cleanText) emittedReasoningBlockText += cleanText;
  };

  const flush = async function* (isBlockOrStreamEnd, isStreamEnd = false, abnormalEnding = false) {
    if (!p) return;
    const rawP = p;
    const text = processStreamSegment(rawP, state, tokens, textOpts, {
      applyThink: true,
      applyTail: isBlockOrStreamEnd,
      isStreamEnd,
      abnormalEnding,
    });
    emitChunkText(rawP, text);
    if (text) {
      if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
      yield { type: 'text-delta', index: i, text };
    }
    p = '';
    i = undefined;
  };

  const flushReasoning = async function* (isBlockOrStreamEnd, isStreamEnd = false, abnormalEnding = false) {
    if (!reasoningP) return;
    const rawP = reasoningP;
    const text = processStreamSegment(rawP, reasoningState, tokens, reasoningOpts, {
      applyThink: false,
      applyTail: isBlockOrStreamEnd,
      isStreamEnd,
      abnormalEnding,
    });
    emitReasoningChunk(rawP, text);
    if (text) yield { type: 'reasoning-delta', index: reasoningIndex, text };
    reasoningP = '';
    reasoningIndex = undefined;
  };

  try {
    for await (const c of withIdleTicks(s, maxHoldMs)) {
      if (c?.type === '__idle__') {
        if (p) {
          const cut = adjustCustomTokenCut(p, safeCutIndex(p, p.length), tokens);
          if (cut > 0) {
            const rawPrefix = p.slice(0, cut);
            const emitText = processStreamSegment(rawPrefix, state, tokens, textOpts, { applyThink: true });
            emitChunkText(rawPrefix, emitText);
            if (emitText) {
              if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
              yield { type: 'text-delta', index: i, text: emitText };
            }
            p = p.slice(cut);
          }
        }
        if (sanitizeReasoningStream && reasoningP) {
          const cut = adjustCustomTokenCut(reasoningP, safeCutIndex(reasoningP, reasoningP.length), tokens);
          if (cut > 0) {
            const rawPrefix = reasoningP.slice(0, cut);
            const emitText = processStreamSegment(rawPrefix, reasoningState, tokens, reasoningOpts, { applyThink: false });
            emitReasoningChunk(rawPrefix, emitText);
            if (emitText) yield { type: 'reasoning-delta', index: reasoningIndex, text: emitText };
            reasoningP = reasoningP.slice(cut);
          }
        }
        continue;
      }
      if (pendingEmptyBlock) {
        const meaningfulChunk = (c?.type === 'reasoning-delta' && typeof c.text === 'string' && c.text.trim().length > 0)
          || c?.type === 'tool-call-delta'
          || (c?.type === 'block-start' && (c.blockType === 'reasoning' || c.blockType === 'tool-call'));
        if (meaningfulChunk) {
          pendingEmptyBlock = null;
          hasMeaningfulBlock = true;
        } else {
          if (pendingEmptyBlock.start) yield pendingEmptyBlock.start;
          yield pendingEmptyBlock.end;
          pendingEmptyBlock = null;
        }
      }
      if (c?.type === 'text-delta' && typeof c.text === 'string') {
        if (sanitizeReasoningStream && reasoningP) yield* flushReasoning(true, false);
        if (p && i !== c.index) yield* flush(true, false);
        i = c.index;
        p += c.text;
        if (p.length > KEEP) {
          const target = p.length - KEEP;
          let n = adjustCustomTokenCut(p, safeCutIndex(p, target), tokens);
          if (stripAbortedDsml) {
            const openStart = findUnclosedDsmlOpenStart(p, fenceStateOf(state));
            if (openStart >= 0 && openStart < n && p.length - openStart <= MAX_ABORT_HOLD) n = openStart;
          }
          if (n > 0) {
            const rawPrefix = p.slice(0, n);
            const emitText = processStreamSegment(rawPrefix, state, tokens, textOpts, { applyThink: true });
            emitChunkText(rawPrefix, emitText);
            if (emitText) {
              if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
              yield { type: 'text-delta', index: i, text: emitText };
            }
            p = p.slice(n);
          }
        }
        continue;
      }

      if (c?.type === 'reasoning-delta' && typeof c.text === 'string') {
        if (c.text.trim().length > 0) hasMeaningfulBlock = true;
        if (!sanitizeReasoningStream) {
          yield* flush(false, false);
          yield c;
          continue;
        }
        if (p) yield* flush(true, false);
        if (reasoningP && reasoningIndex !== c.index) yield* flushReasoning(true, false);
        reasoningIndex = c.index;
        reasoningP += c.text;
        if (reasoningP.length > KEEP) {
          const target = reasoningP.length - KEEP;
          const n = adjustCustomTokenCut(reasoningP, safeCutIndex(reasoningP, target), tokens);
          if (n > 0) {
            const rawPrefix = reasoningP.slice(0, n);
            const emitText = processStreamSegment(rawPrefix, reasoningState, tokens, reasoningOpts, { applyThink: false });
            emitReasoningChunk(rawPrefix, emitText);
            if (emitText) yield { type: 'reasoning-delta', index: reasoningIndex, text: emitText };
            reasoningP = reasoningP.slice(n);
          }
        }
        continue;
      }

      if (c?.type === 'block-start') {
        if (sanitizeReasoningStream) yield* flushReasoning(false, false);
        yield* flush(false, false);
        if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
        rawBlockText = '';
        emittedBlockText = '';
        rawReasoningBlockText = '';
        emittedReasoningBlockText = '';
        if (c.blockType === 'tool-call') hasMeaningfulBlock = true;
        if (suppressEmptyCleanedBlocks && (!c.blockType || c.blockType === 'text')) {
          pendingTextStart = c;
          continue;
        }
        yield c;
        continue;
      }

      if (c?.type === 'block-end') {
        const blockType = c.block?.type;
        if (sanitizeReasoningStream && blockType === 'reasoning') {
          const rawRP = reasoningP;
          let flushedReasoning = '';
          if (reasoningP) {
            for await (const chunk of flushReasoning(true, false)) {
              yield chunk;
              if (chunk?.type === 'reasoning-delta' && typeof chunk.text === 'string') flushedReasoning += chunk.text;
            }
          }
          let block = c.block;
          if (block && typeof block.text === 'string') {
            if (rawReasoningBlockText && block.text === rawReasoningBlockText) {
              block = { ...block, text: emittedReasoningBlockText };
            } else if (rawRP && block.text.endsWith(rawRP)) {
              const prefix = block.text.slice(0, block.text.length - rawRP.length);
              block = { ...block, text: prefix + flushedReasoning };
            } else {
              block = {
                ...block,
                text: sanitizeStandaloneText(block.text, {
                  ...reasoningOpts,
                  customTokens,
                  tokenPresets,
                  skipThinkProcess: true,
                  autoCloseThink: false,
                  onArtifact: rawReasoningBlockText ? undefined : reasoningArtifact,
                }),
              };
            }
          }
          if (String(c.block?.text || rawReasoningBlockText).trim().length > 0) hasMeaningfulBlock = true;
          rawReasoningBlockText = '';
          emittedReasoningBlockText = '';
          yield { ...c, ...(block ? { block } : {}) };
          continue;
        }

        const rawP = p;
        let flushedText = '';
        if (p) {
          for await (const chunk of flush(true, false)) {
            yield chunk;
            if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') flushedText += chunk.text;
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
            block = {
              ...block,
              text: sanitizeStandaloneText(block.text, {
                ...textOpts,
                customTokens,
                tokenPresets,
                onArtifact: rawBlockText ? undefined : onArtifact,
              }),
            };
          }
        }
        if (c.block?.type === 'tool-call' || block?.type === 'tool-call') hasMeaningfulBlock = true;
        if (isTextBlock) {
          const cleanedEmpty = rawBlockText.trim().length > 0 && emittedBlockText.trim().length === 0;
          if (cleanedEmpty) {
            onArtifact?.({
              mode,
              detected: 1,
              removed: 0,
              sample: rawBlockText.slice(0, 160),
              provider,
              model,
              type: 'empty-after-sanitize',
            });
          }
          if (suppressEmptyCleanedBlocks && cleanedEmpty && hasMeaningfulBlock) {
            pendingTextStart = null;
            rawBlockText = '';
            emittedBlockText = '';
            continue;
          }
          if (suppressEmptyCleanedBlocks && cleanedEmpty && !hasMeaningfulBlock) {
            pendingEmptyBlock = { start: pendingTextStart, end: { ...c, ...(block ? { block } : {}) } };
            pendingTextStart = null;
            rawBlockText = '';
            emittedBlockText = '';
            continue;
          }
        }
        if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
        rawBlockText = '';
        emittedBlockText = '';
        yield { ...c, ...(block ? { block } : {}) };
        continue;
      }

      if (c?.type === 'finish') {
        const kind = c?.reason?.kind ?? (typeof c?.reason === 'string' ? c.reason : null);
        const abnormalEnding = !(kind === 'stop' || kind === 'tool-calls');
        sawFinish = true;
        if (sanitizeReasoningStream) yield* flushReasoning(true, true, abnormalEnding);
        yield* flush(true, true, abnormalEnding);
        notifySessionOnce();
        yield c;
        continue;
      }

      if (sanitizeReasoningStream) yield* flushReasoning(false, false);
      yield* flush(false, false);
      if (c?.type === 'tool-call-delta') hasMeaningfulBlock = true;
      if (pendingTextStart) { yield pendingTextStart; pendingTextStart = null; }
      yield c;
    }
    if (pendingEmptyBlock) {
      if (pendingEmptyBlock.start) yield pendingEmptyBlock.start;
      yield pendingEmptyBlock.end;
      pendingEmptyBlock = null;
    }
    if (sanitizeReasoningStream) yield* flushReasoning(true, true, !sawFinish);
    yield* flush(true, true, !sawFinish);
    streamCompleted = true;
  } finally {
    if (streamCompleted) notifySessionOnce();
  }
}
