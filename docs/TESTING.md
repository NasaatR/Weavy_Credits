# Проверка 2.0.2

1. `npm run build` и `python build.py` — пересборка `extension/content.js`, `extension/observer.js`, `extension/version.js`, синхронизация версий в `manifest.json` и `panel.html`.
2. `node scripts/audit-runtime.mjs` — статическая проверка 27 JS-файлов в `extension/` (CSP, `sidePanel` + `storage`, `app.weavy.ai` + `www.cbr.ru`, локальность импортов, отсутствие `eval`/`Function`/нативного исполнения).
3. `npm test` — **288 / 288** модульных и DOM-тестов на синтетических данных (включая паузу фонового опроса при `document.hidden`, снятие слушателей по `pagehide`, возврат фокуса после отсоединения триггера палитры команд и валидацию отрицательных валютных полей без перезаписи настроек).
4. `npm run test:reference` — **10 / 10** исходных тестовых наборов анализатора и ценовых правил.
5. Живой прогон в headless Chrome CDP (`http://127.0.0.1:18777`):
   - `420×760` (тёмная тема), `320×600` (светлая тема, `?theme=light&width=320`), `320×600` с `?font=22` и `?font=36` по всем 4 вкладкам (`Отчёт`, `Тарифы моделей`, `Настройки`, `Данные`): `0` ошибок консоли и исключений, `body.scrollWidth <= clientWidth` и `documentElement.scrollWidth <= clientWidth` (`0 px` переполнения на всех вкладках), `0` нарушений контраста текста и границ контролов, `0` пропущенных доступных имён, размер `input[role="switch"]` равен `40×24 px` (`>= 24×24 px`).
   - Вызов палитры команд в русской раскладке (`key: 'л', code: 'KeyK', ctrlKey: true`) и выполнение перерисовки темы без потери фокуса на `document.body`; применение снимка настроек с возвратом фокуса на активную вкладку; цветовой поповер в границах `320×600` (`left: 25, right: 297, top: 259, bottom: 593`) и возврат фокуса по `Escape`.
6. `npm run package` (`python3 scripts/package.py`) — сборка детерминированного архива `downloads/WEAVY-CREDITS-2.0.2.zip` (`304bb0fbe7a78cd50b93400640ae8db07e0d86b8150f183e652a57e6514f5953`) с проверкой `PACKAGE-CONTENTS.sha256` и записью хеша в `downloads/SHA256SUMS`.

**Граница проверки:** тестовые и предпросмотровые данные синтетические; авторизованный биллинг живого аккаунта `app.weavy.ai` локально не опрашивался; сканирование Microsoft Defender выполняется в Windows-задаче GitHub Actions после публикации коммита. Локальная папка `D:\YandexDisk\GitHub\Weavy_Credits` не используется / отсутствует.
