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
    { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: argsEncoded } },
  ];
}

const JSON_OPEN_TAG = '<tool_call>';
const JSON_CLOSE_TAG = '</tool_call>';
const WRAPPER_OPEN_RE = new RegExp('^<' + MARK + 'function_calls\\b[^>]*>$', 'i');
const INVOKE_OPEN_RE = new RegExp('^<' + MARK + 'invoke\\b([^>]*)>$', 'i');
const WRAPPER_CLOSE_RE = new RegExp('</' + MARK + 'function_calls[ \\t]*>', 'i');
const INVOKE_CLOSE_RE = new RegExp('</(?:' + MARK + 'invoke|invoke)[ \\t]*>', 'i');

function analyzeCandidate(buffer) {
  if (!buffer.startsWith('<')) return { status: 'not_candidate' };
  const lowerPrefix = buffer.slice(0, JSON_OPEN_TAG.length).toLowerCase();
  if (buffer.length <= JSON_OPEN_TAG.length && JSON_OPEN_TAG.startsWith(lowerPrefix)) {
    return { status: 'need_more' };
  }
  if (lowerPrefix === JSON_OPEN_TAG) {
    const rest = buffer.slice(JSON_OPEN_TAG.length);
    const closeIdx = rest.toLowerCase().indexOf(JSON_CLOSE_TAG);
    if (closeIdx === -1) {
      if (buffer.length > MAX_CALL_BYTES) return { status: 'not_candidate' };
      return { status: 'need_more' };
    }
    if (closeIdx > MAX_CALL_BYTES) return { status: 'not_candidate' };
    const call = parseJsonCall(rest.slice(0, closeIdx).trim());
    if (!call) return { status: 'not_candidate' };
    return {
      status: 'candidate',
      calls: [call],
      consumed: JSON_OPEN_TAG.length + closeIdx + JSON_CLOSE_TAG.length,
    };
  }
  let i = 1;
  while (i < buffer.length && (buffer[i] === ' ' || buffer[i] === '\t')) i += 1;
  if (i >= buffer.length) return { status: 'need_more' };
  if (buffer[i] !== '|' && buffer[i] !== '｜') return { status: 'not_candidate' };
  const openEnd = buffer.indexOf('>');
  if (openEnd === -1) {
    if (buffer.length > 512) return { status: 'not_candidate' };
    return { status: 'need_more' };
  }
  const openTag = buffer.slice(0, openEnd + 1);
  if (WRAPPER_OPEN_RE.test(openTag)) {
    const rest = buffer.slice(openEnd + 1);
    const closeMatch = WRAPPER_CLOSE_RE.exec(rest);
    if (!closeMatch) {
      if (buffer.length > MAX_CALL_BYTES) return { status: 'not_candidate' };
      return { status: 'need_more' };
    }
    if (openEnd + 1 + closeMatch.index > MAX_CALL_BYTES) return { status: 'not_candidate' };
    const calls = parseInvokes(rest.slice(0, closeMatch.index));
    if (!calls) return { status: 'not_candidate' };
    return {
      status: 'candidate',
      calls,
      consumed: openEnd + 1 + closeMatch.index + closeMatch[0].length,
    };
  }
  const invokeMatch = openTag.match(INVOKE_OPEN_RE);
  if (invokeMatch) {
    const rest = buffer.slice(openEnd + 1);
    const closeMatch = INVOKE_CLOSE_RE.exec(rest);
    if (!closeMatch) {
      if (buffer.length > MAX_CALL_BYTES) return { status: 'not_candidate' };
      return { status: 'need_more' };
    }
    if (openEnd + 1 + closeMatch.index > MAX_CALL_BYTES) return { status: 'not_candidate' };
    const call = parseInvokeBody(invokeMatch[1], rest.slice(0, closeMatch.index));
    if (!call) return { status: 'not_candidate' };
    return {
      status: 'candidate',
      calls: [call],
      consumed: openEnd + 1 + closeMatch.index + closeMatch[0].length,
    };
  }
  return { status: 'not_candidate' };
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
  const used = new Set();
  let nextFree = 0;
  const indexMap = new Map();
  let callSeq = 0;
  let rewritten = false;
  let st = null;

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

  if (mode !== 'sanitize') {
    let acc = '';
    let inText = false;
    for await (const c of s) {
      if (c?.type === 'block-start') {
        acc = '';
        inText = !c.blockType || c.blockType === 'text';
      } else if (c?.type === 'text-delta' && inText && typeof c.text === 'string') {
        acc += c.text;
      } else if (c?.type === 'block-end' && inText) {
        const spans = findCandidates(acc);
        if (spans.length > 0) report(spans.reduce((n, span) => n + span.calls.length, 0), acc, 'audit');
        acc = '';
        inText = false;
      } else if (inText && c?.type !== 'text-delta') {
        acc = '';
        inText = false;
      }
      yield c;
    }
    return;
  }

  const tracker = {
    fenceChar: '',
    fenceLength: 0,
    inlineLength: 0,
    runChar: '',
    runLen: 0,
  };
  const resetTracker = () => {
    tracker.fenceChar = '';
    tracker.fenceLength = 0;
    tracker.inlineLength = 0;
    tracker.runChar = '';
    tracker.runLen = 0;
  };
  const finalizeTrackerRun = () => {
    const { runChar: ch, runLen: len } = tracker;
    tracker.runChar = '';
    tracker.runLen = 0;
    if (!len) return;
    if (ch === '`') {
      if (len >= 3) {
        if (tracker.fenceLength === 0) {
          tracker.fenceChar = '`';
          tracker.fenceLength = len;
        } else if (tracker.fenceChar === '`' && len >= tracker.fenceLength) {
          tracker.fenceChar = '';
          tracker.fenceLength = 0;
        }
      }
      if (tracker.inlineLength === 0) tracker.inlineLength = len;
      else if (tracker.inlineLength === len) tracker.inlineLength = 0;
    } else if (ch === '~' && len >= 3) {
      if (tracker.fenceLength === 0) {
        tracker.fenceChar = '~';
        tracker.fenceLength = len;
      } else if (tracker.fenceChar === '~' && len >= tracker.fenceLength) {
        tracker.fenceChar = '';
        tracker.fenceLength = 0;
      }
    }
  };
  const advanceTracker = (text) => {
    for (const ch of text) {
      if (ch === '`' || ch === '~') {
        if (tracker.runChar === ch) tracker.runLen += 1;
        else {
          finalizeTrackerRun();
          tracker.runChar = ch;
          tracker.runLen = 1;
        }
      } else {
        finalizeTrackerRun();
      }
    }
  };
  const markupAllowed = () => tracker.fenceLength === 0 && tracker.inlineLength === 0;

  const nextIndex = (state) => {
    if (!state.firstUsed) {
      state.firstUsed = true;
      return bind(state.rawIdx);
    }
    return alloc();
  };
  const ensureText = (state, events) => {
    if (state.openIndex !== null) return;
    const idx = nextIndex(state);
    state.openIndex = idx;
    state.openText = '';
    events.push({ type: 'block-start', index: idx, blockType: 'text' });
  };
  const emitText = (state, text, events) => {
    if (!text) return;
    advanceTracker(text);
    ensureText(state, events);
    state.openText += text;
    state.sawOutput = true;
    events.push({ type: 'text-delta', index: state.openIndex, text });
  };
  const closeText = (state, events) => {
    if (state.openIndex === null) return;
    events.push({
      type: 'block-end',
      index: state.openIndex,
      block: { type: 'text', text: state.openText },
    });
    state.openIndex = null;
    state.openText = '';
  };
  const emitCalls = (state, calls, events) => {
    closeText(state, events);
    for (const call of calls) {
      const idx = nextIndex(state);
      for (const chunk of makeToolCallChunks(call, idx, callSeq++)) events.push(chunk);
      state.calls += 1;
    }
    state.sawOutput = true;
    rewritten = true;
  };
  const feedText = (state, incoming, events) => {
    if (state.sample.length < 160) {
      state.sample += incoming.slice(0, 160 - state.sample.length);
    }
    let text = incoming;
    while (text.length > 0) {
      if (!state.buffer) {
        const lt = text.indexOf('<');
        if (lt === -1) {
          emitText(state, text, events);
          return;
        }
        if (lt > 0) emitText(state, text.slice(0, lt), events);
        text = text.slice(lt);
        finalizeTrackerRun();
        if (!markupAllowed()) {
          emitText(state, '<', events);
          text = text.slice(1);
          continue;
        }
        state.buffer = text;
        text = '';
      } else {
        state.buffer += text;
        text = '';
      }
      while (state.buffer.length > 0) {
        const res = analyzeCandidate(state.buffer);
        if (res.status === 'need_more') {
          if (state.buffer.length > MAX_CALL_BYTES) {
            const pendingText = state.buffer;
            state.buffer = '';
            emitText(state, pendingText, events);
          }
          return;
        }
        if (res.status === 'candidate') {
          emitCalls(state, res.calls, events);
          state.buffer = state.buffer.slice(res.consumed);
          if (state.buffer.length === 0) return;
          text = state.buffer;
          state.buffer = '';
          break;
        }
        emitText(state, '<', events);
        state.buffer = state.buffer.slice(1);
        text = state.buffer;
        state.buffer = '';
        break;
      }
    }
  };
  const finalizeBlock = (state, blockEnd, events) => {
    if (state.buffer) {
      const pendingText = state.buffer;
      state.buffer = '';
      emitText(state, pendingText, events);
    }
    closeText(state, events);
    if (!state.sawOutput) {
      const idx = nextIndex(state);
      if (state.startChunk) events.push({ ...state.startChunk, index: idx });
      if (blockEnd) events.push({ ...blockEnd, index: idx });
    } else if (state.calls > 0) {
      report(state.calls, state.sample, 'sanitize');
    }
    if (state.startChunk) indexMap.delete(state.rawIdx);
  };

  for await (const c of s) {
    const events = [];
    if (c?.type === 'block-start') {
      if (st) {
        finalizeBlock(st, null, events);
        st = null;
      }
      if (!c.blockType || c.blockType === 'text') {
        resetTracker();
        st = {
          rawIdx: c.index,
          startChunk: c,
          firstUsed: false,
          openIndex: null,
          openText: '',
          buffer: '',
          calls: 0,
          sample: '',
          sawOutput: false,
        };
        if (events.length > 0) yield* events;
        continue;
      }
      const idx = bind(c.index);
      events.push({ ...c, index: idx });
      if (events.length > 0) yield* events;
      continue;
    }
    if (c?.type === 'text-delta' && typeof c.text === 'string') {
      if (st) {
        feedText(st, c.text, events);
        if (events.length > 0) yield* events;
        continue;
      }
      const idx = bind(c.index);
      events.push({ ...c, index: idx });
      if (events.length > 0) yield* events;
      continue;
    }
    if (c?.type === 'block-end' && st) {
      finalizeBlock(st, c, events);
      st = null;
      if (events.length > 0) yield* events;
      continue;
    }
    if (st) {
      finalizeBlock(st, null, events);
      st = null;
    }
    if (c?.type === 'finish') {
      if (events.length > 0) yield* events;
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
      events.push({ ...c, index: idx });
      if (c.type === 'block-end') indexMap.delete(c.index);
    } else {
      events.push(c);
    }
    if (events.length > 0) yield* events;
  }
  if (st) {
    const events = [];
    finalizeBlock(st, null, events);
    st = null;
    if (events.length > 0) yield* events;
  }
}
