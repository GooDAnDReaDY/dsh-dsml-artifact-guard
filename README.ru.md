# 📦 @goodandready/dsh-dsml-artifact-guard

<div align="center">

<h3>Предохранитель и потоковый очиститель от артефактов закрывающих тегов DSML и reasoning-разметки в DeepSeek Harness</h3>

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
      ⭐ <strong>Если вам нравится этот плагин, поставьте ему звезду на GitHub</strong> — это покажет мне, что плагин вам полезен, и будет мотивировать меня развивать его дальше.
      <br><br>
      🐛 <strong>Если вы нашли баг или хотите предложить новый функционал</strong>, создайте issue на GitHub на любом языке — я рассмотрю ваше предложение и реализую полезные идеи в одной из следующих версий плагина.
    </td>
  </tr>
</table>

</div>

---

## ⚡ Назначение и решаемая проблема

При взаимодействии с некоторыми сторонними провайдерами моделей или прокси-шлюзами служебные теги протокола вызова инструментов DSML (DeepSeek Markup Language) могут просачиваться в видимый текстовый поток ассистента. В конце ответов пользователи нередко наблюдают протокольный мусор вида:

```text
Готово. Все тесты успешно пройдены.
</｜DSML｜parameter> </｜DSML｜invoke> </｜DSML｜tool_calls>
```

Матчер допускает горизонтальные пробелы внутри тега, алиасы `calls` / `tool-calls` и ASCII-бар `|`, поэтому варианты, которые выдаёт то же семейство моделей, тоже очищаются.

Кроме того, reasoning-модели (например, DeepSeek-R1 / V3) или обрывы сетевых сессий могут оставлять сиротливые теги `</think>`, концевые маркеры (`<｜end of sentence｜>`) или незакрытые блоки размышлений, ломающие вёрстку Markdown.

**`@goodandready/dsh-dsml-artifact-guard`** — легковесный плагин времени выполнения для DeepSeek Harness, перехватывающий и удаляющий эти паразитные терминальные артефакты в реальном времени до того, как текст попадёт в интерфейс:

