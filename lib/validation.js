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

export function getConfigWarnings(config = {}) {
  const source = config && typeof config === 'object' ? config : {};
  const warnings = [];
  const pattern = source.modelPattern !== undefined && source.modelPattern !== null
    ? String(source.modelPattern).trim()
    : 'deepseek';
  try {
    new RegExp(pattern || 'deepseek', 'i');
  } catch (error) {
    warnings.push({ code: 'invalid-regex', message: String(error?.message || error) });
  }
  if (pattern.length > MAX_PATTERN_LENGTH) warnings.push({ code: 'long-pattern' });
  const info = analyzeConfig(source);
  if (info.droppedCustomTokens > 0) warnings.push({ code: 'dropped-tokens', count: info.droppedCustomTokens });
  const providers = Array.isArray(source.providers)
    ? source.providers.map((p) => String(p).trim()).filter(Boolean)
    : (typeof source.providers === 'string' && source.providers.trim() ? source.providers.split(',').map((p) => p.trim()).filter(Boolean) : []);
  if ((source.providerId || source.modelId) && providers.length > 0) warnings.push({ code: 'legacy-override' });
  return warnings;
}
