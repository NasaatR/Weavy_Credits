# Проверка 2.0.1

1. `npm run build` и `python build.py` — пересборка `extension/content.js`, `extension/observer.js`, `extension/version.js`, синхронизация версий в `manifest.json` и `panel.html`.
2. `node scripts/audit-runtime.mjs` — статическая проверка 27 JS-файлов в `extension/` (CSP, `sidePanel` + `storage`, `app.weavy.ai` + `www.cbr.ru`, локальность импортов, отсутствие `eval`/`Function`/нативного исполнения).
3. `npm test` — **285 / 285** модульных и DOM-тестов на синтетических данных (включая жизненный цикл MV3 `fxLastAttempt` в `chrome.storage.session`, очистку интервалов по `pagehide`, дедупликацию `Enter`/`blur`, блокировку случайного `wheel` на числовых полях, очистку отсоединяемых поповеров и независимые от раскладки сочетания `KeyboardEvent.code` на русской раскладке).
4. `npm run test:reference` — **10 / 10** исходных тестовых наборов анализатора и ценовых правил.
5. Живой прогон в headless Chrome CDP (`http://127.0.0.1:18765`):
   - `420×760` (тёмная тема), `320×600` (светлая тема, `?theme=light&width=320`), `320×600` с `?font=22` и `?font=36` по всем 4 вкладкам (`Отчёт`, `Тарифы моделей`, `Настройки`, `Данные`): `0` ошибок консоли и исключений, `body.scrollWidth <= clientWidth` и `documentElement.scrollWidth <= clientWidth` (`0 px` переполнения на всех вкладках), `>= 3.27:1` контраст рамок контролов в светлой теме, `0` интерактивных элементов меньше `24×24 px`, динамический `scroll-padding-top` под липкими панелями (`119–522 px`).
   - Вызов палитры команд в русской раскладке (`key: 'л', code: 'KeyK', ctrlKey: true`), цветовой поповер в границах `320×600` (`left: 25, right: 297, top: 259, bottom: 594`, высота слайдеров `24 px`), возврат фокуса по `Escape`.
6. `npm run package` (`python3 scripts/package.py`) — сборка детерминированного архива `downloads/WEAVY-CREDITS-2.0.1.zip` (`6a03eefd8d500a65dfcecc6c8a31d82b572bddd1a4768a82640e0d90bd338695`) с проверкой `PACKAGE-CONTENTS.sha256` и записью хеша в `downloads/SHA256SUMS`.

**Граница проверки:** тестовые и предпросмотровые данные синтетические; авторизованный биллинг живого аккаунта `app.weavy.ai` локально не опрашивался; сканирование Microsoft Defender выполняется в Windows-задаче GitHub Actions после публикации коммита. Локальная папка `D:\YandexDisk\GitHub\Weavy_Credits` не используется / отсутствует.
