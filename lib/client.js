window.__ModuleLoader__.load({
  id: '@goodandready/dsh-dsml-artifact-guard',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const React = require('react');
    const NS = '@goodandready/dsh-dsml-artifact-guard';
    const PKG = '@goodandready/dsh-dsml-artifact-guard';
    const ROW_ID = 'dsh-dsml-artifact-guard';
    const ROW_CONFIG_KEY = PKG + '#' + ROW_ID;
    const FALLBACK_VERSION = '0.2.37';
    function bestEffort(label, fn, fallback = undefined) {
      try {
        return fn();
      } catch (err) {
        if (typeof console !== 'undefined' && typeof console.debug === 'function') {
          console.debug('[dsh-dsml-artifact-guard:bestEffort] ' + label + ':', err);
        }
        return fallback;
      }
    }
    function resolveApiUrl(path) {
      if (typeof window !== 'undefined' && window.__DSH_API_BASE__) {
        return String(window.__DSH_API_BASE__).replace(/\/+$/, '') + path;
      }
      return path;
    }
    let CoreChevron = null;
    bestEffort('load CoreChevron', () => {
      const primitives = require('@deepseek-ai/dsh-client-ui-primitives');
      CoreChevron = primitives && primitives.IconChevronDownOutline14;
    });
    const CHEVRON_DOWN_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    const CHEVRON_UP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>';
    const STYLE_TAG_ID = 'dsh-dsml-guard-styles';
    let styleUsers = 0;
    let cardSequence = 0;
    const CARD_STYLES = '.dsh-dsml-artifact-guard-card button:focus-visible,.dsh-dsml-artifact-guard-card select:focus-visible,.dsh-dsml-artifact-guard-card input:focus-visible,.dsh-dsml-artifact-guard-card [role="button"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,currentColor);outline-offset:2px}@media (prefers-reduced-motion:reduce){.dsh-dsml-chevron{transition:none!important}}';
    const en = {
      title: 'DSML Artifact Guard', sub: 'Sanitizes leaked terminal DSML protocol closing tags from model text streams', version: 'Version', updateChecking: 'Checking updates…', updateAvailable: 'Update available: v{v}', updateAvailableNoAuto: 'Update available: v{v} (auto-update unavailable)', upToDate: 'Up to date', upToDateManual: 'Up to date (managed externally)', updateNow: 'Update Now', updating: 'Updating…', updateSuccess: 'Updated to v{v}. Restart DSH service to apply changes.',
      updateFailed: 'Update failed: {msg}', checkUpdateFailed: 'Check failed (registry unavailable)', confirmUpdatePrompt: 'Installing update will restart DSH service. Continue?', confirmBtn: 'Confirm', cancelBtn: 'Cancel', mode: 'Operating Mode', modeSanitize: 'Sanitize (strip leaked closing tags)', modeAudit: 'Audit (log warnings only, preserve output)', modeDisabled: 'Disabled (bypass all streams)', modelPattern: 'Model Pattern (RegExp)',
      modelPatternHint: 'Case-insensitive RegExp matched against model IDs (e.g. deepseek, deepseek-v4.*). Default: deepseek.', providers: 'Target Providers (optional)', providersPlaceholder: 'all providers (comma-separated, e.g. commandcode, deepseek-official)', providersHint: 'Comma-separated list of provider IDs. Leave empty to guard all providers.', customTokens: 'Additional literal tokens (optional)', customTokensPlaceholder: '<|im_end|>, [TOOL_CALLS], <|eot_id|>',
      customTokensHint: 'Comma-separated literal tokens stripped from text outside code fences and inline code. 2–64 chars each, max 32 tokens.', rulesActive: 'Rules from settings.yaml: {count} (first-match overrides).', redactTelemetrySamples: 'Redact telemetry samples', redactTelemetrySamplesHint: 'Replace recent sample text with [redacted len=N].', persistTelemetry: 'Persist aggregate telemetry', persistTelemetryHint: 'Atomically save totals/byTarget in the DSH profile; recent samples are never written.', telemetryTargets: 'Top leaking provider / model', diagnosticsCopy: 'Copy diagnostics', diagnosticsCopied: 'Diagnostics copied', diagnosticsCopyManual: 'Clipboard unavailable — copy the JSON below', diagnosticsIncludeDetails: 'Include provider/model details', updateIncompatible: 'Update available: v{v} requires DSH {range}', rollbackNow: 'Rollback to v{v}', rollbackConfirmPrompt: 'Rollback to v{v} will restart DSH service. Continue?', rollbackSuccess: 'Rolled back to v{v}. Restart DSH service to apply changes.', rollbackFailed: 'Rollback failed: {msg}', warnInvalidRegex: 'Invalid RegExp — literal fallback is active.', warnLongPattern: 'Pattern is longer than 128 characters — literal matching is active.', warnDroppedTokens: 'Dropped custom tokens: {count} (2–64 chars, no backtick, max 32).', warnLegacyOverride: 'Legacy providerId/modelId uses OR-semantics together with providers.', maxHoldMs: 'Anti-stall flush (ms)', maxHoldMsHint: 'Flush safely buffered text after this idle timeout; 0 disables timers.', dryRunToggle: 'Test Rule (dry-run)', dryRunProvider: 'Provider ID', dryRunModel: 'Model ID', dryRunText: 'Sample text', dryRunRun: 'Run dry-run', dryRunRunning: 'Running…', dryRunScopeYes: 'In scope', dryRunScopeNo: 'Out of scope', dryRunMatchedBy: 'Matched by: {reason}', dryRunOutput: 'Output text', dryRunReasoning: 'Reasoning', dryRunEvents: 'Events: {count}', dryRunFailed: 'Dry-run failed: {msg}', dryRunEmpty: 'No output', tokenPresets: 'Built-in token presets', tokenPresetsHint: 'Adds curated literal tokens (user customTokens keep priority).', presetQwen: 'Qwen ChatML', presetLlama: 'Llama 3', presetMistral: 'Mistral', presetGemma: 'Gemma', presetGlm: 'GLM', presetHarmony: 'Harmony', excludePurposes: 'Exclude request purposes', excludePurposesPlaceholder: 'compaction, session-title', excludePurposesHint: 'Comma-separated o.purpose values skipped with zero buffering (e.g. compaction, session-title).', suppressEmptyCleanedBlocks: 'Suppress emptied text blocks', suppressEmptyCleanedBlocksHint: 'Drop a text block that became empty after cleaning when reasoning/tool-call blocks exist.', salvageToolCalls: 'Salvage valid leaked tool calls', salvageToolCallsHint: 'Convert valid DSML invoke or <tool_call> JSON blocks into native tool-call chunks; malformed/truncated blocks stay text.', sanitizeReasoningStream: 'Sanitize the reasoning channel too', sanitizeReasoningStreamHint: 'Apply DSML tails, custom tokens and reasoning markers inside reasoning-delta/reasoning blocks.', cleanSpecialMarkers: 'Clean DeepSeek template sentinels & NUL bytes', cleanSpecialMarkersHint: 'Strip <｜begin▁of▁sentence｜>, <｜User｜>, tool sentinels and NUL bytes outside code fences.', cleanXmlToolClosers: 'Clean orphan XML tool closing tags', cleanXmlToolClosersHint: 'Balance known tool tags and strip orphan closers like </tool_call>, </invoke>, </parameter> outside code.', tidySeamWhitespace: 'Tidy whitespace only at artifact seams', tidySeamWhitespaceHint: 'Collapse seam double spaces/blank lines created by removed artifacts; untouched text is preserved byte-for-byte.', stripAbortedDsml: 'Strip unclosed DSML tail on aborted streams', stripAbortedDsmlHint: 'Only on abnormal finish (aborted/error/max-tokens): remove an unclosed DSML protocol block outside code fences and inline code.', cleanThinkArtifacts: 'Clean reasoning (<think>) artifacts & incomplete tokens', cleanThinkArtifactsHint: 'Strip orphan </think> tags, trailing reasoning markers, and incomplete closing tokens at stream finish.', salvageReasoning: 'Reasoning salvage mode', salvageReasoningOff: 'Off', salvageReasoningTags: 'Tagged reasoning only', salvageReasoningAll: 'Tagged + unmarked heuristics',
      salvageReasoningHint: 'Move tagged (<think>, <thought>, ◁think▷, [THINK]) or unmarked reasoning narration out of the answer channel. Markdown, code and error notices stay untouched.', showTelemetry: 'Display Activity & Telemetry dashboard in settings', showTelemetryHint: 'Show live statistics of guarded responses and stripped tags.',
      telemetryTitle: 'Activity & Telemetry', telemetryGuarded: 'Guarded responses', telemetryDetected: 'Detected artifacts', telemetryRemoved: 'Stripped tags', telemetryLast: 'Last incident', telemetryNever: 'None yet', telemetryRefresh: 'Refresh', telemetryPolled: 'Last checked: {t}', telemetryLoadFailed: 'Load failed: {msg}', telemetryReset: 'Reset', telemetryResetting: 'Resetting…', telemetryResetPrompt: 'Reset statistics counters?', telemetryResetFailed: 'Reset failed: {msg}',
      telemetryAuxiliary: 'Auxiliary calls', telemetryEmpty: 'Empty responses', telemetryRecent: 'Recent Incidents', telemetryNoRecent: 'No recent incidents recorded', telemetryShowLog: 'View incident log', telemetryHideLog: 'Hide incident log', legacyDetected: 'Legacy provider/model rule detected: active when either provider or model matches.', legacyClear: 'Clear legacy fields', providerId: 'Target Provider ID (legacy)', modelId: 'Target Model ID (legacy)', disabledNotice: '⚠️ Guard is currently disabled. DSML closing tags will reach the chat interface.',
      loading: 'Loading settings…', statusUnavailable: 'Settings service unavailable.', saving: 'Saving…', ready: 'Save Settings', saved: 'Settings saved', saveRejected: 'The host rejected the settings update.', saveError: 'Save failed: {msg}', profilesTitle: 'Quick profiles', profileConservative: 'Conservative', profileProxy: 'Proxy Strict', profileAudit: 'Audit Only', profileHint: 'Fills the form locally; click Save Settings to apply.', unsavedChanges: 'Unsaved changes',
    };
    const zh = {
      title: 'DSML 协议标签守卫', sub: '实时侦测并清洗模型文本流中泄漏的 DSML 协议末端闭合标签', version: '版本', updateChecking: '正在检查更新…', updateAvailable: '发现新版本: v{v}', updateAvailableNoAuto: '发现新版本: v{v}（当前运行环境不支持自动更新）', upToDate: '已是最新版本', upToDateManual: '已是最新版本（外部管理）', updateNow: '立即更新', updating: '正在更新…', updateSuccess: '已更新至 v{v}。请重启 DSH 服务以生效变更。', updateFailed: '更新失败: {msg}', checkUpdateFailed: '检查更新失败（无法连接到注册表）', confirmUpdatePrompt: '安装更新将重启 DSH 服务。是否继续？', confirmBtn: '确认', cancelBtn: '取消',
      mode: '运行模式', modeSanitize: 'Sanitize 清洗（自动剥除残留闭合标签）', modeAudit: 'Audit 审计（仅在日志记录警告，不修改正文）', modeDisabled: 'Disabled 禁用（直通所有数据流）', modelPattern: '模型正则匹配式 (RegExp)', modelPatternHint: '对模型 ID 进行不区分大小写的正则表达式匹配（默认：deepseek）。支持任意 DeepSeek 衍生模型。', providers: '限定模型供应商（可选）', providersPlaceholder: '所有供应商（逗号分隔，例如 commandcode, deepseek-official）', providersHint: '限制守卫规则仅对特定供应商生效。留空则保护所有供应商。', customTokens: '附加字面量标记（可选）', customTokensPlaceholder: '<|im_end|>, [TOOL_CALLS], <|eot_id|>',
      customTokensHint: '以逗号分隔的字面量标记，仅在代码块与行内代码之外移除。每个 2–64 个字符，最多 32 个。', rulesActive: '来自 settings.yaml 的规则：{count} 条（首个匹配覆盖）。', redactTelemetrySamples: '脱敏遥测样本', redactTelemetrySamplesHint: '将最近事件样本替换为 [redacted len=N]。', persistTelemetry: '持久化聚合遥测', persistTelemetryHint: '在 DSH 配置目录中原子保存总计/byTarget；绝不写入 recent 样本。', telemetryTargets: '泄漏最多的供应商 / 模型', diagnosticsCopy: '复制诊断快照', diagnosticsCopied: '诊断信息已复制', diagnosticsCopyManual: '剪贴板不可用——请手动复制下方 JSON', diagnosticsIncludeDetails: '包含供应商/模型详情', updateIncompatible: '发现新版本 v{v}，但需要 DSH {range}', rollbackNow: '回滚到 v{v}', rollbackConfirmPrompt: '回滚到 v{v} 将重启 DSH 服务。是否继续？', rollbackSuccess: '已回滚至 v{v}。请重启 DSH 服务以生效。', rollbackFailed: '回滚失败：{msg}', warnInvalidRegex: '无效正则表达式——已启用字面量回退。', warnLongPattern: '模式超过 128 个字符——已启用字面量匹配。', warnDroppedTokens: '已丢弃自定义标记：{count}（2–64 个字符，不含反引号，最多 32 个）。', warnLegacyOverride: '旧版 providerId/modelId 与 providers 同时使用时为 OR 语义。', maxHoldMs: '防卡顿刷新（毫秒）', maxHoldMsHint: '空闲超时后释放安全缓冲文本；0 表示禁用定时器。', dryRunToggle: '测试规则（dry-run）', dryRunProvider: '供应商 ID', dryRunModel: '模型 ID', dryRunText: '示例文本', dryRunRun: '运行 dry-run', dryRunRunning: '运行中…', dryRunScopeYes: '在范围内', dryRunScopeNo: '不在范围内', dryRunMatchedBy: '匹配原因：{reason}', dryRunOutput: '输出文本', dryRunReasoning: '思考内容', dryRunEvents: '事件数：{count}', dryRunFailed: 'dry-run 失败：{msg}', dryRunEmpty: '无输出', tokenPresets: '内置标记预设', tokenPresetsHint: '添加经过校验的字面量标记（用户 customTokens 优先）。', presetQwen: 'Qwen ChatML', presetLlama: 'Llama 3', presetMistral: 'Mistral', presetGemma: 'Gemma', presetGlm: 'GLM', presetHarmony: 'Harmony', excludePurposes: '排除请求用途', excludePurposesPlaceholder: 'compaction, session-title', excludePurposesHint: '逗号分隔的 o.purpose 值将零缓冲跳过（例如 compaction、session-title）。', suppressEmptyCleanedBlocks: '抑制清洗后为空的文本块', suppressEmptyCleanedBlocksHint: '当存在 reasoning/tool-call 块时，丢弃清洗后变为空的文本块。', salvageToolCalls: '迁移有效的泄漏工具调用', salvageToolCallsHint: '将有效的 DSML invoke 或 <tool_call> JSON 块转为原生 tool-call 块；无效/截断内容保持文本。', sanitizeReasoningStream: '同时清洗 reasoning 通道', sanitizeReasoningStreamHint: '在 reasoning-delta/reasoning 区块中应用 DSML 尾标、自定义标记和思考标记清洗。', cleanSpecialMarkers: '清理 DeepSeek 模板哨兵与 NUL 字节', cleanSpecialMarkersHint: '在代码围栏外移除 <｜begin▁of▁sentence｜>、<｜User｜>、工具哨兵及 NUL 字节。', cleanXmlToolClosers: '清理孤立的 XML 工具闭合标签', cleanXmlToolClosersHint: '平衡已知工具标签，并在代码外移除孤立的 </tool_call>、</invoke>、</parameter>。', tidySeamWhitespace: '仅整理删除伪影处的接缝空白', tidySeamWhitespaceHint: '仅在删除处合并接缝双空格/空行，未触及文本保持逐字节不变。', stripAbortedDsml: '异常中断时清理未闭合 DSML 尾部', stripAbortedDsmlHint: '仅在异常结束（aborted/error/max-tokens）时移除代码围栏与行内代码外的未闭合 DSML 协议块。', cleanThinkArtifacts: '清洗思考过程 (<think>) 残留与截断标记', cleanThinkArtifactsHint: '剥离流中泄漏的 </think> 孤立标签、尾随的思考过程特殊标记及未闭合截断标签。', salvageReasoning: '思考内容迁移模式', salvageReasoningOff: '关闭', salvageReasoningTags: '仅迁移带标签的思考', salvageReasoningAll: '带标签 + 无标签启发式', salvageReasoningHint: '将正文中带标签（<think>、<thought>、◁think▷、[THINK]）或无标签的思考叙述迁到 reasoning 区块；Markdown、代码与错误提示保持原样。', showTelemetry: '在设置中显示活动与遥测仪表盘', showTelemetryHint: '展示受保护会话计数与已清洗标签统计。',
      telemetryTitle: '活动与遥测统计', telemetryGuarded: '受保护响应数', telemetryDetected: '检测到的伪影', telemetryRemoved: '已清洗标签数', telemetryLast: '最近拦截事件', telemetryNever: '暂无记录', telemetryRefresh: '刷新', telemetryPolled: '最近检查: {t}', telemetryLoadFailed: '加载失败: {msg}', telemetryReset: '重置统计', telemetryResetting: '重置中…', telemetryResetPrompt: '确定重置统计计数器吗？', telemetryResetFailed: '重置失败: {msg}', telemetryAuxiliary: '辅助调用', telemetryEmpty: '空响应', telemetryRecent: '最近拦截记录', telemetryNoRecent: '暂无拦截记录', telemetryShowLog: '展开拦截日志', telemetryHideLog: '收起拦截日志',
      legacyDetected: '检测到旧版 providerId / modelId 规则：任一字段匹配时生效。', legacyClear: '清除旧版配置项', providerId: '目标供应商 ID（旧版）', modelId: '目标模型 ID（旧版）', disabledNotice: '⚠️ 守卫当前处于禁用状态。泄漏的 DSML 闭合标签将直接进入聊天界面。', loading: '正在加载设置…', statusUnavailable: '设置服务暂不可用。', saving: '正在保存…', ready: '保存设置', saved: '设置已保存', saveRejected: '主机拒绝了此次设置更新。', saveError: '保存失败: {msg}', profilesTitle: '快速预设', profileConservative: '保守（默认清洗）', profileProxy: '代理严格', profileAudit: '仅审计',
      profileHint: '仅在本地填充表单；点击“保存设置”后生效。', unsavedChanges: '有未保存的更改',
    };
    const DEFAULTS = {
      mode: 'sanitize', modelPattern: 'deepseek', providers: '', customTokens: '', tokenPresets: '', excludePurposes: '', maxHoldMs: '0', rulesCount: 0, redactTelemetrySamples: false, persistTelemetry: false, cleanThinkArtifacts: false, suppressEmptyCleanedBlocks: false, salvageToolCalls: false, sanitizeReasoningStream: false, cleanSpecialMarkers: false, cleanXmlToolClosers: false, tidySeamWhitespace: true, stripAbortedDsml: false, salvageReasoning: 'off', showTelemetry: true, providerId: '', modelId: '',
    };
    const PROFILES = {
      conservative: { mode: 'sanitize', cleanThinkArtifacts: false, sanitizeReasoningStream: false, cleanSpecialMarkers: false, cleanXmlToolClosers: false, tidySeamWhitespace: true, stripAbortedDsml: false, salvageReasoning: 'off' }, proxy: { mode: 'sanitize', cleanThinkArtifacts: true, sanitizeReasoningStream: true, cleanSpecialMarkers: true, cleanXmlToolClosers: true, tidySeamWhitespace: true, stripAbortedDsml: true, salvageReasoning: 'all' }, audit: { mode: 'audit', cleanThinkArtifacts: false, sanitizeReasoningStream: false, cleanSpecialMarkers: false, cleanXmlToolClosers: false, tidySeamWhitespace: true, stripAbortedDsml: false, salvageReasoning: 'off', showTelemetry: true },
    };
    const C = {
      primary: 'var(--dsw-alias-label-primary, inherit)', secondary: 'var(--dsw-alias-label-secondary, currentColor)', tertiary: 'var(--dsw-alias-label-tertiary, currentColor)', border: 'var(--dsw-alias-border-l2, transparent)', cardBg: 'var(--dsw-alias-bg-elevated, transparent)', brand: 'var(--dsw-alias-brand-primary, currentColor)', panelBg: 'color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent)',
      danger: 'var(--dsw-alias-state-danger-primary, currentColor)', warning: 'var(--dsw-alias-state-warning-primary, currentColor)', success: 'var(--dsw-alias-state-success-primary, currentColor)',
    };
    const S = {
      panel: { padding: '10px 12px', borderRadius: 8, background: C.panelBg, border: '1px solid ' + C.border }, rowBetween: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, fieldCol: { display: 'flex', flexDirection: 'column', gap: 4 }, checkRow: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent)', border: '1px solid ' + C.border },
      label: { fontSize: 13, fontWeight: 500, color: C.primary }, hint: { fontSize: 11, color: C.tertiary, lineHeight: '1.4' }, input: { padding: '6px 10px', borderRadius: 6, border: '1px solid ' + C.border, background: 'var(--dsw-alias-bg-field, var(--dsw-alias-bg-layer-2))', color: C.primary, fontSize: 13, outline: 'none' },
      statCell: { display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 8px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 2%, transparent)' }, banner: (c) => ({ padding: '8px 12px', borderRadius: 6, fontSize: 13, background: 'color-mix(in srgb, ' + c + ' 10%, transparent)', border: '1px solid color-mix(in srgb, ' + c + ' 25%, transparent)', color: c, marginTop: 8 }),
      pill: (c, hollow) => ({ display: 'inline-flex', alignItems: 'center', padding: '1px 6px', borderRadius: 4, fontSize: 11, fontWeight: 600, border: '1px solid ' + c, background: hollow ? 'transparent' : 'color-mix(in srgb, ' + c + ' 15%, transparent)', color: c }),
      btnPrimary: (dis) => ({ padding: '6px 12px', borderRadius: 6, border: 'none', background: C.brand, color: 'var(--dsw-alias-label-on-color, var(--dsw-alias-label-primary))', fontSize: 12, fontWeight: 500, cursor: dis ? 'default' : 'pointer', opacity: dis ? 0.6 : 1 }), btnGhost: (c) => ({ padding: '3px 8px', borderRadius: 4, fontSize: 11, border: '1px solid ' + c, background: 'transparent', color: c, cursor: 'pointer' }),
    };
    function resolveLang(ctx) {
      if (!ctx) return 'en';
      let active = '';
      bestEffort('resolveLang', () => {
        if (typeof ctx.locale?.getSnapshot === 'function') active = ctx.locale.getSnapshot()?.active;
        else if (typeof ctx.locale?.getLocale === 'function') active = ctx.locale.getLocale()?.active;
        else if (typeof ctx.locale?.locale === 'string') active = ctx.locale.locale;
      });
      return (active && active.toLowerCase().startsWith('zh')) ? 'zh' : 'en';
    }
    function createTranslator(t, dict) {
      return (key, params) => {
        let str = null;
        if (typeof t === 'function') str = bestEffort('translate key ' + key, () => t(key, params));
        if (typeof str !== 'string' || str === key) str = dict[key] || en[key] || key;
        if (params && typeof params === 'object') {
          for (const [pk, pv] of Object.entries(params)) str = str.replace(new RegExp('\\{' + pk + '\\}', 'g'), String(pv));
        }
        return str;
      };
    }
    function formatTime(iso, fallbackText) {
      if (!iso) return fallbackText;
      return bestEffort('formatTime', () => {
        const d = new Date(iso);
        return isNaN(d.getTime()) ? fallbackText : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      }, fallbackText);
    }
    const el = React.createElement;
    function useInstanceId() {
      const ref = React.useRef(null);
      if (ref.current === null) ref.current = 'dsh-dsml-' + (++cardSequence);
      return ref.current;
    }
    function normalizeSalvageChoice(value) {
      if (value === true) return 'all';
      if (value === false || value === undefined || value === null) return 'off';
      const normalized = String(value).trim().toLowerCase();
      if (normalized === 'all' || normalized === 'true' || normalized === 'on') return 'all';
      if (normalized === 'tags') return 'tags';
      return 'off';
    }
    function normalizeView(view) {
      return {
        mode: view.mode || DEFAULTS.mode, modelPattern: view.modelPattern !== undefined ? String(view.modelPattern) : DEFAULTS.modelPattern, providers: Array.isArray(view.providers) ? view.providers.join(', ') : (typeof view.providers === 'string' ? view.providers : ''), customTokens: Array.isArray(view.customTokens) ? view.customTokens.join(', ') : (typeof view.customTokens === 'string' ? view.customTokens : ''), rulesCount: Array.isArray(view.rules) ? view.rules.length : 0, redactTelemetrySamples: Boolean(view.redactTelemetrySamples), persistTelemetry: Boolean(view.persistTelemetry), maxHoldMs: view.maxHoldMs !== undefined && view.maxHoldMs !== null ? String(view.maxHoldMs) : '0', tokenPresets: Array.isArray(view.tokenPresets) ? view.tokenPresets.join(', ') : (typeof view.tokenPresets === 'string' ? view.tokenPresets : ''), excludePurposes: Array.isArray(view.excludePurposes) ? view.excludePurposes.join(', ') : (typeof view.excludePurposes === 'string' ? view.excludePurposes : ''), cleanThinkArtifacts: Boolean(view.cleanThinkArtifacts), suppressEmptyCleanedBlocks: Boolean(view.suppressEmptyCleanedBlocks), salvageToolCalls: Boolean(view.salvageToolCalls), sanitizeReasoningStream: Boolean(view.sanitizeReasoningStream), cleanSpecialMarkers: Boolean(view.cleanSpecialMarkers), cleanXmlToolClosers: Boolean(view.cleanXmlToolClosers), tidySeamWhitespace: view.tidySeamWhitespace !== undefined ? Boolean(view.tidySeamWhitespace) : true, stripAbortedDsml: Boolean(view.stripAbortedDsml),
        salvageReasoning: normalizeSalvageChoice(view.salvageReasoning), showTelemetry: view.showTelemetry !== undefined ? Boolean(view.showTelemetry) : true, providerId: view.providerId ? String(view.providerId) : '', modelId: view.modelId ? String(view.modelId) : '',
      };
    }
    function getDraftWarnings(view) {
      const warnings = [];
      const pattern = String(view.modelPattern !== undefined && view.modelPattern !== null ? view.modelPattern : 'deepseek').trim() || 'deepseek';
      try { new RegExp(pattern, 'i'); } catch { warnings.push({ code: 'invalid-regex' }); }
      if (pattern.length > 128) warnings.push({ code: 'long-pattern' });
      const rawTokens = Array.isArray(view.customTokens) ? view.customTokens : String(view.customTokens || '').split(',');
      const seen = new Set();
      let active = 0;
      let dropped = 0;
      for (const raw of rawTokens) {
        const token = typeof raw === 'string' ? raw.trim() : '';
        if (!token) continue;
        if (token.length < 2 || token.length > 64 || token.includes('`') || seen.has(token) || active >= 32) { dropped += 1; continue; }
        seen.add(token); active += 1;
      }
      if (dropped > 0) warnings.push({ code: 'dropped-tokens', count: dropped });
      const providers = Array.isArray(view.providers) ? view.providers.map(p => String(p).trim()).filter(Boolean) : String(view.providers || '').split(',').map(p => p.trim()).filter(Boolean);
      if ((view.providerId || view.modelId) && providers.length > 0) warnings.push({ code: 'legacy-override' });
      return warnings;
    }
    function buildDiagnosticSnapshot({ version, updateState = {}, config = {}, telemetry = {}, includeProviderDetails = false }) {
      const events = Array.isArray(telemetry.recent) ? telemetry.recent : [];
      const providerCount = Array.isArray(config.providers) ? config.providers.length : String(config.providers || '').split(',').map(s => s.trim()).filter(Boolean).length;
      const rawTokens = Array.isArray(config.customTokens) ? config.customTokens : String(config.customTokens || '').split(',');
      const seenTokens = new Set();
      let tokenCount = 0;
      for (const raw of rawTokens) {
        const token = String(raw).trim();
        if (!token || token.length < 2 || token.length > 64 || token.includes('`') || seenTokens.has(token)) continue;
        if (tokenCount >= 32) break;
        seenTokens.add(token); tokenCount += 1;
      }
      const snapshot = {
        plugin: { name: NS, version: version || updateState.currentVersion || FALLBACK_VERSION, ...(updateState.hostDshVersion ? { hostDshVersion: String(updateState.hostDshVersion) } : {}) },
        updater: { currentVersion: updateState.currentVersion || version || FALLBACK_VERSION, latestVersion: updateState.latestVersion || '', canAutoUpdate: updateState.canAutoUpdate !== false, latestCheckFailed: Boolean(updateState.latestCheckFailed) },
        config: { mode: config.mode || 'sanitize', modelPattern: String(config.modelPattern || 'deepseek'), providersCount: providerCount, customTokensCount: tokenCount, cleanThinkArtifacts: Boolean(config.cleanThinkArtifacts), salvageReasoning: normalizeSalvageChoice(config.salvageReasoning), showTelemetry: config.showTelemetry !== undefined ? Boolean(config.showTelemetry) : true, hasLegacyFields: Boolean(config.providerId || config.modelId) },
        telemetry: { guardedSessions: Number(telemetry.sessionsGuarded) || 0, totalDetected: Number(telemetry.totalDetected) || 0, totalCleaned: Number(telemetry.totalCleaned) || 0, lastCleanedAt: telemetry.lastCleanedAt || null, recentSummary: events.map(({ type, mode, detected, removed, timestamp }) => ({ type, mode, detected, removed, timestamp })) },
      };
      if (includeProviderDetails) {
        snapshot.telemetry.lastProvider = telemetry.lastProvider || null;
        snapshot.telemetry.lastModel = telemetry.lastModel || null;
        snapshot.telemetry.byTarget = Array.isArray(telemetry.byTarget) ? telemetry.byTarget.slice(0, 5) : [];
      }
      return snapshot;
    }
    function PluginCard({ ctx: _ctx, t, bare }) {
      const [expanded, setExpanded] = React.useState(false);
      const [draft, setDraft] = React.useState(DEFAULTS);
      const [baseline, setBaseline] = React.useState(null);
      const [status, setStatus] = React.useState('loading');
      const [saving, setSaving] = React.useState(false);
      const [msg, setMsg] = React.useState('');
      const [showRecentLog, setShowRecentLog] = React.useState(false); const [dryRunOpen, setDryRunOpen] = React.useState(false);
      const [dryRun, setDryRun] = React.useState({ providerId: '', modelId: '', text: '', loading: false, result: null, error: '' });
      const [telemetry, setTelemetry] = React.useState({ totalDetected: 0, totalCleaned: 0, sessionsGuarded: 0, auxiliarySessions: 0, emptyResponses: 0, lastCleanedAt: null, lastModel: null, lastProvider: null, recent: [], byTarget: [], resetting: false, resetError: '', loadError: '', confirmingReset: false, lastPolledAt: null });
      const [diagnostics, setDiagnostics] = React.useState({ includeDetails: false, status: '', manual: '' });
      const [updateState, setUpdateState] = React.useState({ checking: false, updateAvailable: false, canAutoUpdate: true, latestCheckFailed: false, currentVersion: FALLBACK_VERSION, latestVersion: '', hostDshVersion: null, latestEnginesDsh: null, engineCompatible: null, rollbackVersion: null, updating: false, confirmingUpdate: false, rollbackConfirming: false, notice: '', error: '' });
      const saveTimerRef = React.useRef(null);
      const telemetryRequestRef = React.useRef(0); const telemetryResetRef = React.useRef(false);
      const uid = useInstanceId(); const fid = (name) => uid + '-' + name;
      const scope = React.useMemo(() => {
        if (!_ctx) return null;
        return bestEffort('resolveScope', () => {
          if (_ctx.configForms && typeof _ctx.configForms.get === 'function') return _ctx.configForms.get(ROW_ID);
          if (_ctx.settingsScope && typeof _ctx.settingsScope.bind === 'function') return _ctx.settingsScope.bind({ namespace: ROW_ID });
          return null;
        }, null);
      }, [_ctx]);
      const currentLang = resolveLang(_ctx);
      const dict = currentLang === 'zh' ? zh : en;
      const tBound = React.useMemo(() => {
        if (typeof t === 'function') return t;
        if (typeof _ctx?.locale?.bind === 'function') return bestEffort('bindLocale', () => _ctx.locale.bind(NS), null);
        return null;
      }, [t, _ctx]);
      const tt = createTranslator(tBound, dict);
      const dirty = Boolean(baseline && Object.keys(draft).some((key) => draft[key] !== baseline[key]));
      React.useEffect(() => {
        let styleNode = null;
        bestEffort('injectStyles', () => {
          if (typeof document === 'undefined') return;
          styleNode = document.getElementById(STYLE_TAG_ID);
          if (styleNode) { styleUsers += 1; return; }
          styleNode = document.createElement('style');
          styleNode.id = STYLE_TAG_ID;
          styleNode.setAttribute('data-dsh-plugin', NS);
          styleNode.textContent = CARD_STYLES;
          document.head.appendChild(styleNode);
          styleUsers += 1;
        });
        return () => {
          if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
          bestEffort('removeStyles', () => {
            if (!styleNode) return;
            styleUsers = Math.max(0, styleUsers - 1);
            if (styleUsers === 0 && styleNode.parentNode) styleNode.parentNode.removeChild(styleNode);
          });
        };
      }, []);
      React.useEffect(() => {
        if (!scope) { setStatus('unavailable'); return; }
        let cancelled = false;
        const syncSnapshot = (snap) => {
          if (!snap || cancelled) return;
          const view = snap.view || snap.value || snap;
          if (typeof snap === 'object' && 'status' in snap && snap.status !== 'ready') { setStatus(snap.status); return; }
          if (typeof view === 'object' && view !== null) {
            const next = normalizeView(view);
            setDraft(next);
            setBaseline(next);
          }
          setStatus('ready');
        };
        (async () => {
          try {
            const snap = typeof scope.getSnapshot === 'function' ? scope.getSnapshot() : (typeof scope.get === 'function' ? await scope.get() : null);
            syncSnapshot(snap);
          } catch (err) {
            if (!cancelled) setStatus('unavailable');
          }
        })();
        let unsubscribe;
        if (typeof scope.subscribe === 'function') {
          bestEffort('subscribeScope', () => {
            unsubscribe = scope.subscribe(() => {
              bestEffort('syncSnapshotOnEvent', () => syncSnapshot(typeof scope.getSnapshot === 'function' ? scope.getSnapshot() : null));
            });
          });
        }
        return () => { cancelled = true; if (typeof unsubscribe === 'function') unsubscribe(); };
      }, [scope]);
      const loadTelemetry = async (isCancelled = () => false) => {
        if (telemetryResetRef.current) return; const requestId = ++telemetryRequestRef.current;
        const isStale = () => isCancelled() || telemetryResetRef.current || requestId !== telemetryRequestRef.current;
        try {
          const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/stats'));
          if (isStale()) return;
          if (!res.ok) { setTelemetry(s => ({ ...s, loadError: 'HTTP ' + res.status })); return; }
          const data = await res.json(); if (isStale()) return;
          setTelemetry(prev => ({ ...prev, totalDetected: data.totalDetected || 0, totalCleaned: data.totalCleaned || 0, sessionsGuarded: data.sessionsGuarded || 0, auxiliarySessions: data.auxiliarySessions || 0, emptyResponses: data.emptyResponses || 0, lastCleanedAt: data.lastCleanedAt || null, lastModel: data.lastModel || null, lastProvider: data.lastProvider || null, recent: Array.isArray(data.recent) ? data.recent : [] , byTarget: Array.isArray(data.byTarget) ? data.byTarget : [], loadError: '', lastPolledAt: new Date().toISOString() }));
        } catch (e) {
          if (!isStale()) setTelemetry(s => ({ ...s, loadError: e.message || String(e) }));
        }
      };
      React.useEffect(() => {
        let cancelled = false;
        if (!expanded || !draft.showTelemetry) return () => { cancelled = true; };
        let interval = null; let source = null;
        const applyStats = (data) => {
          if (cancelled || telemetryResetRef.current) return;
          setTelemetry(prev => ({ ...prev, totalDetected: data.totalDetected || 0, totalCleaned: data.totalCleaned || 0, sessionsGuarded: data.sessionsGuarded || 0, auxiliarySessions: data.auxiliarySessions || 0, emptyResponses: data.emptyResponses || 0, lastCleanedAt: data.lastCleanedAt || null, lastModel: data.lastModel || null, lastProvider: data.lastProvider || null, recent: Array.isArray(data.recent) ? data.recent : [], byTarget: Array.isArray(data.byTarget) ? data.byTarget : [], loadError: '', lastPolledAt: new Date().toISOString() }));
        };
        const startPolling = () => { if (!interval) interval = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') loadTelemetry(() => cancelled); }, 15000); };
        const closeSource = () => { if (source) { try { source.close(); } catch (err) { void err; } source = null; } };
        const openSource = () => {
          if (interval) { clearInterval(interval); interval = null; }
          closeSource();
          if (typeof globalThis.EventSource !== 'function') { startPolling(); return; }
          try {
            source = new globalThis.EventSource(resolveApiUrl('/api/dsh-dsml-artifact-guard/stats/stream'));
            source.addEventListener('stats', (ev) => { if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return; try { applyStats(JSON.parse(ev.data)); } catch (err) { void err; } });
            source.onerror = () => { if (cancelled) return; closeSource(); startPolling(); };
          } catch (err) { void err; startPolling(); }
        };
        loadTelemetry(() => cancelled);
        openSource();
        const onVisibility = () => { if (typeof document === 'undefined') return; if (document.visibilityState === 'hidden') closeSource(); else { loadTelemetry(() => cancelled); openSource(); } };
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
        return () => { cancelled = true; closeSource(); if (interval) clearInterval(interval); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility); };
      }, [expanded, draft.showTelemetry]);
      React.useEffect(() => {
        let cancelled = false;
        (async () => {
          try {
            setUpdateState(s => ({ ...s, checking: true, error: '' }));
            const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/update'));
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            if (!cancelled) {
              const failed = !!data.latestCheckFailed || data.latestVersion === undefined;
              const canAuto = data.canAutoUpdate !== false;
              setUpdateState(s => ({ ...s, checking: false, currentVersion: data.currentVersion || s.currentVersion, latestVersion: data.latestVersion || '', latestCheckFailed: failed, canAutoUpdate: canAuto, updateAvailable: !failed && !!data.updateAvailable, hostDshVersion: data.hostDshVersion || null, latestEnginesDsh: data.latestEnginesDsh || null, engineCompatible: data.engineCompatible === undefined ? null : data.engineCompatible, rollbackVersion: data.rollbackVersion || null, error: failed ? tt('checkUpdateFailed') : '' }));
            }
          } catch (err) {
            if (!cancelled) setUpdateState(s => ({ ...s, checking: false, latestCheckFailed: true, error: tt('checkUpdateFailed') }));
          }
        })();
        return () => { cancelled = true; };
      }, []);
      const onResetTelemetry = async () => {
        if (telemetry.resetting || telemetryResetRef.current) return;
        telemetryResetRef.current = true; telemetryRequestRef.current += 1;
        setTelemetry(s => ({ ...s, resetting: true, resetError: '', confirmingReset: false }));
        try {
          const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/stats'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-plugin-stats': '1' } });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          const u = data.stats || {};
          setTelemetry({ totalDetected: u.totalDetected || 0, totalCleaned: u.totalCleaned || 0, sessionsGuarded: u.sessionsGuarded || 0, auxiliarySessions: u.auxiliarySessions || 0, emptyResponses: u.emptyResponses || 0, lastCleanedAt: u.lastCleanedAt || null, lastModel: u.lastModel || null, lastProvider: u.lastProvider || null, recent: Array.isArray(u.recent) ? u.recent : [], byTarget: Array.isArray(u.byTarget) ? u.byTarget : [], resetting: false, resetError: '', loadError: '', confirmingReset: false, lastPolledAt: new Date().toISOString() });
        } catch (e) {
          setTelemetry(s => ({ ...s, resetting: false, resetError: tt('telemetryResetFailed', { msg: e.message || String(e) }), confirmingReset: false }));
        } finally { telemetryResetRef.current = false; }
      };
      const onTriggerUpdate = async () => {
        if (updateState.updating) return;
        setUpdateState(s => ({ ...s, updating: true, error: '', notice: '', confirmingUpdate: false }));
        try {
          const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/update'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-plugin-update': '1' } });
          const data = await res.json();
          if (!res.ok || data.ok === false || (data.error && !data.updated)) throw new Error(data.error || 'HTTP ' + res.status);
          if (data.updated === false) { setUpdateState(s => ({ ...s, updating: false, updateAvailable: false, notice: tt('upToDate') })); return; }
          const nextVer = data.updatedVersion || updateState.latestVersion;
          setUpdateState(s => ({ ...s, updating: false, updateAvailable: false, currentVersion: nextVer, notice: tt('updateSuccess', { v: nextVer }) }));
        } catch (err) {
          setUpdateState(s => ({ ...s, updating: false, error: tt('updateFailed', { msg: err.message || String(err) }) }));
        }
      };
      const onRunDryRun = async () => {
        if (dryRun.loading) return;
        setDryRun(s => ({ ...s, loading: true, error: '', result: null }));
        try {
          const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/dry-run'), {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-plugin-dryrun': '1' },
            body: JSON.stringify({ providerId: dryRun.providerId, modelId: dryRun.modelId, text: dryRun.text }),
          });
          let data = null; try { data = await res.json(); } catch (err) { void err; }
          if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
          setDryRun(s => ({ ...s, loading: false, result: data }));
        } catch (err) { setDryRun(s => ({ ...s, loading: false, error: tt('dryRunFailed', { msg: err.message || String(err) }) })); }
      };
      const onTriggerRollback = async () => {
        if (updateState.updating || !updateState.rollbackVersion) return;
        setUpdateState(s => ({ ...s, updating: true, error: '', notice: '', rollbackConfirming: false }));
        try {
          const res = await fetch(resolveApiUrl('/api/dsh-dsml-artifact-guard/update'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-plugin-update': '1' }, body: JSON.stringify({ action: 'rollback', targetVersion: updateState.rollbackVersion }) });
          const data = await res.json();
          if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
          const nextVer = data.updatedVersion || updateState.rollbackVersion;
          setUpdateState(s => ({ ...s, updating: false, updateAvailable: false, rollbackVersion: null, currentVersion: nextVer, notice: tt('rollbackSuccess', { v: nextVer }) }));
        } catch (err) { setUpdateState(s => ({ ...s, updating: false, error: tt('rollbackFailed', { msg: err.message || String(err) }) })); }
      };
      const onCopyDiagnostics = async () => {
        const snapshot = buildDiagnosticSnapshot({ version: updateState.currentVersion, updateState, config: draft, telemetry, includeProviderDetails: diagnostics.includeDetails });
        const text = JSON.stringify(snapshot, null, 2);
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
          else throw new Error('clipboard unavailable');
          setDiagnostics(d => ({ ...d, status: tt('diagnosticsCopied'), manual: '' }));
        } catch { setDiagnostics(d => ({ ...d, status: tt('diagnosticsCopyManual'), manual: text })); }
      };
      const onSave = async () => {
        if (!scope || saving) return;
        setSaving(true); setMsg('');
        try {
          const entries = [
            ['mode', draft.mode || 'sanitize'], ['modelPattern', (draft.modelPattern !== undefined && draft.modelPattern !== null) ? String(draft.modelPattern).trim() : 'deepseek'], ['providers', draft.providers ? draft.providers.split(',').map(s => s.trim()).filter(Boolean) : []], ['customTokens', draft.customTokens ? String(draft.customTokens).split(',').map(s => s.trim()).filter(Boolean) : []], ['tokenPresets', draft.tokenPresets ? String(draft.tokenPresets).split(',').map(s => s.trim()).filter(Boolean) : []], ['excludePurposes', draft.excludePurposes ? String(draft.excludePurposes).split(',').map(s => s.trim()).filter(Boolean) : []], ['maxHoldMs', Math.max(0, Number(draft.maxHoldMs) || 0)], ['redactTelemetrySamples', Boolean(draft.redactTelemetrySamples)], ['persistTelemetry', Boolean(draft.persistTelemetry)], ['suppressEmptyCleanedBlocks', Boolean(draft.suppressEmptyCleanedBlocks)], ['salvageToolCalls', Boolean(draft.salvageToolCalls)], ['cleanThinkArtifacts', Boolean(draft.cleanThinkArtifacts)], ['sanitizeReasoningStream', Boolean(draft.sanitizeReasoningStream)], ['cleanSpecialMarkers', Boolean(draft.cleanSpecialMarkers)], ['cleanXmlToolClosers', Boolean(draft.cleanXmlToolClosers)], ['tidySeamWhitespace', Boolean(draft.tidySeamWhitespace)], ['stripAbortedDsml', Boolean(draft.stripAbortedDsml)],
            ['salvageReasoning', normalizeSalvageChoice(draft.salvageReasoning)], ['showTelemetry', Boolean(draft.showTelemetry)], ['providerId', draft.providerId ? String(draft.providerId).trim() : ''], ['modelId', draft.modelId ? String(draft.modelId).trim() : ''],
          ];
          if (typeof scope.mutate === 'function') {
            const accepted = await scope.mutate(entries.map(([key, value]) => ({ op: 'set', path: [key], value })));
            if (accepted !== true) throw new Error(tt('saveRejected'));
          } else {
            const failures = [];
            for (const [key, value] of entries) if (await scope.set(key, value) === false) failures.push(key);
            if (failures.length) throw new Error(tt('saveRejected') + ': ' + failures.join(', '));
          }
          setBaseline({ ...draft });
          setMsg(tt('saved')); if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
          saveTimerRef.current = setTimeout(() => setMsg(''), 3000);
        } catch (err) {
          setMsg(tt('saveError', { msg: err.message || String(err) }));
        } finally { setSaving(false); }
      };
      const isDisabled = draft.mode === 'disabled';
      const toggleExpanded = () => setExpanded(v => !v);
      const applyProfile = (name) => setDraft(d => ({ ...d, ...(PROFILES[name] || {}) }));
      const formFields = [
        { kind: 'select', key: 'mode', label: tt('mode'), id: fid('mode'), htmlFor: fid('mode'), options: [['sanitize', tt('modeSanitize')], ['audit', tt('modeAudit')], ['disabled', tt('modeDisabled')]] }, { kind: 'text', key: 'modelPattern', label: tt('modelPattern'), id: fid('model-pattern'), htmlFor: fid('model-pattern'), placeholder: 'deepseek', hint: tt('modelPatternHint') },
        { kind: 'text', key: 'providers', label: tt('providers'), id: fid('providers'), htmlFor: fid('providers'), placeholder: tt('providersPlaceholder'), hint: tt('providersHint') }, { kind: 'text', key: 'customTokens', label: tt('customTokens'), id: fid('custom-tokens'), htmlFor: fid('custom-tokens'), placeholder: tt('customTokensPlaceholder'), hint: tt('customTokensHint') }, { kind: 'presets', key: 'tokenPresets', label: tt('tokenPresets'), hint: tt('tokenPresetsHint'), options: [['qwen-chatml', tt('presetQwen')], ['llama3', tt('presetLlama')], ['mistral', tt('presetMistral')], ['gemma', tt('presetGemma')], ['glm', tt('presetGlm')], ['harmony', tt('presetHarmony')]] }, { kind: 'text', key: 'excludePurposes', label: tt('excludePurposes'), id: fid('exclude-purposes'), htmlFor: fid('exclude-purposes'), placeholder: tt('excludePurposesPlaceholder'), hint: tt('excludePurposesHint') },
        { kind: 'check', key: 'cleanThinkArtifacts', label: tt('cleanThinkArtifacts'), hint: tt('cleanThinkArtifactsHint'), id: fid('clean-think'), htmlFor: fid('clean-think') }, { kind: 'check', key: 'sanitizeReasoningStream', label: tt('sanitizeReasoningStream'), hint: tt('sanitizeReasoningStreamHint'), id: fid('sanitize-reasoning-stream'), htmlFor: fid('sanitize-reasoning-stream') }, { kind: 'check', key: 'salvageToolCalls', label: tt('salvageToolCalls'), hint: tt('salvageToolCallsHint'), id: fid('salvage-tool-calls'), htmlFor: fid('salvage-tool-calls') }, { kind: 'check', key: 'suppressEmptyCleanedBlocks', label: tt('suppressEmptyCleanedBlocks'), hint: tt('suppressEmptyCleanedBlocksHint'), id: fid('suppress-empty'), htmlFor: fid('suppress-empty') }, { kind: 'check', key: 'cleanSpecialMarkers', label: tt('cleanSpecialMarkers'), hint: tt('cleanSpecialMarkersHint'), id: fid('clean-special-markers'), htmlFor: fid('clean-special-markers') }, { kind: 'check', key: 'cleanXmlToolClosers', label: tt('cleanXmlToolClosers'), hint: tt('cleanXmlToolClosersHint'), id: fid('clean-xml-tool-closers'), htmlFor: fid('clean-xml-tool-closers') }, { kind: 'check', key: 'tidySeamWhitespace', label: tt('tidySeamWhitespace'), hint: tt('tidySeamWhitespaceHint'), id: fid('tidy-seam'), htmlFor: fid('tidy-seam') }, { kind: 'check', key: 'stripAbortedDsml', label: tt('stripAbortedDsml'), hint: tt('stripAbortedDsmlHint'), id: fid('strip-aborted-dsml'), htmlFor: fid('strip-aborted-dsml') }, { kind: 'text', key: 'maxHoldMs', label: tt('maxHoldMs'), id: fid('max-hold-ms'), htmlFor: fid('max-hold-ms'), placeholder: '0', hint: tt('maxHoldMsHint') }, { kind: 'select', key: 'salvageReasoning', label: tt('salvageReasoning'), hint: tt('salvageReasoningHint'), id: fid('salvage-reasoning'), htmlFor: fid('salvage-reasoning'), options: [['off', tt('salvageReasoningOff')], ['tags', tt('salvageReasoningTags')], ['all', tt('salvageReasoningAll')]] },
        { kind: 'check', key: 'showTelemetry', label: tt('showTelemetry'), hint: tt('showTelemetryHint'), id: fid('show-telemetry'), htmlFor: fid('show-telemetry') }, { kind: 'check', key: 'redactTelemetrySamples', label: tt('redactTelemetrySamples'), hint: tt('redactTelemetrySamplesHint'), id: fid('redact-samples'), htmlFor: fid('redact-samples') }, { kind: 'check', key: 'persistTelemetry', label: tt('persistTelemetry'), hint: tt('persistTelemetryHint'), id: fid('persist-telemetry'), htmlFor: fid('persist-telemetry') },
      ];
      const renderField = (f) => {
        const onChange = (e) => setDraft(d => ({ ...d, [f.key]: f.kind === 'check' ? e.target.checked : e.target.value }));
        if (f.kind === 'check') return el('div', { key: f.key, style: S.checkRow },
          el('input', { type: 'checkbox', id: f.id, checked: Boolean(draft[f.key]), onChange, style: { marginTop: 2, cursor: 'pointer' } }),
          el('label', { htmlFor: f.htmlFor, style: { display: 'flex', flexDirection: 'column', gap: 2, cursor: 'pointer' } },
            el('span', { style: S.label }, f.label), el('span', { style: S.hint }, f.hint)));
        if (f.kind === 'select') return el('div', { key: f.key, style: S.fieldCol },
          el('label', { htmlFor: f.htmlFor, style: S.label }, f.label),
          el('select', { id: f.id, value: draft[f.key], onChange, style: S.input }, f.options.map(([value, label]) => el('option', { key: value, value }, label))),
          f.hint && el('span', { style: S.hint }, f.hint));
        if (f.kind === 'presets') {
          const selected = String(draft[f.key] || '').split(',').map(v => v.trim()).filter(Boolean);
          const togglePreset = (value) => setDraft(d => {
            const list = String(d[f.key] || '').split(',').map(v => v.trim()).filter(Boolean);
            const next = list.includes(value) ? list.filter(v => v !== value) : [...list, value];
            return { ...d, [f.key]: next.join(', ') };
          });
          return el('fieldset', { key: f.key, style: { border: '1px solid ' + C.border, borderRadius: 6, padding: '8px 10px', margin: 0 } },
            el('legend', { style: S.label }, f.label),
            el('div', { role: 'group', 'aria-label': f.label, style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
              f.options.map(([value, label]) => el('label', { key: value, style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: C.primary, cursor: 'pointer' } },
                el('input', { type: 'checkbox', checked: selected.includes(value), onChange: () => togglePreset(value) }), label))),
            el('span', { style: S.hint }, f.hint));
        }
        return el('div', { key: f.key, style: S.fieldCol },
          el('label', { htmlFor: f.htmlFor, style: S.label }, f.label), el('input', { id: f.id, type: 'text', value: draft[f.key], placeholder: f.placeholder, onChange, style: S.input }),
          f.hint && el('span', { style: S.hint }, f.hint));
      };
      const header = el('div', {
        id: fid('header'), role: 'button', tabIndex: 0, 'aria-expanded': expanded, 'aria-controls': fid('body'), onClick: toggleExpanded, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpanded(); } }, style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', cursor: 'pointer', userSelect: 'none' },
      },
        el('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          el('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            el('span', { style: { fontSize: 16 } }, '🛡️'), el('span', { style: { fontSize: 15, fontWeight: 600, color: C.primary } }, tt('title')), el('span', { style: S.pill(C.brand, false) }, 'v' + updateState.currentVersion),
            isDisabled && el('span', { style: S.pill(C.danger, true) }, 'OFF')),
          el('span', { style: { fontSize: 13, color: C.secondary } }, tt('sub'))),
        el('div', { style: { display: 'flex', alignItems: 'center', color: C.tertiary } },
          CoreChevron
            ? el(CoreChevron, { className: 'dsh-dsml-chevron', style: { transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' } })
            : el('span', { className: 'dsh-dsml-chevron', dangerouslySetInnerHTML: { __html: expanded ? CHEVRON_UP_SVG : CHEVRON_DOWN_SVG } })));
      const renderUpdateStatus = () => {
        if (updateState.checking) return el('span', { style: { color: C.tertiary, fontSize: 12 } }, tt('updateChecking'));
        if (updateState.latestCheckFailed) return el('span', { role: 'alert', 'aria-live': 'assertive', style: { color: C.danger, fontSize: 12, fontWeight: 500 } }, '⚠️ ' + tt('checkUpdateFailed'));
        if (updateState.updateAvailable && updateState.engineCompatible === false) return el('span', { role: 'status', 'aria-live': 'polite', style: { color: C.warning, fontWeight: 600, fontSize: 12 } }, tt('updateIncompatible', { v: updateState.latestVersion, range: updateState.latestEnginesDsh || '?' }));
        if (updateState.updateAvailable) return el('span', { style: { color: C.warning, fontWeight: 600, fontSize: 12 } }, updateState.canAutoUpdate ? tt('updateAvailable', { v: updateState.latestVersion }) : tt('updateAvailableNoAuto', { v: updateState.latestVersion }));
        return el('span', { style: { color: C.success, fontSize: 12 } }, updateState.canAutoUpdate ? '✓ ' + tt('upToDate') : '✓ ' + tt('upToDateManual'));
      };
      const updaterBlock = el('div', { style: { ...S.panel, display: 'flex', flexDirection: 'column', gap: 8, margin: '14px 0' } },
        el('div', { style: S.rowBetween },
          el('div', { style: { fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 } },
            el('span', { style: { color: C.secondary } }, tt('version') + ': ' + updateState.currentVersion), renderUpdateStatus()),
          updateState.updateAvailable && updateState.canAutoUpdate && updateState.engineCompatible !== false && !updateState.confirmingUpdate && el('button', {
            type: 'button', onClick: () => setUpdateState(s => ({ ...s, confirmingUpdate: true })), disabled: updateState.updating, style: S.btnPrimary(updateState.updating),
          }, updateState.updating ? tt('updating') : tt('updateNow'))),
        updateState.confirmingUpdate && el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary) 30%, transparent)' } },
          el('span', { style: { fontSize: 12, color: C.warning } }, tt('confirmUpdatePrompt')),
          el('div', { style: { display: 'flex', gap: 6 } },
            el('button', { type: 'button', onClick: onTriggerUpdate, disabled: updateState.updating, style: { ...S.btnPrimary(updateState.updating), padding: '3px 8px', fontSize: 11 } }, tt('confirmBtn')),
            el('button', { type: 'button', onClick: () => setUpdateState(s => ({ ...s, confirmingUpdate: false })), style: S.btnGhost(C.secondary) }, tt('cancelBtn')))),
        updateState.rollbackVersion && updateState.canAutoUpdate && !updateState.rollbackConfirming && el('button', { type: 'button', onClick: () => setUpdateState(s => ({ ...s, rollbackConfirming: true })), disabled: updateState.updating, style: { ...S.btnGhost(C.secondary), alignSelf: 'flex-start' } }, tt('rollbackNow', { v: updateState.rollbackVersion })),
        updateState.rollbackConfirming && el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary) 30%, transparent)' } },
          el('span', { style: { fontSize: 12, color: C.warning } }, tt('rollbackConfirmPrompt', { v: updateState.rollbackVersion })),
          el('div', { style: { display: 'flex', gap: 6 } },
            el('button', { type: 'button', onClick: onTriggerRollback, disabled: updateState.updating, style: S.btnGhost(C.warning) }, tt('confirmBtn')),
            el('button', { type: 'button', onClick: () => setUpdateState(s => ({ ...s, rollbackConfirming: false })), style: S.btnGhost(C.secondary) }, tt('cancelBtn')))),
        updateState.error && el('span', { role: 'alert', 'aria-live': 'assertive', style: { color: C.danger, fontSize: 12 } }, updateState.error));
      const statItem = (label, value, color) => el('div', { key: label, style: S.statCell },
        el('span', { style: { fontSize: 11, color: C.tertiary } }, label),
        el('span', { style: { fontSize: color === C.secondary ? 13 : 15, fontWeight: color === C.secondary ? 500 : 600, color } }, value));
      const telemetryBlock = draft.showTelemetry && el('div', { style: { ...S.panel, display: 'flex', flexDirection: 'column', gap: 8 } },
        el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
          el('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            el('span', { style: { fontSize: 12, fontWeight: 600, color: C.primary } }, '📊 ' + tt('telemetryTitle')),
            telemetry.lastPolledAt && el('span', { style: { fontSize: 10, color: C.tertiary } }, tt('telemetryPolled', { t: formatTime(telemetry.lastPolledAt, '') }))),
          el('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
            (telemetry.loadError || telemetry.resetError) && el('span', { role: 'alert', 'aria-live': 'assertive', style: { fontSize: 11, color: C.danger } }, telemetry.loadError ? tt('telemetryLoadFailed', { msg: telemetry.loadError }) : telemetry.resetError), el('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: C.secondary, cursor: 'pointer' } }, el('input', { type: 'checkbox', checked: diagnostics.includeDetails, onChange: (e) => setDiagnostics(d => ({ ...d, includeDetails: e.target.checked })) }), tt('diagnosticsIncludeDetails')), el('button', { type: 'button', onClick: onCopyDiagnostics, style: S.btnGhost(C.brand) }, tt('diagnosticsCopy')), el('button', { type: 'button', onClick: () => loadTelemetry(), style: S.btnGhost(C.brand) }, tt('telemetryRefresh')),
            !telemetry.confirmingReset && el('button', { type: 'button', onClick: () => setTelemetry(s => ({ ...s, confirmingReset: true })), disabled: telemetry.resetting, style: S.btnGhost(C.secondary) }, telemetry.resetting ? tt('telemetryResetting') : tt('telemetryReset')))),
        telemetry.confirmingReset && el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent)' } },
          el('span', { style: { fontSize: 11, color: C.warning } }, tt('telemetryResetPrompt')),
          el('div', { style: { display: 'flex', gap: 6 } },
            el('button', { type: 'button', onClick: onResetTelemetry, disabled: telemetry.resetting, style: { ...S.btnPrimary(telemetry.resetting), padding: '2px 8px', fontSize: 11 } }, tt('confirmBtn')),
            el('button', { type: 'button', onClick: () => setTelemetry(s => ({ ...s, confirmingReset: false })), style: S.btnGhost(C.secondary) }, tt('cancelBtn')))),
        el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 } },
          statItem(tt('telemetryGuarded'), String(telemetry.sessionsGuarded), C.primary), statItem(tt('telemetryAuxiliary'), String(telemetry.auxiliarySessions), C.secondary), statItem(tt('telemetryEmpty'), String(telemetry.emptyResponses), C.warning), statItem(tt('telemetryDetected'), String(telemetry.totalDetected), C.secondary), statItem(tt('telemetryRemoved'), String(telemetry.totalCleaned), C.brand),
          statItem(tt('telemetryLast'), formatTime(telemetry.lastCleanedAt, tt('telemetryNever')), C.secondary)),
        diagnostics.status && el('span', { role: 'status', 'aria-live': 'polite', style: { fontSize: 11, color: C.success } }, diagnostics.status),
        diagnostics.manual && el('textarea', { readOnly: true, rows: 4, value: diagnostics.manual, style: { ...S.input, fontFamily: 'monospace', fontSize: 11 } }),
        telemetry.byTarget.length > 0 && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 } }, el('span', { style: { fontWeight: 600, color: C.secondary } }, tt('telemetryTargets')), telemetry.byTarget.slice().sort((a, b) => (b.detected || 0) - (a.detected || 0)).slice(0, 3).map(t => el('span', { key: (t.provider || '-') + '/' + (t.model || '-'), style: { color: C.secondary } }, (t.provider || '-') + ' / ' + (t.model || '-') + ' — ' + (t.detected || 0)))),
        telemetry.recent.length > 0 && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4, paddingTop: 8, borderTop: '1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 50%, transparent)' } },
          el('button', { type: 'button', onClick: () => setShowRecentLog(v => !v), style: { background: 'transparent', border: 0, padding: 0, fontSize: 11, color: C.brand, cursor: 'pointer', textAlign: 'left', textDecoration: 'underline' } }, showRecentLog ? tt('telemetryHideLog') : tt('telemetryShowLog') + ' (' + telemetry.recent.length + ')'),
          showRecentLog && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 140, overflowY: 'auto', fontSize: 11, fontFamily: 'monospace' } },
            telemetry.recent.map(ev => el('div', { key: ev.id, style: { padding: '4px 6px', borderRadius: 4, background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent)', color: C.secondary, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 } },
              el('span', null, formatTime(ev.timestamp, tt('telemetryNever')) + (ev.model ? ' [' + ev.model + ']' : '')),
              el('span', { style: { color: C.warning, fontWeight: 600 } }, (ev.removed > 0 ? '-' + ev.removed : '~') + ' ' + ev.type))))));
      const warnings = status === 'ready' ? getDraftWarnings(draft) : [];
      const warningText = (w) => w.code === 'invalid-regex' ? tt('warnInvalidRegex') : w.code === 'long-pattern' ? tt('warnLongPattern') : w.code === 'dropped-tokens' ? tt('warnDroppedTokens', { count: w.count }) : tt('warnLegacyOverride');
      const dryRunBlock = el('div', { style: { ...S.panel, display: 'flex', flexDirection: 'column', gap: 8 } },
        el('button', { type: 'button', 'aria-expanded': dryRunOpen, onClick: () => setDryRunOpen(v => !v), style: { background: 'transparent', border: 0, padding: 0, textAlign: 'left', color: C.brand, cursor: 'pointer', fontSize: 12, fontWeight: 600 } }, (dryRunOpen ? '▾ ' : '▸ ') + tt('dryRunToggle')),
        dryRunOpen && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 } },
            el('label', { style: S.fieldCol }, el('span', { style: S.hint }, tt('dryRunProvider')), el('input', { type: 'text', value: dryRun.providerId, onChange: (e) => setDryRun(s => ({ ...s, providerId: e.target.value })), style: S.input })),
            el('label', { style: S.fieldCol }, el('span', { style: S.hint }, tt('dryRunModel')), el('input', { type: 'text', value: dryRun.modelId, onChange: (e) => setDryRun(s => ({ ...s, modelId: e.target.value })), style: S.input }))),
          el('label', { style: S.fieldCol }, el('span', { style: S.hint }, tt('dryRunText')), el('textarea', { rows: 2, value: dryRun.text, onChange: (e) => setDryRun(s => ({ ...s, text: e.target.value })), style: { ...S.input, fontFamily: 'monospace' } })),
          el('button', { type: 'button', onClick: onRunDryRun, disabled: dryRun.loading, style: { ...S.btnGhost(C.brand), alignSelf: 'flex-start' } }, dryRun.loading ? tt('dryRunRunning') : tt('dryRunRun')),
          dryRun.error && el('span', { role: 'alert', 'aria-live': 'assertive', style: { fontSize: 12, color: C.danger } }, dryRun.error),
          dryRun.result && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 } },
            el('span', { style: { color: C.secondary } }, (dryRun.result.matchedScope ? tt('dryRunScopeYes') : tt('dryRunScopeNo')) + ' · ' + tt('dryRunMatchedBy', { reason: dryRun.result.matchedBy })),
            el('span', { style: S.hint }, tt('dryRunOutput') + ': ' + (dryRun.result.outputText || tt('dryRunEmpty'))),
            el('span', { style: S.hint }, tt('dryRunReasoning') + ': ' + (dryRun.result.reasoningText || tt('dryRunEmpty'))),
            el('span', { style: S.hint }, tt('dryRunEvents', { count: (dryRun.result.events || []).length })))));
      const settingsForm = status === 'ready' && el('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        el('div', { style: { ...S.panel, display: 'flex', flexDirection: 'column', gap: 6 } },
          el('span', { style: S.label }, tt('profilesTitle')),
          el('div', { role: 'group', 'aria-label': tt('profilesTitle'), style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
            [['conservative', tt('profileConservative')], ['proxy', tt('profileProxy')], ['audit', tt('profileAudit')]].map(([name, label]) =>
              el('button', { key: name, type: 'button', 'data-profile': name, onClick: () => applyProfile(name), style: S.btnGhost(C.brand) }, label))),
          el('span', { style: S.hint }, tt('profileHint'))),
        formFields.map(renderField),
        draft.rulesCount > 0 && el('span', { style: S.hint }, tt('rulesActive', { count: draft.rulesCount })),
        warnings.length > 0 && el('div', { role: 'status', 'aria-live': 'polite', style: { ...S.panel, border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary) 30%, transparent)', display: 'flex', flexDirection: 'column', gap: 4 } }, warnings.map(w => el('span', { key: w.code, style: { fontSize: 12, color: C.warning } }, '⚠ ' + warningText(w)))),
        dryRunBlock,
        (draft.providerId || draft.modelId) && el('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, padding: '8px 10px', borderRadius: 6, background: 'color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary) 25%, transparent)', fontSize: 12, color: C.secondary } },
          el('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            el('span', null, tt('legacyDetected')),
            el('span', { style: { fontFamily: 'monospace', fontSize: 11 } }, (draft.providerId ? 'provider: ' + draft.providerId : '') + (draft.providerId && draft.modelId ? ' | ' : '') + (draft.modelId ? 'model: ' + draft.modelId : ''))),
          el('button', { type: 'button', onClick: () => setDraft(d => ({ ...d, providerId: '', modelId: '' })), style: { background: 'transparent', border: 'none', color: C.brand, fontSize: 11, cursor: 'pointer', textDecoration: 'underline', whiteSpace: 'nowrap', padding: '2px 4px' } }, tt('legacyClear'))),
        el('div', { style: { display: 'flex', alignItems: 'center', gap: 12, paddingTop: 12, borderTop: '1px solid ' + C.border, marginTop: 4 } },
          el('button', { type: 'button', onClick: onSave, disabled: saving || status !== 'ready', style: { ...S.btnPrimary(saving), height: 34, padding: '0 18px', borderRadius: 8, fontSize: 13 } }, saving ? tt('saving') : tt('ready')), dirty && el('span', { role: 'status', 'aria-live': 'polite', style: { fontSize: 12, color: C.warning } }, tt('unsavedChanges')),
          msg && el('span', { role: msg === tt('saved') ? 'status' : 'alert', 'aria-live': msg === tt('saved') ? 'polite' : 'assertive', style: { fontSize: 13, color: msg === tt('saved') ? C.success : C.danger } }, msg)));
      const body = el('div', { id: fid('body'), hidden: !bare && !expanded ? true : undefined, style: { padding: bare ? '0' : '0 16px 16px', borderTop: bare ? 'none' : '1px solid ' + C.border } },
        updaterBlock, updateState.notice && el('div', { role: 'status', 'aria-live': 'polite', style: S.banner(C.success) }, updateState.notice), telemetryBlock, isDisabled && el('div', { role: 'alert', 'aria-live': 'assertive', style: S.banner(C.danger) }, tt('disabledNotice')), status === 'loading' && el('div', { role: 'status', 'aria-live': 'polite', style: { padding: '16px 0', fontSize: 13, color: C.tertiary } }, tt('loading')),
        status === 'unavailable' && el('div', { role: 'alert', 'aria-live': 'assertive', style: { padding: '16px 0', fontSize: 13, color: C.danger } }, tt('statusUnavailable')),
        settingsForm);
      if (bare) return el('div', { 'data-dsh-plugin': NS, className: 'dsh-dsml-artifact-guard-form' }, body);
      return el('div', { 'data-dsh-plugin': NS, className: 'dsh-dsml-artifact-guard-card', style: { borderRadius: 12, border: '1px solid ' + C.border, background: C.cardBg, overflow: 'hidden', marginBottom: 12 } }, header, body);
    }
    function PluginItem(props) {
      if (props && props.view === 'summary') {
        const lang = resolveLang(props.ctx);
        const dict = lang === 'zh' ? zh : en;
        const tBind = (props.ctx && typeof props.ctx.locale?.bind === 'function') ? props.ctx.locale.bind(NS) : null;
        const tt = createTranslator(typeof props.t === 'function' ? props.t : tBind, dict);
        return el('div', { 'data-dsh-plugin': NS, className: 'dsh-dsml-artifact-guard-sub', style: { fontSize: 13, color: C.secondary } }, tt('sub'));
      }
      return el(PluginCard, Object.assign({}, props, { bare: true }));
    }
    exports.inject = ['slots', 'configForms', 'locale'];
    exports.resolveApiUrl = resolveApiUrl;
    exports.getDraftWarnings = getDraftWarnings;
    exports.buildDiagnosticSnapshot = buildDiagnosticSnapshot;
    exports.apply = function apply(ctx) {
      if (typeof ctx.locale?.register === 'function') {
        const registerLocale = () => bestEffort('registerLocale', () => ctx.locale.register(NS, { en, zh }));
        if (typeof ctx.effect === 'function') ctx.effect(registerLocale, 'dsh-dsml-artifact-guard: locale');
        else registerLocale();
      }
      function registerSlotWhenReady(slotName, registerFn) {
        if (!ctx.slots) return;
        if (typeof ctx.slots.inject === 'function') {
          bestEffort('injectSlot ' + slotName, () => {
            ctx.slots.inject(slotName, () => bestEffort('callSlotRegister ' + slotName, () => registerFn()));
          });
          return;
        }
        if (typeof ctx.slots.register === 'function') bestEffort('directSlotRegister ' + slotName, () => registerFn());
      }
      registerSlotWhenReady('plugins.row.config', () =>
        ctx.slots.register({ name: 'plugins.row.config', key: ROW_CONFIG_KEY, locale: NS, inject: () => ({ ctx }) }, PluginItem)
      );
      registerSlotWhenReady('plugins.item', () =>
        ctx.slots.register({ name: 'plugins.item', id: 'dsh-dsml-artifact-guard', order: 95, label: () => 'DSML Artifact Guard', locale: NS, inject: () => ({ ctx }) }, PluginItem)
      );
    };
    return module.exports;
  },
});
