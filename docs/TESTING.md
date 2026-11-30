# Проверка 2.0.4

1. `npm run build` и `python build.py` — пересборка `extension/content.js`, `extension/observer.js`, `extension/version.js`, синхронизация версий в `manifest.json` и `panel.html`.
2. `node scripts/audit-runtime.mjs` — статическая проверка 28 JS-файлов в `extension/` (CSP, `sidePanel` + `storage`, `app.weavy.ai` + `www.cbr.ru`, локальность импортов, отсутствие `eval`/`Function`/нативного исполнения).
3. `npm test` — **294 / 294** модульных и DOM-тестов на синтетических данных (включая `report-analytics.test.js`, `command-palette.test.js`, `estimator.test.js`, `controls-and-settings.test.js` с проверкой `floatingPosition` до `420 px` и жёстким зажимом на `320×600`, `worker.test.js`, `content.test.js`, `package.test.js` и `panel.test.js`).
4. `npm run test:reference` — **10 / 10** исходных тестовых наборов анализатора и ценовых правил.
5. Живой прогон в headless Chrome CDP на локальном предпросмотре `scripts/preview-server.mjs`:
   - `320×568` (dark/light), `390×600` (dark/light), `460×800`, `800×600` (dark/light), `1440×900` (dark/light) и `320×600 ?font=36` по всем 4 вкладкам (`Отчёт`, `Тарифы моделей`, `Настройки`, `Данные`): `0` ошибок консоли и сетевых 404 (включая обработку `/favicon.ico`), `0 px` горизонтального переполнения (`docScrollW === docClientW`, `bodyScrollW === bodyClientW`), `0` выходящих за пределы экрана элементов.
   - Цветовой поповер (`.color-popover`) открывается без вертикальной полосы прокрутки на `460×800` (`clientHeight === scrollHeight === 333 px`) и укладывается внутри `390×600` и `320×600`; горячая клавиша `/` переводит фокус и в поиск цен на вкладке `Данные` (`priceSearch`).
6. `npm run package` (`python3 scripts/package.py`) — сборка детерминированного архива `downloads/WEAVY-CREDITS-2.0.4.zip` (`3c1c2ab8d188d66343587b63ac281b290bf1f1e7d31377feb87da7e4a386433c`) с проверкой `PACKAGE-CONTENTS.sha256` и записью хеша в `downloads/SHA256SUMS`.
7. Синхронизация локальных артефактов в `D:\YandexDisk\GitHub\Weavy_Credits\` (`extension/`, `WEAVY-CREDITS-2.0.4.zip`, `SHA256SUMS`).

**Граница проверки:** тестовые и предпросмотровые данные синтетические; авторизованный биллинг живого аккаунта `app.weavy.ai` локально не опрашивался; сканирование Microsoft Defender выполняется в Windows-задаче GitHub Actions после публикации коммита.
