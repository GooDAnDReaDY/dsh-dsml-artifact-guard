# 📦 @goodandready/dsh-dsml-artifact-guard

<div align="center">

<h3>零依赖流式防护与清理插件：拦截 DeepSeek DSML 协议泄漏闭合标签及思维链残留标记</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@goodandready/dsh-dsml-artifact-guard"><img src="https://img.shields.io/npm/v/@goodandready/dsh-dsml-artifact-guard.svg?style=for-the-badge&color=6366f1&labelColor=1e1b4b" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/GooDAnDReaDY/dsh-dsml-artifact-guard.svg?style=for-the-badge&color=10b981&labelColor=064e3b" alt="license"></a>
  <a href="https://github.com/topics/dsh-plugin"><img src="https://img.shields.io/badge/DSH-Plugin-8b5cf6.svg?style=for-the-badge&labelColor=2e1065" alt="DSH Plugin"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-20%2B-f59e0b.svg?style=for-the-badge&labelColor=451a03" alt="Node version"></a>
</p>

<p align="center">
  <a href="https://goodandready.app/"><img src="https://img.shields.io/badge/🌐_DSH_Hub-goodandready.app-ff4500.svg?style=for-the-badge&labelColor=1a1a2e" alt="GoodAndReady Showcase"></a>
</p>

<p align="center">
  <a href="README.md"><b>🇬🇧 English</b></a> •
  <a href="README.ru.md"><b>🇷🇺 Русский</b></a> •
  <a href="README.zh.md"><b>🇨🇳 中文说明</b></a>
</p>

<table align="center">
  <tr>
    <td align="center">
      ⭐ <strong>如果这个插件对您有所帮助，请在 GitHub 上点亮 Star</strong> — 您的支持将激励我持续维护与完善。
      <br><br>
      🐛 <strong>发现缺陷或有功能建议？</strong> 欢迎在 GitHub 提交 Issue。
    </td>
  </tr>
</table>

</div>

---

## ⚡ 解决的问题与功能亮点

在通过第三方代理网关调用 DeepSeek 模型时，工具调用协议（DSML — DeepSeek Markup Language）的闭合标签有时会泄漏至可见文本流中：

```text
任务已完成。
</｜DSML｜parameter> </｜DSML｜invoke> </｜DSML｜tool_calls>
```

匹配器支持标签内的水平空格、`calls` / `tool-calls` 别名以及 ASCII 竖线 `|`，因此同一模型家族产生的变体同样会被清理。

此外，推理模型（如 DeepSeek-R1 / V3）在异常中断时可能残留游离的 `</think>` 标签、末端标记或未闭合的思维块，破坏 Markdown 排版。

**`@goodandready/dsh-dsml-artifact-guard`** 实时拦截并清洗这些协议残留物：

1. **严格同步钩子契约**：同步实现 `llm/stream` 钩子，直接返回 `AsyncIterable`，避免异步 Promise 导致的崩溃。
2. **分片边界滑动窗口**：通过 96 字节滑动窗口完整捕获跨网络分片截断的闭合标签。
3. **连接异常中断残缺清理**：流收到 `finish` 信号时自动剥离残缺的协议前缀（如 `</｜DSML｜...`）。
4. **思维链标记防护 (`cleanThinkArtifacts`)**：清理孤立的 `</think>` 标签、末端思维标记，并在流中断时自动修复未闭合的思维块。
5. **思考迁移 (`salvageReasoning`)**：支持 `off`（默认）、`tags`（带标签的 `<think>`、`<thought>`、`◁think▷`、`[THINK]`）与 `all`（同时迁移无标签英文思考叙述和显式 `Thinking Process:` 段落）；反引号/波浪号代码围栏与行内代码保持不变，布尔值 `false`/`true` 继续兼容。
6. **标签平衡与故障开放**：成对的 DSML/think 示例保持不变；超出开标签平衡的闭合标签作为孤立伪影删除。
7. **实时遥测与拦截统计面板**：在 Web UI 设置卡片中直观展示已防护应答数、剥除标签数、最近拦截记录与重置操作。

---

## 📦 快速安装

通过 DeepSeek Harness CLI 一键安装：

```bash
dsh plugin --profile web add @goodandready/dsh-dsml-artifact-guard
```

重启 DeepSeek Harness 实例即可生效。

---

## ✅ 运行要求

- Node.js 20 或更高版本。
- DeepSeek Harness `>=0.1.7 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`，需支持同步 `llm/stream` 钩子与 SettingsForms。

---

## ⚙️ 配置指南 (`settings.yaml`)

在 `settings.yaml` 或 Web UI 设置面板中配置规则：

```yaml
# settings.yaml
dsh-dsml-artifact-guard:
  mode: sanitize
  modelPattern: "deepseek"
  providers: []
  customTokens: []
  cleanThinkArtifacts: false
  salvageReasoning: 'off'
  showTelemetry: true
```

### 配置参数参考表

