const MAX_TOKENS = 32;
const MIN_LENGTH = 2;
const MAX_LENGTH = 64;

export const TOKEN_PRESETS = Object.freeze({
  'qwen-chatml': Object.freeze(['<|im_start|>', '<|im_end|>', '<|endoftext|>']),
  llama3: Object.freeze(['<|begin_of_text|>', '<|end_of_text|>', '<|eot_id|>', '<|start_header_id|>', '<|end_header_id|>']),
  mistral: Object.freeze(['[TOOL_CALLS]', '[INST]', '[/INST]', '</s>']),
  gemma: Object.freeze(['<start_of_turn>', '<end_of_turn>']),
  glm: Object.freeze(['<|user|>', '<|assistant|>', '<|observation|>', '<|system|>']),
  harmony: Object.freeze(['<|channel|>', '<|message|>', '<|return|>', '<|call|>', '<|constrain|>']),
});

export function normalizePresetIds(value) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' && value.trim() ? value.split(',') : []);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const id = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function isValidCustomToken(token) {
  return typeof token === 'string'
    && token.length >= MIN_LENGTH
    && token.length <= MAX_LENGTH
    && !token.includes('`');
}

export function resolveCustomTokens(customTokens, tokenPresets = []) {
  const seen = new Set();
  const out = [];
  const add = (raw) => {
    const token = typeof raw === 'string' ? raw.trim() : '';
    if (!isValidCustomToken(token) || seen.has(token)) return false;
    seen.add(token);
    out.push(token);
    return out.length >= MAX_TOKENS;
  };
  for (const raw of (Array.isArray(customTokens) ? customTokens : [])) {
    if (add(raw)) return out;
  }
  for (const id of normalizePresetIds(tokenPresets)) {
    const preset = TOKEN_PRESETS[id];
    if (!preset) continue;
    for (const token of preset) {
      if (add(token)) return out;
    }
  }
  return out;
}
