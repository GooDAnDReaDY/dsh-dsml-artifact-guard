// Shared code-fence and inline-code state helpers for sanitize and reasoning stages.
// Parsed run tables are cached per text so repeated queries from regex callbacks
// are O(log R) instead of rescanning the whole segment each time.

const CACHE_LIMIT = 8;
const inlineCache = new Map();
const fenceRunsCache = new Map();
const fenceStateCache = new Map();

function cacheGet(cache, key) {
  if (!cache.has(key)) return null;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function cacheSet(cache, key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return value;
}

function countRunsBefore(runs, offset) {
  let low = 0;
  let high = runs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (runs[mid].index < offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

function inlineData(text) {
  const cached = cacheGet(inlineCache, text);
  if (cached) return cached;
  const runs = [];
  const re = new RegExp(String.fromCharCode(96) + '+', 'g');
  let match;
  while ((match = re.exec(text)) !== null) {
    runs.push({ index: match.index, length: match[0].length });
  }
  const intervals = [];
  const openAfter = [null];
  let opening = null;
  for (const run of runs) {
    if (opening === null) {
      opening = run;
      openAfter.push(opening);
    } else if (run.length === opening.length) {
      intervals.push({ start: opening.index, end: run.index });
      opening = null;
      openAfter.push(null);
    } else {
      openAfter.push(opening);
    }
  }
  return cacheSet(inlineCache, text, { runs, intervals, openAfter });
}

export function isInsideInlineCode(text, offset) {
  const { intervals } = inlineData(text);
  let low = 0;
  let high = intervals.length - 1;
  let candidate = null;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (intervals[mid].start < offset) {
      candidate = intervals[mid];
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return Boolean(candidate && offset < candidate.end);
}

export function cloneFenceState(fence) {
  return { char: fence?.char || '', length: fence?.length || 0 };
}

export function fenceStateOf(state) {
  if (!state) return { char: '', length: 0 };
  if (typeof state.fenceLength === 'number') {
    return { char: state.fenceChar || '', length: state.fenceLength };
  }
  return cloneFenceState(state);
}

export function setFenceState(state, fence) {
  state.fenceChar = fence?.char || '';
  state.fenceLength = fence?.length || 0;
}

function fenceRuns(text) {
  const cached = cacheGet(fenceRunsCache, text);
  if (cached) return cached;
  const runs = [];
  const re = /`{3,}|~{3,}/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    runs.push({ index: match.index, char: match[0][0], length: match[0].length });
  }
  return cacheSet(fenceRunsCache, text, runs);
}

export function fenceStateAt(text, offset, initial = { char: '', length: 0 }) {
  const start = cloneFenceState(initial);
  const runs = fenceRuns(text);
  if (runs.length === 0) return start;
  const initKey = `${start.char}:${start.length}`;
  let byInitial = cacheGet(fenceStateCache, text);
  let states = byInitial ? byInitial.get(initKey) : null;
  if (!states) {
    states = [start];
    let current = start;
    for (const run of runs) {
      if (current.length === 0) current = { char: run.char, length: run.length };
      else if (current.char === run.char && run.length >= current.length) current = { char: '', length: 0 };
      states.push(current);
    }
    if (!byInitial) {
      byInitial = new Map();
      cacheSet(fenceStateCache, text, byInitial);
    }
    byInitial.set(initKey, states);
  }
  const count = countRunsBefore(runs, offset);
  return cloneFenceState(states[count]);
}

export function findOpenInlineCodeStartBefore(text, offset) {
  const { runs, openAfter } = inlineData(text);
  const count = countRunsBefore(runs, offset);
  const opening = openAfter[count];
  return opening ? opening.index : -1;
}
