## [0.2.37] - 2026-12-28

### Fixed
- Full project audit follow-up (#188–#196): sanitizer escapes pre-existing U+E000 before internal seam marking and restores it after tidy (#188); dry-run honors matched `rules` with `matchedBy: 'rule'` and matches `apply()` (#189); `salvageToolCalls` streams safe text immediately with a bounded 64 KiB candidate buffer while preserving fence/inline fail-open (#190); `/capture` masks arbitrary tool-call `id`/`name` as `[id:len]`/`[name:len]` (#191); `deploy.sh verify` checks `/health` and `/metrics` (#195); removed unused `getConfigWarnings` and aligned client warnings with `analyzeConfig` (#196).
- Refreshed `media/visual-verification.png` for the actual 0.2.37 UI and synchronized DESIGN/architecture/deployment/security/testing docs and plans (#192, #193).
- Split sanitizer into `lib/sanitizer.js` (streaming orchestration, 362 lines) and `lib/sanitizer-core.js` (sync pipeline/standalone helpers, 486 lines), keeping both below 600 lines (#194).

### Tests
- Added `test/r7-features.test.js` covering audit fixes #188–#196.

## [0.2.36] - 2026-12-27

### Added
- SSE telemetry stream `/stats/stream` with 250ms throttling, heartbeat, request/dispose cleanup and EventSource UI with visibility pause + polling fallback (#150).
- Prometheus/OpenMetrics `/metrics` endpoint with label escaping and per-type detected counters (#163).
- Opt-in anonymized capture recorder `/capture` with LRU ring (3 skeletons), 500 chunk/128 KiB caps, 5-minute TTL, loopback+CSRF control and `anonymizeChunk` privacy guarantees (#164).
- `scripts/bench.js` + `npm run bench` with 4 profiles; cached fence/inline indexing for O(log R) queries (#151).
- Real `@deepseek-ai/dsh-llm` contract test suite with dynamic resolution and clean skip in isolated CI (#162).

### Fixed
- Tool-call block `arguments` emitted as raw JSON string to match core `ToolCallBlock`; contract test validates it.

### Fixed
- Audit follow-up: benchmark p50 column reports actual p50; SSE refuses subscription/heartbeat if the initial snapshot write already closed the connection.

### Tests
- Added `test/r6-features.test.js` and `test/dsh-core-contract.test.mjs`.

## [0.2.35] - 2026-12-27

### Added
- Updater engine compatibility: `satisfiesDshRange`, host DSH detection, `hostDshVersion`/`latestEnginesDsh`/`engineCompatible` in `/update`, 409 block on incompatible install and disabled UI action (#148).
- Validated rollback: `rollbackVersion` selection, POST `{action:'rollback',targetVersion}`, strict SemVer/registry/older/engine checks under install lock, UI two-step confirm (#158).
- Telemetry `byTarget` LRU (50), `redactTelemetrySamples`, aggregate-only atomic `persistTelemetry` with debounce/flush and Reset cleanup (#141).
- Copy diagnostics snapshot JSON with private-by-default fields and optional provider/model details (#152).

### Fixed
- Audit follow-up: rollback UI stays available when the latest update is engine-incompatible; diagnostics customTokensCount counts active valid tokens; doc size facts synced.

### Tests
- Added `test/r5-features.test.js`.

## [0.2.34] - 2026-12-27

### Added
- `rules` per-provider/model first-match overrides with `resolveEffectiveConfig`, global disabled priority and fail-safe pattern matching (#144).
- Live config validation warnings in UI/JSON plus trusted `GET/HEAD /health` endpoint without network calls (#154).
- Trusted `POST /dry-run` endpoint (64 KiB, `x-dsh-plugin-dryrun`, no telemetry side effects) and collapsible UI sandbox (#143).
- `maxHoldMs` anti-stall flushing in sanitize, reasoning/naked salvage with timer cleanup (#161).

### Fixed
- Audit follow-up: rule token lists normalize comma strings; aborted /dry-run request bodies map to 400 instead of 413; client line-count fact synced.

### Tests
- Added `test/r4-features.test.js`.

## [0.2.33] - 2026-12-27

### Added
- `tokenPresets` built-in literal token sets with user-token priority, validation and 32-token cap (#140).
- `salvageToolCalls` parses valid DSML invokes and `<tool_call>` JSON into native tool-call chunks with strict fail-open and audit mode (#142).
- `excludePurposes` skips requests by `o.purpose` with zero buffering and separates `auxiliarySessions` telemetry (#153).
- `empty-after-sanitize` detection, `emptyResponses` counter and opt-in `suppressEmptyCleanedBlocks` for degenerate text blocks (#149).

### Fixed
- Audit follow-up: empty cleaned text blocks are deferred until stream end when no meaningful block preceded them, so a following reasoning/tool-call block still suppresses the block; doc line-count corrected.

### Tests
- Added `test/r3-features.test.js` (including delayed suppression regression).

## [0.2.32] - 2026-12-27

### Added
- `sanitizeReasoningStream` opt-in cleaning for `reasoning-delta` and `reasoning` blocks with isolated fence/tag state (#145).
- `cleanSpecialMarkers` for the DeepSeek template sentinel family and NUL bytes outside fences/inline code (#146).
- `cleanXmlToolClosers` with per-tag balance for known XML tool tags; HTML remains untouched (#156).
- `tidySeamWhitespace` (default true) local seam-only whitespace normalization (#157).
- `stripAbortedDsml` removes unbalanced DSML tail only on abnormal finish (aborted/error/max-tokens/missing finish) (#147).

### Changed
- Extracted sanitizer into `lib/sanitizer.js`; shared fence helpers in `lib/text-fence.js`; R2 cleaners in `lib/r2-cleaners.js`; `lib/index.js` stays at 233 lines.
- Telemetry events preserve an optional `channel` field and coalescing keys on it.

### Fixed
- Audit follow-up: leading seam newlines are trimmed when an artifact is removed at block start; XML tool regex handles self-closing tags and longer names; channel switches flush the opposite buffer in streaming.

### Tests
- Added `test/r2-features.test.js` covering reasoning-stream isolation, special markers, XML tool closers, seam normalization and aborted DSML.

## [0.2.31] - 2026-12-27

### Added
- `salvageReasoning` granular modes `off` / `tags` / `all` with backward-compatible `false` / `true` parsing; UI select in EN/ZH (#139).
- `customTokens` incomplete-prefix hold across chunk cuts and deterministic broken-prefix cleanup at block/stream end (#139).
- Extended reasoning delimiters: `<thought>`, `◁think▷`, `[THINK]`, with family-matched closers and explicit English `Thinking Process:` / `Chain of Thought:` detection (#155).
- Tilde code fences (`~~~`) across sanitizer, custom token and reasoning salvage; cross-character fences never close each other (#160).
- Duplicate consecutive `<think>` collapse and telemetry burst coalescing with exact counters (#166).

### Changed
- Moved `salvageReasoningChannel` into `lib/reasoning-salvage.js`; `lib/index.js` remains below the 1050-line contract.
- Telemetry recent events now carry `count` and coalesce same-type bursts within 2 seconds.

### Fixed
- Audit follow-up: explicit English `Thinking Process:` blocks split at `Final Answer:` / `Answer:` into reasoning and text blocks through the channel salvage allocator; `activeDelimiter` resets on block start.

### Tests
- Added `test/r1-features.test.js` for modes, token prefix holding, tilde fences, delimiter families, English explicit reasoning, duplicate think and telemetry coalescing.

## [0.2.30] - 2026-12-27

### Compatibility
- DSH `0.4.0-rc.1`: `engines.dsh` and DSH `@deepseek-ai/dsh-*` peer ranges extended with `>=0.4.0-rc.1 <0.5.0-0` while preserving 0.2/0.3 support (#168).
- Verified DSH 0.4 runtime/UI contracts and added semver regression coverage.

## [0.2.29] - 2026-12-26

### Changed
- Declarative metadata-driven settings form refactor in `lib/client.js` (#138): compact text/select/checkbox helpers, preserved DOM ids/htmlFor/theme tokens, line count reduced from 593 to 429 (<510 target).

### Added
- Quick preset profiles in settings card (#165): Conservative, Proxy Strict, Audit Only — update local `draft` only, show unsaved-changes status, require explicit Save Settings.
- ARIA live regions for loading/success/status (`role="status"`, `aria-live="polite"`) and error/rejection/unavailable banners (`role="alert"`, `aria-live="assertive"`) (#159); automated EN/ZH key, placeholder and `tt()` parity tests.

### Tests
- Client locale parity, rendered aria-live roles, and profile-fill/no-auto-save regressions.

## [0.2.28] - 2026-12-24

### Added
- Vendored internal dsh-plugin-kit 0.2.0 into lib/kit/ (no runtime package dependency).
- Standard files and scripts/dsh-plugin-check.mjs; npm run check:self.

# Changelog
## [0.2.27] (2026-12-19)

- DSH 0.3 Desktop (#133): telemetry and updater routes honor the admitted owner Peer from DSH 0.3 WebServer for shell-forwarded requests; legacy guards remain.


All notable changes to the `@goodandready/dsh-dsml-artifact-guard` plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.2.26] - 2026-12-17

### Fixed
- **Tag-aware stream cut**: `safeCutIndex` cuts at the start of an unclosed tag instead of the last `<`, preserving balanced DSML pairs whose opening tag contains `<` in an attribute across the KEEP boundary (#124).
- **Extra DSML closers**: partial clusters now remove separator whitespace together with orphan closers (#125).
- **Quality gates**: `npm run check` validates every `lib/*.js` file via `scripts/check-syntax.js`, requires the current version in every tracked project doc, and ESLint covers `test/**/*.mjs`; the volatile-field test includes `showTelemetry` (#122, #123, #128).
- **Documentation sync**: `DESIGN.md`, `AGENTS.md`, `index.md`, `README.md`/`README.ru.md`/`README.zh.md` (declared `engines.dsh` range) and `CHANGELOG.md` aligned with the 0.2.26 baseline (#122, #126, #127).

### Tests
- Regression tests for the KEEP-boundary tag split, extra-closer whitespace, per-file syntax gate, and version/ESLint coverage.

## [0.2.25] - 2026-12-14

- Fix: `engines.dsh` теперь явно принимает 0.3 prerelease-line; на DSH 0.3.0-rc.2 диапазон больше не отклоняется.

## [0.2.24] - 2026-12-13

- Fix: на 0.3.0-rc.1 проверка доверия больше не отсекает локальные `GET`/`HEAD` без `Sec-Fetch-Site` (curl, systemd-пробы, скрипты): headerless-read с loopback допускается, удалённый вызов по-прежнему отклоняется (Fixes: #117).
- Fix: основной путь доверия использует гейт ядра, который реально есть — `requestRejection` (0.2.x) или `isTrustedRequest` (0.3.x) (Fixes: #117).
- Docs: `docs/design/DESIGN.md` — зафиксированы лимиты `lib/index.js` 1050 и `lib/client.js` 600 с условием пересмотра (Fixes: #118).
- Tests: `test/request-trust-reads.test.mjs`, `test/size-guard.test.mjs`.

## [0.2.23] - 2026-12-09

### Added
- **Unmarked ("naked") reasoning salvage (`lib/naked-reasoning.js`)**: when `salvageReasoning` is enabled on non-Latin conversations (CJK, Cyrillic, Kana, Hangul, Arabic), detects unstructured English internal-monologue blocks leaked into `delta.content` without reasoning tags and moves them to the reasoning channel (`type: 'naked-reasoning'`). Protects genuine replies, Markdown structure, JSON payloads, error banners, short factual answers, auxiliary (`purpose`) requests, and streams with native upstream reasoning deltas (#115).

### Fixed
- **Non-negative, collision-free block indices in `salvageReasoningChannel`**: replaced negative synthetic indices (`-1, -2`)—which caused `AssistantStreamAccumulator` in DSH core to reject chunks—with a monotonic non-negative index allocator that preserves untouched streams verbatim and safely remaps colliding subsequent upstream block indices (#115).

## [0.2.22] - 2026-11-28

### Fixed
- **Request trust validation**: reject hostnames that merely resemble loopback or RFC1918 prefixes, and correctly parse bracketed IPv6 Host headers.
- **Stream sanitization**: preserve multiline inline-code samples and code-fence tails, remove orphan DSML closers after balancing, and exclude cancelled streams from completed-session telemetry.
- **Updater correctness**: recognize the Desktop profile subcommand and compare large numeric SemVer prerelease identifiers without precision loss.

### Additional audit fixes
- **Settings writes**: save all supported fields through the settings form's atomic `mutate()` API, and treat a Host refusal (`false`) as a failed save instead of displaying a success message.
- **Telemetry polling**: ignore stale in-flight reads after a reset and suppress new polls until the reset finishes, preventing old counters from reappearing.
- **Updater timeout handling**: keep the install lock until the child process closes after a timeout; send a force-kill if graceful termination does not finish within the grace period.
- **SemVer core components**: compare major, minor, and patch as exact decimal strings, avoiding precision loss for large numeric components.
- **Reasoning stream boundaries**: retain fragmented `<think ...>` opening tags across larger attributes and empty text deltas instead of flushing them into the visible answer.
- **Markdown code spans and fences**: match inline backtick delimiter lengths and closing fence lengths, preventing tags inside code examples from being moved or stripped.
- **Scope matching**: compare model patterns longer than the safety limit in full instead of silently truncating them and producing false positives.

### Changed
- **Deliberate behavior changes**: extra DSML closers beyond the open-tag balance are now removed (fail-open is narrowed only for unbalanced clusters), and long `modelPattern` values are compared in full as literal substrings. Ported from community PR #3, thanks @free6589.

## [0.2.21] - 2026-11-27

### Added
- **Reasoning Salvage (`salvageReasoning`)**: new schema option (default `false`, also exposed as a checkbox in the settings card) for models that write their thinking into the `content` channel instead of the reasoning channel. When enabled, the leaked think / thinking / reasoning span is moved out of the answer text into a reasoning block, so the visible reply reads clean; code fences and inline code are left untouched (fail-open). Because the answer channel is rewritten, the response's `replayState` is discarded for that turn, so the altered answer is never replayed from the pre-rewrite transcript. Ported from community PR #2, thanks @free6589.

### Fixed
- **Reasoning Salvage hardening**: inline code stays fail-open alongside code fences; a `block-start` without `blockType` is treated as text so no empty text block remains; the telemetry callback no longer uses an empty catch; the test suite runs on Node 20 without module hooks.

## [0.2.20] - 2026-11-26

### Added
- **Custom Literal Token Guard**: added `customTokens` (2–64 characters each, max 32 tokens) to strip user-defined literal artifacts such as `<|im_end|>`, `[TOOL_CALLS]` or `<|eot_id|>` from text streams, keeping code fences and inline code intact via fail-open (#105).
- **ESLint Quality Gate**: `npm run check` now runs ESLint with `no-undef`, `no-unused-vars`, `no-empty` and related correctness rules across `lib`, `scripts` and `test` (#88).
- **Desktop API Base Verification**: `resolveApiUrl` is exported and covered by a behavior test; DESIGN.md documents that DSH Desktop resolves relative `/api/...` URLs against `document.baseURI`, with `__DSH_API_BASE__` as an optional override (#92).

### Fixed
- **DSML Variant Recognition**: `CLOSE_TAG`, `DSML_CLUSTER` and `INCOMPLETE_TAIL` now accept horizontal whitespace inside the markers, the ASCII bar `|`, and the `calls` / `tool-calls` aliases, so the shapes observed in real `deepseek-v4-flash` sessions no longer reach the UI; fail-open, code fences and inline code are unchanged (#108, GitHub mirror #1).

## [0.2.19] - 2026-11-19

### Fixed
- **Production Updater Profile Detection**: restored `dsh web` subcommand mapping, `DSH_PROFILE_DIR` support, `cordis.yml` / `cordis.patch.yml` cwd detection without requiring `package.json`, strict `@deepseek-ai/dsh` CLI entry validation, and a clear error when the target profile directory is missing (#96).
- **Theme Token Regression**: replaced the missing `--dsw-alias-bg-control` and `--dsw-alias-label-on-brand` tokens with `--dsw-alias-bg-field` / `--dsw-alias-bg-layer-2` and `--dsw-alias-label-on-color`, restoring field backgrounds and button text contrast (#97).
- **Style Isolation & Accessibility**: added `data-dsh-plugin` to the injected style tag with ref-counted cleanup, per-instance DOM ids for headers, bodies and fields, and kept the collapsed body in the DOM so `aria-controls` always resolves (#98).
- **Telemetry UI Counters**: display `totalDetected` alongside `totalCleaned`, separate poll errors from reset errors, and clear load errors after a successful refresh (#80).
- **Quality Gates & Packaging**: lint now verifies version sync across docs and rejects theme tokens missing from DSH core; `media/visual-verification.png` is included in the npm package; `engines.node` aligned with the documented Node 20+ requirement (#88, #91).
- **Host Compatibility Metadata**: declared `engines.dsh` and added a Requirements section to the README trio so the market index and users can see the supported host version (#90, #91).

## [0.2.18] - 2026-11-17

### Added
- **UI Error States & Distinct Updater Statuses**: stored `canAutoUpdate` and `latestCheckFailed` in card state; rendered four distinct updater states (`updateAvailable`, `updateAvailableNoAuto`, `upToDate`, `upToDateManual`); added confirmation prompt for "Update Now" and double-click guards preventing multiple parallel installations (#83).
- **Accessibility & Focus-Visible Styles**: added explicit `id` and `htmlFor` association to all form controls; added `aria-controls` and `id` linking card header to body; injected focus-visible outlines derived from theme tokens; added `prefers-reduced-motion` to disable chevron rotation animation (#86).
- **Telemetry Dashboard Controls & Privacy**: added `showTelemetry` schema toggle (default `true`) allowing users to show/hide the telemetry dashboard; added manual "Refresh" button and last-polled timestamp; enabled 15s polling when expanded; updated `en` and `zh` localization dictionaries (#87).
- **Quality Gate & Zero-Dependency Linter**: introduced `bestEffort(label, fn)` helper eliminating empty catch blocks without diagnostics; added `scripts/lint.js` to `npm run check` verifying no empty catches, no hardcoded colors, no prohibited locales, line limits, and version consistency (#88).
- **Release Hygiene & Visual Verification**: added explicit `* text=auto eol=lf` and `*.sh text eol=lf` to `.gitattributes`; preserved `755` executable permissions for shell scripts; generated `media/visual-verification.png` and documented card UI in `README.md` under `## Visual verification`; mirrored image to GitHub (#91).
- **Desktop Scheme Safety & Network Error Handling**: added `resolveApiUrl(path)` checking `window.__DSH_API_BASE__` for safe custom scheme resolution; surfaced network and HTTP error responses directly in UI cards rather than discarding them (#92).

### Fixed
- **Legacy Scope Matching OR-Semantics**: updated `matchesScope` in `lib/index.js` to apply legacy `providerId` / `modelId` matching using OR-semantics when either is set; updated card UI text and added a clear button to remove legacy fields (#85).

## [0.2.17] - 2026-11-17

### Added
- **Packaging Metadata & Optional WebServer**: added `engines` (`>=18.0.0`), `repository`, `homepage`, `bugs`, `keywords` to `package.json`; made `webServer` optional in `lib/index.js` via dynamic registration; removed cyclic imports by hosting `checkRequestMethod` in `lib/request-trust.js`; and added version synchronization tests (#90).
- **Comprehensive Updater DI & Property Fuzzing Tests**: introduced dependency injection (`spawnFn`, `fetchFn`) in updater unit tests covering success, failure, timeout, 4xx/5xx responses; added property-based fuzz tests verifying tag balance invariants across chunk splits (#89).

### Fixed
- **Telemetry Counters Overhaul**: separated `totalDetected` and `totalCleaned` counters in `lib/telemetry.js`; ensured audit mode only increments `totalDetected`; counted `sessionsGuarded` strictly once per stream finish; prevented `think-repair` with `removed: 0` from inflating `totalCleaned` (#80).
- **Mid-Stream DSML Leak Removal & Global Balance Tracking**: stream tokenizer now detects and strips orphan DSML closing tags mid-stream while strictly preserving fail-open guarantees for matching tags, code fences, and inline code across multiple blocks (#81).
- **Hardened Reasoning Cleaner**: strict `THINK_TOKEN` matching prevents false positives on natural prose expressions (e.g. `<think about it>`); preserved balanced `<think>...</think>` tags; deferred unclosed `<think>` auto-close to stream finish rather than intermediate `block-end` (#82).
- **Mutating Route Loopback Enforcement**: mutating `POST /update` route strictly requires loopback address (`127.0.0.1` / `::1`) even when core connection auth is present; logs update attempts to `ctx.logger`; `deploy.sh` pipes auth token via `curl -K -` (#84).
- **Model Pattern RegExp Caching & Length Capping**: cached compiled RegExp for `modelPattern` in `matchesScope`; capped pattern length to 128 characters with graceful substring fallback to prevent catastrophic backtracking (#93).

## [0.2.16] - 2026-11-12

### Added
- **Project Governance & Deploy Layer**: added `AGENTS.md`, `index.md`, `deploy.sh`, and `.gitattributes` (`export-ignore`), removed `AGENTS.md` from `.gitignore`, and kept `scripts/publish-github.sh` excluding internal workflow/docs files (#75).
- **Unified Request Trust Module**: extracted `lib/request-trust.js` (`isTrustedRequest`, `isLoopback`, `isPrivateLan`, `getConnection`) shared across `/stats` and `/update` endpoints (#76).

### Fixed
- **Updater Auth & GET/POST Hardening**: secured `GET`/`HEAD`/`POST /api/dsh-dsml-artifact-guard/update` through `isTrustedRequest` with DSH `connection.requestRejection` verification, fail-closed loopback/LAN fallback, and case-insensitive `Origin`/`Host` validation (#76).
- **Streaming Orphan `</think>` & Reasoning Block Guard**: tracked `<think>` nesting depth during delta emission so orphan `</think>` tags are stripped even on responses exceeding the `KEEP = 96` sliding window, synchronized `block-end` text, guarded `block-end` against touching `reasoning` blocks, removed `.test()` calls on `/g` regexes, deduplicated tail sanitization via `sanitizeTailArtifacts`, and preserved `removed: 0` in `recordArtifact` for `think-repair` (#77).
- **Client Version Sync, Loading Label & UX Polish**: updated `FALLBACK_VERSION` in `lib/client.js` to match `package.json` (`0.2.16`), added distinct `loading` i18n text instead of showing `Saving…`, fixed `{ updated: false }` updater notice and telemetry reset error feedback, added `role="button"`/`aria-expanded` keyboard navigation on the card header, cleaned up save timers on unmount, and compacted `lib/client.js` below 600 lines (#78).

## [0.2.15] - 2026-11-10

### Fixed
- **DSH Stream Block-End Sanitization**: in `lib/index.js`, sanitize trailing DSML protocol tags and reasoning artifacts on `block-end` chunks for text blocks, and sanitize `block.text` inside the `block-end` payload so DSH kernel persists and renders clean text (#71).
- **Repository Package Lock**: removed `package-lock.json` from `.gitignore` and committed `package-lock.json` to ensure deterministic builds and clean `npm ci && npm test` runs from a fresh clone (#72).
- **Telemetry Host & Auth Validation**: in `lib/telemetry.js`, implemented `isTrustedTelemetryRequest` verifying DSH core connection authentication (`connection.requestRejection`) and validating Host, Origin, and Loopback/LAN headers (rejecting external hosts and DNS rebinding with 403) (#73).

## [0.2.14] - 2026-11-05

### Added
- **Live Intercept Telemetry & Stats**: in `lib/telemetry.js`, implemented in-memory telemetry gathering `totalCleaned`, `sessionsGuarded`, `lastCleanedAt`, `lastModel`, `lastProvider`, and an in-memory ring buffer of recent incidents (#68).
- **Telemetry Web Endpoint**: mounted `/api/dsh-dsml-artifact-guard/stats` (GET for telemetry payload, POST with loopback/same-origin validation to reset counters) (#68).
- **Settings Card Telemetry Dashboard**: in `lib/client.js`, added a responsive telemetry block displaying live counters, a reset button, and an expandable recent incidents log (#68).
- **Reasoning Think Artifact Cleaning**: in `lib/index.js`, added `cleanThinkArtifacts` configuration option to strip orphan `</think>` tags, trailing reasoning markers (`<｜end of sentence｜>`, `<｜thought｜>`), and auto-heal unclosed reasoning blocks at stream finish (#69).
- **Incomplete Trailing DSML Sanitization**: in `lib/index.js`, added detection and stripping of incomplete trailing DSML closing tag tokens (`</｜DSML｜...`) at stream finish when balanced tags precede it (#69).

## [0.2.13] - 2026-10-21

### Fixed
- **Desktop Profile Auto-Detection**: in `lib/updater.js`, updated `runtime()` to detect profile from `process.cwd()` when `cordis.yml` or `cordis.patch.yml` exists, properly resolving the `desktop` profile in DSH Desktop without requiring `DSH_PROFILE_DIR` (#66).
- **DSH Desktop Origin Trust**: in `lib/updater.js`, updated `isTrustedUpdateRequest()` to accept loopback requests from Electron UI origin `dsh-app://app` (#66).

## [0.2.12] - 2026-10-15

### Fixed
- **Settings Form Entry ID Query**: in `lib/client.js` `PluginCard`, changed `_ctx.configForms.get(...)` to query strictly `ROW_ID` (`'dsh-dsml-artifact-guard'`), removing fallback to package name `NS` (`'@goodandready/dsh-dsml-artifact-guard'`) (#64).
- **Settings Scope Binding**: bound `_ctx.settingsScope` using `namespace: ROW_ID`, fixing settings form read failure and resolving `dshmarket` verifier warning for unserved config namespaces (#64).

## [0.2.11] - 2026-10-15

### Fixed
- **Settings Policy Owner Attribution**: passed `ctx.fiber` as the owner argument to `ctx.settings.configure({ auto: false }, ctx.fiber)`, ensuring settings policy correctly attributes to the plugin fiber and suppresses generic duplicate form generation (#62).
- **Live Configuration Updates via Volatile Event**: subscribed to `loader/volatile-update` in `apply()`, allowing live settings mutations saved in the Web UI card to take effect in place without requiring a server restart (#62).

## [0.2.10] - 2026-10-07

### Removed
- **Dead `settings.register` Fallback**: removed dead legacy registration path in `apply()` and eliminated potential un-unwrapped volatile box leak on host settings delivery (#54, #55, #59).
- **Dead `settings.plugin.item` Slot**: removed dead slot registration in client bundle, routing exclusively through active `plugins.row.config` and `plugins.item` seats (#59).

### Optimized
- **Single-Pass Config Unwrapping**: optimized `unwrapConfig` error fallback to evaluate raw plain config in a single pass instead of three recursive walks (#56).

## [0.2.9] - 2026-10-07

### Fixed
- **Safe Locale Extraction**: safely extracted active language string from `LocaleSnapshot` object (`snap?.active`), resolving fatal `TypeError: rawLang.startsWith is not a function` on settings card render (#50, #57).
- **Locale Dictionary Isolation**: removed embedded `ru` dictionary from the plugin bundle to avoid `(namespace, 'ru')` collision in DSH core with `dsh-russian-lang` (#58).
- **Fallback Translator Binding**: bound fallback translator to `ctx.locale.bind(NS)` inside `PluginCard` for clean localization rendering.

## [0.2.8] - 2026-09-26

### Added
- **Global Model Regex Scoping**: replaced rigid single `providerId`/`modelId` requirements with universal case-insensitive `modelPattern` RegExp (default `deepseek`), automatically protecting all DeepSeek models across all providers (#48).
- **Whitelist Provider Filtering**: added optional `providers` array parameter to restrict protection to specified provider IDs while allowing empty array to guard all providers (#48).
- **Backward-Compatible Legacy Scope**: added automatic backward compatibility for existing user configs with legacy `providerId`/`modelId`, displaying an informational notice and clean action in the settings card (#48).
- **De-identified Defaults**: removed proprietary `opencode-go` default from public package distribution (#48).

## [0.2.7] - 2026-09-25

### Fixed
- **Client Locale Lifecycle**: bound client locale registration lifecycle via `ctx.effect` to ensure clean unregistration on HMR and card reload (#44).
- **DSH 0.1.7 SettingsForms Discovery**: marked each user-editable schema field volatile and registered fiber-attributed settings policy with `auto: false` (#17).

## [0.2.6] - 2026-09-24

### Fixed
- **Deep Audit Resolution**: removed nonexistent `ctx.locale.get()` calls in favor of injected `props.t` with `ctx.locale.bind(NS)` fallback (#36).
- **Arbitrary Tag Length Buffer Scanning**: upgraded stream buffer scanning to delimiter-based boundary tracking supporting DSML tags of arbitrary length without buffer truncation (#37).
- **LAN Same-Origin Security**: allowed same-origin update requests from LAN/reverse-proxy UIs while enforcing strict Host/Origin match and loopback origin security (#38).
- **Request Method Verification Integration**: integrated `checkRequestMethod` helper into updater POST handler, eliminating dead export (#39).