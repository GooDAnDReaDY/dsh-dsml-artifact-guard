// Shared code-fence and inline-code state helpers for sanitize and reasoning stages.

export function isInsideInlineCode(text, offset) {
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

export function fenceStateAt(text, offset, initial = { char: '', length: 0 }) {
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

export function findOpenInlineCodeStartBefore(text, offset) {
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
