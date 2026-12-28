# 📦 @goodandready/dsh-dsml-artifact-guard

<div align="center">

<h3>Zero-dependency streaming guard and sanitizer for leaked DeepSeek DSML protocol tags and reasoning artifacts</h3>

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
      ⭐ <strong>If you find this plugin helpful, please star it on GitHub</strong> — your support helps maintain and develop the project.
      <br><br>
      🐛 <strong>Found a bug or have a feature idea?</strong> Feel free to open an issue on GitHub in any language.
    </td>
  </tr>
</table>

</div>

---

## ⚡ Problem & Purpose

When streaming responses from DeepSeek models via third-party proxies, gateways, or incompatible providers, protocol closing tags for tool invocations (DSML — DeepSeek Markup Language) occasionally leak into the visible text channel. Users observe raw markup at the end of their conversation:

```text
Response completed successfully.
</｜DSML｜parameter> </｜DSML｜invoke> </｜DSML｜tool_calls>
```

The matcher tolerates horizontal whitespace inside the tag, the `calls` / `tool-calls` aliases and the ASCII `|` bar, so variants emitted by the same model family are cleaned as well.

Additionally, reasoning models (such as DeepSeek-R1 / V3) or interrupted network streams can leave orphan `</think>` tags, dangling tokens (`<｜end of sentence｜>`), or unclosed thinking blocks that corrupt markdown rendering.

**`@goodandready/dsh-dsml-artifact-guard`** is a high-performance runtime guard for DeepSeek Harness that cleans these protocol artifacts in real time before they reach the user interface:

1. **Strict Synchronous Hook Contract**: Implements the Cordis `llm/stream` hook synchronously, returning an `AsyncIterable` directly to preserve runtime integrity and avoid fatal `TypeError: stream is not async iterable` errors.
2. **Chunk Boundary Buffer**: Uses a 96-byte sliding window to reliably intercept closing tags fragmented across network packet boundaries.
3. **Incomplete Token Recovery at Finish**: Detects and strips truncated protocol closing prefixes (`</｜DSML｜...`) when connections terminate abruptly.
4. **Reasoning Artifact Protection (`cleanThinkArtifacts`)**: Strips orphan `</think>` tags, removes trailing reasoning markers, and heals unclosed `<think>` blocks at stream finish.
5. **Reasoning Salvage (`salvageReasoning`)**: Supports modes `off` (default), `tags` (tagged `<think>`, `<thought>`, `◁think▷`, `[THINK]`) and `all` (also unmarked English narration and explicit `Thinking Process:` sections); moves leaked reasoning into a reasoning block while backtick/tilde code fences and inline code stay untouched. Boolean `false`/`true` remain compatible.
6. **Fail-Open Tag Balancing**: Tracks open and closed tags so balanced DSML/think examples are preserved; closers beyond the open-tag balance are removed as orphan artifacts.
7. **Live Telemetry & Metrics Dashboard**: Real-time in-memory counters (guarded sessions, stripped tags, last incident time, and recent events log) available directly in the native Web UI card.

---

## 📦 Installation

Install into your DeepSeek Harness web profile:

```bash
dsh plugin --profile web add @goodandready/dsh-dsml-artifact-guard
```

Restart your DeepSeek Harness instance.

---

## Requirements

- Node.js 20 or newer.
- DeepSeek Harness `>=0.1.7 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0` with the synchronous `llm/stream` hook and SettingsForms support.

---

## ⚙️ Configuration (`settings.yaml`)

Configure matching rules in `settings.yaml` or through the Web UI Settings Card:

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

### Configuration Parameters

