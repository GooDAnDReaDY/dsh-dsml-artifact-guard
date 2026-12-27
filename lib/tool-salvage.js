import { fenceStateAt, isInsideInlineCode } from './text-fence.js';

const MARK = '[ \\t]*[\\uFF5C|][ \\t]*DSML[ \\t]*[\\uFF5C|][ \\t]*';
const WRAPPER_RE = new RegExp('<' + MARK + 'function_calls\\b[^>]*>([\\s\\S]*?)</' + MARK + 'function_calls[ \\t]*>', 'gi');
const INVOKE_RE = new RegExp('<' + MARK + 'invoke\\b([^>]*)>([\\s\\S]*?)</(?:' + MARK + 'invoke|invoke)[ \\t]*>', 'gi');
const PARAM_RE = new RegExp('<' + MARK + 'parameter\\b([^>]*)>([\\s\\S]*?)</(?:' + MARK + 'parameter|parameter)[ \\t]*>', 'gi');
const JSON_TOOL_RE = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
const MAX_CALL_BYTES = 64 * 1024;

function parseAttrs(source) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] !== undefined ? match[2] : match[3];
  }
  return attrs;
}

function normalizeArguments(args) {
  if (args === undefined) return {};
  try {
    const encoded = JSON.stringify(args);
    if (typeof encoded !== 'string') return null;
    return JSON.parse(encoded);
  } catch {
    return null;
  }
}

function parseInvokeBody(openAttrs, body) {
  const attrs = parseAttrs(openAttrs);
  const name = String(attrs.name || '').trim();
  if (!name) return null;
  const args = {};
  PARAM_RE.lastIndex = 0;
  let match;
  while ((match = PARAM_RE.exec(body)) !== null) {
    const pa = parseAttrs(match[1]);
    const paramName = String(pa.name || '').trim();
    if (!paramName) return null;
    const isString = !('string' in pa) || String(pa.string).toLowerCase() !== 'false';
    let value = match[2];
    if (!isString) {
      try {
        value = JSON.parse(value.trim());
      } catch {
        return null;
      }
    }
    args[paramName] = value;
  }
  PARAM_RE.lastIndex = 0;
  const leftover = body.replace(PARAM_RE, '').trim();
  if (leftover) return null;
  const normalized = normalizeArguments(args);
  if (normalized === null) return null;
  const id = String(attrs.id || '').trim();
  return { name, arguments: normalized, ...(id ? { id } : {}) };
}

function parseInvokes(body) {
  INVOKE_RE.lastIndex = 0;
  const calls = [];
  let match;
  while ((match = INVOKE_RE.exec(body)) !== null) {
    const call = parseInvokeBody(match[1], match[2]);
    if (!call) return null;
    calls.push(call);
  }
  INVOKE_RE.lastIndex = 0;
  if (calls.length === 0) return null;
  const leftover = body.replace(INVOKE_RE, '').trim();
  if (leftover) return null;
  return calls;
}

function parseJsonCall(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  if (!name) return null;
  const normalized = normalizeArguments(parsed.arguments);
  if (normalized === null) return null;
  const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
  return { name, arguments: normalized, ...(id ? { id } : {}) };
}

function allowedAt(text, offset) {
  if (fenceStateAt(text, offset, { char: '', length: 0 }).length > 0) return false;
  return !isInsideInlineCode(text, offset);
}

function findCandidates(text) {
  const spans = [];
  const add = (start, end, calls) => {
    if (end - start > MAX_CALL_BYTES || calls.length === 0) return;
    if (!allowedAt(text, start)) return;
    spans.push({ start, end, calls });
  };
  WRAPPER_RE.lastIndex = 0;
  let match;
  while ((match = WRAPPER_RE.exec(text)) !== null) {
    const calls = parseInvokes(match[1]);
    if (calls) add(match.index, match.index + match[0].length, calls);
  }
  WRAPPER_RE.lastIndex = 0;
  JSON_TOOL_RE.lastIndex = 0;
  while ((match = JSON_TOOL_RE.exec(text)) !== null) {
    const call = parseJsonCall(match[1]);
    if (call) add(match.index, match.index + match[0].length, [call]);
  }
  JSON_TOOL_RE.lastIndex = 0;
  INVOKE_RE.lastIndex = 0;
  while ((match = INVOKE_RE.exec(text)) !== null) {
    const call = parseInvokeBody(match[1], match[2]);
    if (call) add(match.index, match.index + match[0].length, [call]);
  }
  INVOKE_RE.lastIndex = 0;
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const filtered = [];
  let lastEnd = -1;
  for (const span of spans) {
    if (span.start < lastEnd) continue;
    filtered.push(span);
    lastEnd = span.end;
  }
  return filtered;
}

function makeToolCallChunks(call, index, seq) {
  const id = call.id || `call_${seq}`;
  const argsEncoded = JSON.stringify(call.arguments);
  return [
    { type: 'block-start', index, blockType: 'tool-call' },
    { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: argsEncoded },
    { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: call.arguments } },
  ];
}

