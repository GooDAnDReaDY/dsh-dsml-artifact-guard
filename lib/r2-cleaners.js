import { fenceStateAt, isInsideInlineCode } from './text-fence.js';

export const SEAM_SENTINEL = '\uE000';

export function tidySeams(text, enabled = true) {
  if (typeof text !== 'string' || !text.includes(SEAM_SENTINEL)) return text;
  if (!enabled) return text.split(SEAM_SENTINEL).join('');
  const parts = text.split(SEAM_SENTINEL);
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 1) {
    let right = parts[i];
    const leftWhitespace = (out.match(/\s+$/) || [''])[0];
    const rightWhitespace = (right.match(/^\s+/) || [''])[0];
    if (leftWhitespace && rightWhitespace) {
      const newlines = (leftWhitespace.match(/\n/g) || []).length + (rightWhitespace.match(/\n/g) || []).length;
      const leftContent = out.slice(0, out.length - leftWhitespace.length);
      if (leftContent.trim() === '' && newlines > 0) {
        out = leftContent.replace(/\s+$/, '');
        right = right.slice(rightWhitespace.length);
      } else if (newlines >= 3) {
        out = leftContent + '\n\n' + right.slice(rightWhitespace.length);
      } else if (newlines === 0) {
        out = leftContent + ' ' + right.slice(rightWhitespace.length);
      } else {
        out += right;
      }
    } else if ((leftWhitespace + rightWhitespace).includes('\n') && out.trim() === '') {
      out = right.replace(/^\s+/, '');
    } else {
      out += right;
    }
  }
  return out;
}

const SPECIAL_MARK_SOURCE =
  '<[ \\t]*[\\uFF5C|][ \\t]*(?:begin[\\u2581 ]of[\\u2581 ]sentence|end[\\u2581 ]of[\\u2581 ]sentence|User|Assistant|thought|tool[\\u2581 ]calls?[\\u2581 ](?:begin|end))[ \\t]*[\\uFF5C|][ \\t]*>'
  + '|<\\/[ \\t]*[\\uFF5C|][ \\t]*thought[ \\t]*[\\uFF5C|][ \\t]*>'
  + '|\\u0000';
const SPECIAL_MARK_RE = new RegExp(SPECIAL_MARK_SOURCE, 'giu');

export function processSpecialMarkersSegment(segment, fenceBase, {
  mode = 'sanitize',
  onArtifact,
  provider = '',
  model = '',
  channel,
} = {}) {
  if (!segment) return segment;
  SPECIAL_MARK_RE.lastIndex = 0;
  let detected = 0;
  let sample = '';
  const out = segment.replace(SPECIAL_MARK_RE, (match, offset, fullString) => {
    if (fenceStateAt(fullString, offset, fenceBase).length > 0) return match;
    if (isInsideInlineCode(fullString, offset)) return match;
    detected += 1;
    if (!sample) sample = match;
    return mode === 'sanitize' ? SEAM_SENTINEL : match;
  });
  SPECIAL_MARK_RE.lastIndex = 0;
  if (detected > 0) {
    onArtifact?.({
      mode,
      detected,
      removed: mode === 'sanitize' ? detected : 0,
      sample: sample.slice(0, 160),
      provider,
      model,
      type: 'special-marker',
      ...(channel ? { channel } : {}),
    });
  }
  return out;
}

const XML_TOOL_TAG_RE = /<(\/?)\s*((?:minimax:)?(?:tool_calls|tool_call|function_calls|invoke|parameter))(?:\s[^>]*?)?(\/)?>/giu;

export function processXmlToolClosersSegment(segment, fenceBase, state, {
  mode = 'sanitize',
  onArtifact,
  provider = '',
  model = '',
  channel,
} = {}) {
  if (!segment) return segment;
  const openCounts = state.xmlToolOpen || (state.xmlToolOpen = Object.create(null));
  XML_TOOL_TAG_RE.lastIndex = 0;
  let removedCount = 0;
  let sample = '';
  const out = segment.replace(XML_TOOL_TAG_RE, (match, slash, rawName, selfClosing, offset, fullString) => {
    if (fenceStateAt(fullString, offset, fenceBase).length > 0) return match;
    if (isInsideInlineCode(fullString, offset)) return match;
    const name = String(rawName).toLowerCase();
    if (slash !== '/') {
      if (!selfClosing) openCounts[name] = (openCounts[name] || 0) + 1;
      return match;
    }
    if ((openCounts[name] || 0) > 0) {
      openCounts[name] -= 1;
      return match;
    }
    removedCount += 1;
    if (!sample) sample = match.trim();
    return mode === 'sanitize' ? SEAM_SENTINEL : match;
  });
  XML_TOOL_TAG_RE.lastIndex = 0;
  if (removedCount > 0) {
    onArtifact?.({
      mode,
      detected: removedCount,
      removed: mode === 'sanitize' ? removedCount : 0,
      sample: sample.slice(0, 160),
      provider,
      model,
      type: 'xml-tool-closer',
      ...(channel ? { channel } : {}),
    });
  }
  return out;
}
