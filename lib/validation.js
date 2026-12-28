const MAX_PATTERN_LENGTH = 128;
const MAX_TOKENS = 32;

export function analyzeConfig(config = {}) {
  const source = config && typeof config === 'object' ? config : {};
  const rawPattern = source.modelPattern !== undefined && source.modelPattern !== null
    ? String(source.modelPattern).trim()
    : 'deepseek';
  const pattern = rawPattern || 'deepseek';
  let modelPatternValid = true;
  try {
    new RegExp(pattern, 'i');
  } catch {
    modelPatternValid = false;
  }
  const regexActive = modelPatternValid && pattern.length <= MAX_PATTERN_LENGTH;

  const rawTokens = Array.isArray(source.customTokens)
    ? source.customTokens
    : (typeof source.customTokens === 'string' && source.customTokens.trim() ? source.customTokens.split(',') : []);
  const seen = new Set();
  let active = 0;
  let dropped = 0;
  for (const raw of rawTokens) {
    const token = typeof raw === 'string' ? raw.trim() : '';
    if (!token) continue;
    if (token.length < 2 || token.length > 64 || token.includes('`') || seen.has(token) || active >= MAX_TOKENS) {
      dropped += 1;
      continue;
    }
    seen.add(token);
    active += 1;
  }
  return {
    modelPatternValid,
    regexActive,
    droppedCustomTokens: dropped,
    activeCustomTokensCount: active,
  };
}