1. **Строго синхронный контракт хука**: в среде Cordis обработчик события `llm/stream` возвращает `AsyncIterable` синхронно без Promise-обёрток.
2. **Буферизация фрагментированного хвоста**: скользящее окно размером 96 байт захватывает закрывающие теги, даже если они разрезаны между сетевыми чанками.
3. **Очистка неполных префиксов тегов при обрыве связи**: при получении сигнала `finish` срезает оборванные терминальные остатки (`</｜DSML｜...`).
4. **Защита от reasoning-артефактов (`cleanThinkArtifacts`)**: очищает сиротливые `</think>`, терминальные спецтокены шлюзов и закрывает аварийно оборванные `<think>`.
5. **Перенос рассуждений (`salvageReasoning`)**: режимы `off` (по умолчанию), `tags` (тегированные `<think>`, `<thought>`, `◁think▷`, `[THINK]`) и `all` (плюс голые рассуждения и явные секции `Thinking Process:`); утёкшие рассуждения переносятся в reasoning-блок, code fence (```` ``` ```` и `~~~`) и inline code не затрагиваются. Boolean `false`/`true` сохранены для совместимости.
6. **Fail-Open баланс тегов**: парные DSML/think-примеры сохраняются; закрывающие сверх open-баланса удаляются как сиротские артефакты.
7. **Панель телеметрии и статистики в UI**: отображение числа защищённых сессий, срезанных тегов, времени последней активности и журнала недавних перехватов с кнопкой сброса.

---

## 📦 Установка

Установка через CLI DeepSeek Harness:

```bash
dsh plugin --profile web add @goodandready/dsh-dsml-artifact-guard
```

Перезапустите экземпляр DeepSeek Harness.

---

## ✅ Требования

- Node.js 20 или новее.
- DeepSeek Harness `>=0.1.7 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0` с синхронным хуком `llm/stream` и поддержкой SettingsForms.

---

## ⚙️ Конфигурация (`settings.yaml`)

Настройка параметров в `settings.yaml` или через веб-панель управления:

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

### Таблица параметров конфигурации

| Параметр | Тип | По умолчанию | Описание |
|:---|:---|:---|:---|
| `mode` | `string` | `"sanitize"` | Режим работы: `"sanitize"` (удалять теги), `"audit"` (только логировать) или `"disabled"` |
| `modelPattern` | `string` | `"deepseek"` | Case-insensitive регулярное выражение для фильтрации моделей (например, `deepseek`, `deepseek-v4.*`); паттерны длиннее 128 символов сравниваются целиком как литеральные подстроки |
| `providers` | `string[]` | `[]` | Список разрешённых ID провайдеров. Если пуст — фильтруются все провайдеры |
| `customTokens` | `string[]` | `[]` | Дополнительные литеральные маркеры, удаляемые вне code fence и inline code (2–64 символа, максимум 32 шт.), например `<|im_end|>`, `[TOOL_CALLS]`, `<|eot_id|>` |
| `tokenPresets` | `string[]` | `[]` | Встроенные пресеты (`qwen-chatml`, `llama3`, `mistral`, `gemma`, `glm`, `harmony`); неизвестные игнорируются, пользовательские токены приоритетны, максимум 32 |
| `salvageToolCalls` | `boolean` | `false` | Конвертирует валидные утёкшие DSML invoke и `<tool_call>` JSON в нативные tool-call блоки; битые/оборванные/больше 64KiB/в fence остаются текстом |
| `excludePurposes` | `string[]` | `[]` | Пропуск запросов с указанным `o.purpose` (например compaction, session-title) без буферизации; учитываются как auxiliarySessions |
| `rules` | `object[]` | `[]` | First-match overrides по provider/model (`mode`, `cleanThinkArtifacts`, `salvageReasoning`, токены); глобальный disabled всегда приоритетен |
| `maxHoldMs` | `number` | `0` | Anti-stall: безопасный сброс удержанного текста по таймауту молчания (0 отключает) |
| `redactTelemetrySamples` | `boolean` | `false` | Заменять текст recent-сэмплов на `[redacted len=N]` |
| `persistTelemetry` | `boolean` | `false` | Атомарно сохранять агрегаты телеметрии (без recent-сэмплов) в профиле DSH |
| `suppressEmptyCleanedBlocks` | `boolean` | `false` | Подавлять text-блок, ставший пустым после очистки, при наличии reasoning/tool-call блоков |
| `cleanThinkArtifacts` | `boolean` | `false` | Очистка сиротливых `</think>`, концевых маркеров reasoning и починка незакрытых блоков |
| `sanitizeReasoningStream` | `boolean` | `false` | Дополнительно очищать `reasoning-delta` и `reasoning` block-end с изолированным состоянием fence/тегов |
| `cleanSpecialMarkers` | `boolean` | `false` | Удалять шаблонные маркеры DeepSeek (`<｜begin▁of▁sentence｜>`, `<｜User｜>`, tool-маркеры) и NUL вне fence/inline |
| `cleanXmlToolClosers` | `boolean` | `false` | Удалять сиротские XML tool-закрывашки (`</tool_call>`, `</invoke>`, `</parameter>`), сохраняя парные примеры и HTML |
| `tidySeamWhitespace` | `boolean` | `true` | Нормализовать пробелы/пустые строки только на швах удалённых артефактов; остальной текст не менять |
| `stripAbortedDsml` | `boolean` | `false` | При аварийном завершении (aborted/error/max-tokens) удалять незакрытый DSML-хвост вне fence/inline |
| `salvageReasoning` | `boolean \| 'off' \| 'tags' \| 'all'` | `false` (`off`) | Переносит утёкшие рассуждения из канала ответа в reasoning-блок: `tags` — только тегированные `<think>`/`<thought>`/`◁think▷`/`[THINK]`; `all` — теги + голые эвристики + явные английские секции `Thinking Process:`; `false`/`true` сохранены для совместимости; code fence (backtick и `~~~`), inline code, Markdown и ошибки не затрагиваются |
| `showTelemetry` | `boolean` | `true` | Отображение дашборда Activity & Telemetry в карточке настроек |
| `providerId` | `string` | `undefined` | *(Устарело)* Идентификатор целевого провайдера; сохранено для обратной совместимости |
| `modelId` | `string` | `undefined` | *(Устарело)* Идентификатор целевой модели; сохранено для обратной совместимости |

### HTTP-эндпоинты управления

| Метод | Эндпоинт | Доступ | Назначение |
|:---|:---|:---|:---|
| `GET` | `/api/dsh-dsml-artifact-guard/stats` | Web UI / Localhost | Возвращает live-телеметрию и последние перехваченные инциденты |
| `POST` | `/api/dsh-dsml-artifact-guard/stats` | Loopback & Same-Origin | Сбрасывает счётчики телеметрии и очищает журнал инцидентов |
| `GET` | `/api/dsh-dsml-artifact-guard/update` | Web UI / Localhost | Получение статуса версии и проверки обновлений |
| `POST` | `/api/dsh-dsml-artifact-guard/update` | Loopback & Same-Origin | Запуск автоматического обновления пакета через DSH CLI |

---

## 🖼️ Визуальная верификация

![DSML Artifact Guard Settings Card](media/visual-verification.png)

Карточка настроек отображает текущий статус защиты, выбор режима, живой дашборд телеметрии с историей инцидентов, доступные элементы управления и автообновление в один клик.

---

## 🧪 Тестирование

Запуск автоматических тестов:

```bash
npm test
npm run check
```

---

## 📄 Лицензия

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)

## Мониторинг и диагностика
- `GET /api/dsh-dsml-artifact-guard/metrics` — формат Prometheus/OpenMetrics; `GET /api/dsh-dsml-artifact-guard/health` — health без внешних запросов.
- `GET /api/dsh-dsml-artifact-guard/stats/stream` — SSE-поток телеметрии с fallback на polling в UI.
- Opt-in `POST/GET /api/dsh-dsml-artifact-guard/capture` — анонимизированные скелеты стримов в памяти (до 3, TTL 5 минут).
- `npm run bench` — 4 синтетических профиля; `DSH_LLM_PATH=/path/to/@deepseek-ai/dsh-llm npm test` включает контрактный тест с реальным ядром.