| Parameter | Type | Default | Description |
|:---|:---|:---|:---|
| `mode` | `string` | `"sanitize"` | Operation mode: `"sanitize"` (strip tags), `"audit"` (log only), or `"disabled"` |
| `modelPattern` | `string` | `"deepseek"` | Case-insensitive RegExp matched against model IDs (e.g. `deepseek`, `deepseek-v4.*`, `deepseek/.*`); patterns longer than 128 characters are compared in full as literal substrings |
| `providers` | `string[]` | `[]` | Optional list of provider IDs. When empty, guards all providers |
| `customTokens` | `string[]` | `[]` | Additional literal tokens stripped from text outside code fences and inline code (2–64 characters each, max 32 tokens), e.g. `<|im_end|>`, `[TOOL_CALLS]`, `<|eot_id|>` |
| `tokenPresets` | `string[]` | `[]` | Built-in literal token presets (`qwen-chatml`, `llama3`, `mistral`, `gemma`, `glm`, `harmony`); unknown ignored, user tokens take priority, cap 32 |
| `salvageToolCalls` | `boolean` | `false` | Convert valid leaked DSML invoke or `<tool_call>` JSON blocks to native tool-call chunks; malformed/truncated >64 KiB or fenced calls stay text |
| `excludePurposes` | `string[]` | `[]` | Skip requests with matching `o.purpose` (e.g. compaction, session-title) with zero buffering; counted as auxiliarySessions |
| `rules` | `object[]` | `[]` | First-match per-provider/model overrides (`mode`, `cleanThinkArtifacts`, `salvageReasoning`, tokens); global disabled always wins |
| `maxHoldMs` | `number` | `0` | Anti-stall: flush safe held text after idle timeout (0 disables timers) |
| `redactTelemetrySamples` | `boolean` | `false` | Replace recent sample text with `[redacted len=N]` |
| `persistTelemetry` | `boolean` | `false` | Atomically persist aggregate telemetry (no recent samples) in the DSH profile |
| `suppressEmptyCleanedBlocks` | `boolean` | `false` | Suppress a text block that became empty after cleaning when reasoning/tool-call blocks exist; detect `empty-after-sanitize` |
| `cleanThinkArtifacts` | `boolean` | `false` | Strips orphan `</think>` tags, removes trailing reasoning markers, and heals unclosed reasoning blocks |
| `sanitizeReasoningStream` | `boolean` | `false` | Also sanitize `reasoning-delta` and `reasoning` block-end using an isolated fence/tag state |
| `cleanSpecialMarkers` | `boolean` | `false` | Strip DeepSeek template sentinels (`<｜begin▁of▁sentence｜>`, `<｜User｜>`, tool sentinels) and NUL bytes outside fences |
| `cleanXmlToolClosers` | `boolean` | `false` | Strip orphan XML tool closers (`</tool_call>`, `</invoke>`, `</parameter>`, ...) while preserving balanced pairs and HTML |
| `tidySeamWhitespace` | `boolean` | `true` | Normalize spaces/blank lines only at removed-artifact seams; untouched text stays byte-identical |
| `stripAbortedDsml` | `boolean` | `false` | On abnormal finish (aborted/error/max-tokens), strip an unclosed DSML tail outside fences/inline code |
| `salvageReasoning` | `boolean \| 'off' \| 'tags' \| 'all'` | `false` (`off`) | Move leaked reasoning out of the answer channel into a reasoning block: `tags` = tagged `<think>`/`<thought>`/`◁think▷`/`[THINK]`; `all` = tagged + unmarked heuristics + explicit English `Thinking Process:` sections; `false`/`true` remain compatible; code fences (backtick and `~~~`), inline code, structured Markdown and error notices stay untouched |
| `showTelemetry` | `boolean` | `true` | Controls visibility of the Activity & Telemetry dashboard in the settings card |
| `providerId` | `string` | `undefined` | *(Deprecated)* Legacy exact provider identifier; maintained for backward compatibility |
| `modelId` | `string` | `undefined` | *(Deprecated)* Legacy exact model identifier; maintained for backward compatibility |

### HTTP Management Endpoints

| Method | Endpoint | Access | Description |
|:---|:---|:---|:---|
| `GET` | `/api/dsh-dsml-artifact-guard/stats` | Web UI / Localhost | Retrieves live in-memory telemetry and recent incident history |
| `POST` | `/api/dsh-dsml-artifact-guard/stats` | Loopback & Same-Origin | Resets telemetry counters and clears the recent incident log |
| `GET` | `/api/dsh-dsml-artifact-guard/update` | Web UI / Localhost | Retrieves current version, latest registry version, and update status |
| `POST` | `/api/dsh-dsml-artifact-guard/update` | Loopback & Same-Origin | Triggers in-place package update via DSH CLI |

---

## 🖼️ Visual verification

![DSML Artifact Guard Settings Card](media/visual-verification.png)

The settings card provides real-time status of the guard, metadata-driven settings (quick profiles, salvage/cleaning options, rules badge, dry-run sandbox, diagnostics), live telemetry and one-click in-place updates/rollback. Screenshot captured from the v0.2.37 settings UI (Light theme).

---

## 🧪 Testing

Run the automated test suite:

```bash
npm test
npm run check
```

`npm run check` runs `node --check` over every runtime module and the project lint (empty catches, theme tokens, version sync, client size).

---

## 📄 License

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)

## Monitoring & diagnostics
- `GET /api/dsh-dsml-artifact-guard/metrics` — Prometheus/OpenMetrics text output; `GET /api/dsh-dsml-artifact-guard/health` — side-effect-free health.
- `GET /api/dsh-dsml-artifact-guard/stats/stream` — SSE live telemetry with UI polling fallback.
- Opt-in `POST/GET /api/dsh-dsml-artifact-guard/capture` — anonymized in-memory stream skeletons (max 3, TTL 5 min).
- `npm run bench` — 4 synthetic benchmark profiles; `DSH_LLM_PATH=/path/to/@deepseek-ai/dsh-llm npm test` enables the real core contract suite.