| 参数名 | 类型 | 默认值 | 功能说明 |
|:---|:---|:---|:---|
| `mode` | `string` | `"sanitize"` | 运行模式：`"sanitize"`（清洗标签）、`"audit"`（仅审计）或 `"disabled"` |
| `modelPattern` | `string` | `"deepseek"` | 不区分大小写的模型正则匹配式（默认：`"deepseek"`）；超过 128 个字符的匹配式按完整字面量子串比较 |
| `providers` | `string[]` | `[]` | 目标服务商列表。为空时防护全部服务商 |
| `customTokens` | `string[]` | `[]` | 附加字面量标记：仅在代码块与行内代码之外移除（每个 2–64 个字符，最多 32 个），例如 `<|im_end|>`、`[TOOL_CALLS]`、`<|eot_id|>` |
| `tokenPresets` | `string[]` | `[]` | 内置字面量预设（`qwen-chatml`、`llama3`、`mistral`、`gemma`、`glm`、`harmony`）；未知 ID 忽略，用户标记优先，上限 32 |
| `salvageToolCalls` | `boolean` | `false` | 将有效的泄漏 DSML invoke 或 `<tool_call>` JSON 转为原生 tool-call 块；非法/截断/>64KiB/围栏内保留为文本 |
| `excludePurposes` | `string[]` | `[]` | 按 `o.purpose` 零缓冲跳过请求（如 compaction、session-title），并计入 auxiliarySessions |
| `rules` | `object[]` | `[]` | 按 provider/model 首个匹配覆盖（`mode`、`cleanThinkArtifacts`、`salvageReasoning`、标记）；全局 disabled 始终优先 |
| `maxHoldMs` | `number` | `0` | 防卡顿：空闲超时后安全释放已缓冲文本（0 禁用定时器） |
| `redactTelemetrySamples` | `boolean` | `false` | 将最近事件样本替换为 `[redacted len=N]` |
| `persistTelemetry` | `boolean` | `false` | 在 DSH 配置目录原子持久化聚合遥测（不保存 recent 样本） |
| `suppressEmptyCleanedBlocks` | `boolean` | `false` | 存在 reasoning/tool-call 块时，抑制清洗后为空的文本块并计入 empty-after-sanitize |
| `cleanThinkArtifacts` | `boolean` | `false` | 剥除游离 `</think>` 标签、末端思维标记并修复未闭合思维块 |
| `sanitizeReasoningStream` | `boolean` | `false` | 同时清洗 `reasoning-delta` 与 `reasoning` block-end，使用独立的围栏/标签状态 |
| `cleanSpecialMarkers` | `boolean` | `false` | 在代码围栏外清理 DeepSeek 模板哨兵（`<｜begin▁of▁sentence｜>`、`<｜User｜>`、工具哨兵）与 NUL 字节 |
| `cleanXmlToolClosers` | `boolean` | `false` | 平衡已知 XML 工具标签并清理孤立闭合标签（`</tool_call>`、`</invoke>`、`</parameter>`），保留 HTML |
| `tidySeamWhitespace` | `boolean` | `true` | 仅在删除伪影的接缝处规范化空格/空行，其余文本逐字节保持不变 |
| `stripAbortedDsml` | `boolean` | `false` | 异常结束（aborted/error/max-tokens）时清理代码围栏/行内代码外的未闭合 DSML 尾部 |
| `salvageReasoning` | `boolean \| 'off' \| 'tags' \| 'all'` | `false` (`off`) | 将正文中泄漏的思考迁到 reasoning 通道：`tags` 处理带标签的 `<think>`/`<thought>`/`◁think▷`/`[THINK]`；`all` 额外启用无标签启发式和显式英文 `Thinking Process:` 段落；`false`/`true` 继续兼容；代码围栏（反引号与 `~~~`）、行内代码、Markdown 与错误提示保持原样 |
| `showTelemetry` | `boolean` | `true` | 是否在设置卡片中显示活动与遥测仪表盘 |
| `providerId` | `string` | `undefined` | *(已弃用)* 目标服务商标识符；保留用于向后兼容 |
| `modelId` | `string` | `undefined` | *(已弃用)* 目标模型标识符；保留用于向后兼容 |

### HTTP 管理接口

| 方法 | 接口路径 | 访问权限 | 说明 |
|:---|:---|:---|:---|
| `GET` | `/api/dsh-dsml-artifact-guard/stats` | Web UI / Localhost | 获取实时拦截遥测与最近事件列表 |
| `POST` | `/api/dsh-dsml-artifact-guard/stats` | Loopback & Same-Origin | 重置遥测计数器并清空最近事件 |
| `GET` | `/api/dsh-dsml-artifact-guard/update` | Web UI / Localhost | 检查当前版本与最新版本状态 |
| `POST` | `/api/dsh-dsml-artifact-guard/update` | Loopback & Same-Origin | 执行原地热更新 |

---

## 🖼️ 视觉验证

![DSML Artifact Guard Settings Card](media/visual-verification.png)

设置卡片提供守卫运行状态、运行模式切换、活动与遥测仪表盘及拦截记录、无障碍表单控件以及一键式就地升级。

---

## 🧪 测试与校验

运行全部自动化测试与语法检查：

```bash
npm test
npm run check
```

---

## 📄 开源许可证

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)

## 监控与诊断
- `GET /api/dsh-dsml-artifact-guard/metrics` — Prometheus/OpenMetrics 文本格式；`GET /api/dsh-dsml-artifact-guard/health` — 无外部请求的健康检查。
- `GET /api/dsh-dsml-artifact-guard/stats/stream` — SSE 实时遥测流，UI 在失败时回退轮询。
- Opt-in `POST/GET /api/dsh-dsml-artifact-guard/capture` — 内存中的匿名化流骨架（最多 3 个，TTL 5 分钟）。
- `npm run bench` — 4 个合成基准场景；`DSH_LLM_PATH=/path/to/@deepseek-ai/dsh-llm npm test` 启用真实核心契约测试。