export async function* salvageToolCalls(s, {
  mode = 'sanitize',
  onArtifact,
  provider = '',
  model = '',
} = {}) {
  if (mode === 'disabled') {
    for await (const c of s) yield c;
    return;
  }
  const rewrite = mode === 'sanitize';
  const used = new Set();
  let nextFree = 0;
  const indexMap = new Map();
  let callSeq = 0;
  let rewritten = false;
  let pending = null;

  const alloc = () => {
    while (used.has(nextFree)) nextFree += 1;
    const idx = nextFree;
    used.add(idx);
    nextFree += 1;
    return idx;
  };
  const bind = (raw) => {
    if (indexMap.has(raw)) return indexMap.get(raw);
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && !used.has(raw)) {
      used.add(raw);
      indexMap.set(raw, raw);
      return raw;
    }
    const fresh = alloc();
    indexMap.set(raw, fresh);
    return fresh;
  };
  const report = (callsCount, sample, artifactMode = mode) => {
    onArtifact?.({
      mode: artifactMode,
      detected: callsCount,
      removed: 0,
      sample: String(sample || '').slice(0, 160),
      provider,
      model,
      type: 'tool-salvage',
    });
  };

  const emitRawBlock = function* (blockPending, blockEnd) {
    const rawIndex = blockPending.start ? blockPending.start.index : (blockPending.deltas[0]?.index ?? blockEnd?.index ?? 0);
    const idx = bind(rawIndex);
    if (blockPending.start) yield { ...blockPending.start, index: idx };
    for (const delta of blockPending.deltas) yield { ...delta, index: idx };
    if (blockEnd) yield { ...blockEnd, index: idx };
    indexMap.delete(rawIndex);
  };

  const emitRewrittenBlock = function* (blockPending, blockEnd, spans) {
    const rawIndex = blockPending.start ? blockPending.start.index : (blockPending.deltas[0]?.index ?? blockEnd.index ?? 0);
    const firstIndex = bind(rawIndex);
    let firstUsed = false;
    const nextBlockIndex = () => {
      if (!firstUsed) {
        firstUsed = true;
        return firstIndex;
      }
      return alloc();
    };
    const rawText = blockPending.text;
    let cursor = 0;
    const emitTextBlock = function* (text) {
      if (!text) return;
      const idx = nextBlockIndex();
      yield { type: 'block-start', index: idx, blockType: 'text' };
      yield { type: 'text-delta', index: idx, text };
      yield { type: 'block-end', index: idx, block: { type: 'text', text } };
    };
    let totalCalls = 0;
    for (const span of spans) {
      if (span.start > cursor) yield* emitTextBlock(rawText.slice(cursor, span.start));
      for (const call of span.calls) {
        const idx = nextBlockIndex();
        for (const chunk of makeToolCallChunks(call, idx, callSeq++)) yield chunk;
        totalCalls += 1;
      }
      cursor = span.end;
    }
    if (cursor < rawText.length) yield* emitTextBlock(rawText.slice(cursor));
    report(totalCalls, rawText, 'sanitize');
    if (totalCalls > 0) rewritten = true;
    indexMap.delete(rawIndex);
  };

  for await (const c of s) {
    if (c?.type === 'block-start') {
      if (pending) {
        yield* emitRawBlock(pending, null);
        pending = null;
      }
      if (!c.blockType || c.blockType === 'text') {
        pending = { start: c, deltas: [], text: '', index: c.index };
        continue;
      }
      const idx = bind(c.index);
      yield { ...c, index: idx };
      continue;
    }
    if (c?.type === 'text-delta' && typeof c.text === 'string') {
      if (!pending) pending = { start: null, deltas: [], text: '', index: c.index };
      pending.deltas.push(c);
      pending.text += c.text;
      continue;
    }
    if (c?.type === 'block-end' && pending) {
      if (rewrite) {
        const spans = findCandidates(pending.text);
        if (spans.length > 0) {
          yield* emitRewrittenBlock(pending, c, spans);
        } else {
          yield* emitRawBlock(pending, c);
        }
      } else {
        const spans = findCandidates(pending.text);
        if (spans.length > 0) report(spans.reduce((n, span) => n + span.calls.length, 0), pending.text, 'audit');
        yield* emitRawBlock(pending, c);
      }
      pending = null;
      continue;
    }
    if (pending) {
      yield* emitRawBlock(pending, null);
      pending = null;
    }
    if (c?.type === 'finish') {
      if (rewritten && c.replayState !== undefined) {
        const rest = { ...c };
        delete rest.replayState;
        yield rest;
      } else {
        yield c;
      }
      indexMap.clear();
      continue;
    }
    if (typeof c?.index === 'number') {
      const idx = bind(c.index);
      yield { ...c, index: idx };
      if (c.type === 'block-end') indexMap.delete(c.index);
      continue;
    }
    yield c;
  }
  if (pending) {
    yield* emitRawBlock(pending, null);
  }
}
