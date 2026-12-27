const MAX_PATTERN_LENGTH = 128;
const patternCache = new Map();

function identity(o) {
  const provider = String(o?.providerId ?? o?.provider?.id ?? o?.provider ?? '').trim();
  const model = String(o?.modelId ?? o?.model?.id ?? o?.model?.name ?? o?.model ?? '').trim();
  return { provider, model };
}

function patternMatches(pattern, model) {
  if (pattern.length > MAX_PATTERN_LENGTH) return model.toLowerCase().includes(pattern.toLowerCase());
  let entry = patternCache.get(pattern);
  if (!entry) {
    try {
      entry = { regex: new RegExp(pattern, 'i') };
    } catch {
      entry = { regex: null };
    }
    if (patternCache.size > 100) patternCache.clear();
    patternCache.set(pattern, entry);
  }
  return entry.regex ? entry.regex.test(model) : model.toLowerCase().includes(pattern.toLowerCase());
}

export function normalizeRules(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((rule) => rule && typeof rule === 'object' && !Array.isArray(rule));
}

export function findMatchingRule(o, rules) {
  const { provider, model } = identity(o);
  if (!provider && !model) return null;
  for (const rule of normalizeRules(rules)) {
    const ruleProvider = rule.provider !== undefined && rule.provider !== null ? String(rule.provider).trim() : '';
    if (ruleProvider && ruleProvider !== provider) continue;
    const pattern = rule.modelPattern !== undefined && rule.modelPattern !== null ? String(rule.modelPattern).trim() : '';
    if (pattern && (!model || !patternMatches(pattern, model))) continue;
    return rule;
  }
  return null;
}

export function resolveEffectiveConfig(o, baseConfig) {
  if (!baseConfig || typeof baseConfig !== 'object' || baseConfig.mode === 'disabled') return baseConfig;
  const rule = findMatchingRule(o, baseConfig.rules);
  if (!rule) return baseConfig;
  const merged = { ...baseConfig };
  for (const key of ['mode', 'cleanThinkArtifacts', 'salvageReasoning', 'customTokens', 'tokenPresets']) {
    if (rule[key] === undefined) continue;
    if ((key === 'customTokens' || key === 'tokenPresets') && typeof rule[key] === 'string') {
      merged[key] = [...new Set(rule[key].split(',').map((item) => item.trim()).filter(Boolean))];
    } else {
      merged[key] = rule[key];
    }
  }
  return merged;
}
