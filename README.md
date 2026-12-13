# WEAVY CREDITS

[![CI](https://github.com/NasaatR/Weavy_Credits/actions/workflows/check.yml/badge.svg)](https://github.com/NasaatR/Weavy_Credits/actions/workflows/check.yml)
![Release v2.3.1](https://img.shields.io/badge/release-v2.3.1-181818?style=flat-square&labelColor=353535)
![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-181818?style=flat-square&labelColor=353535)
![RU / EN settings](https://img.shields.io/badge/settings-RU%20%2F%20EN-181818?style=flat-square&labelColor=353535)

[Русская документация](README.ru.md) · [Testing notes](docs/TESTING.md) · [Pricing sources](docs/PRICING-RESEARCH.md) · [Data format](docs/DATA-FORMAT.md)

Chrome Manifest V3 extension for tracking and estimating credit usage from saved Weavy (`app.weavy.ai`) generations. Confirmed debits/refunds and catalog estimates have separate audit entries. The main UI displays one midpoint estimate while unpriced runs remain explicitly uncounted. Reports are in Russian. Settings support Russian and English.

---

## What changed in 2.3.1

Fixed Chrome MV3 toolbar popup clipping (`AutoResize` deadlock) when Chromium bootstraps a popup at `25×25` or `100×100`: added a synchronous frame-0 `<style>` in `popup.html` with fixed `374px` intrinsic width (`--popup-w`), removed `min(374px,100%)` and `100dvh` from `popup.css`, deferred narrow/short viewport clamping in `popup.js` (`syncPopupBounds()` after `160ms` on `chrome-extension:`), and added a live Chromium Playwright regression test (`scripts/test-popup-autoresize.py`, wired into `tests/popup-autoresize.test.js`).

## What changed in 2.3.0

Set a credit cap for an individual project in the report. Caps cover its full saved history. Green indicates spending below the warning threshold. Amber flags proximity to the cap, uncertain coverage or an upper estimate reaching the cap. Red indicates the cap was reached or exceeded. Selection caps remain separate from per-project caps.

History compares the last 7 or 30 local calendar days to the preceding window of the same length. The 30-day view uses six five-day intervals. Gaps remain distinct from confirmed zeroes.

Switch settings between Russian and English. Review changes before applying a settings snapshot. The ledger stays local. Pitch files show priced coverage, spending shares, average cost per priced run and currency bounds.

## Scopes and exports

Select a project in the popup. **История** shows saved history, **Сессия** shows new dated runs across tabs and **Вкладка** isolates the source tab. The first tab to observe a qualifying run gets the cost. The initiating tab may be different. Open **Расход по проектам и вкладкам** in the report to see project subtotals and closed tabs. A browser restart or extension reload clears these assignments while retaining history.

The SVG defaults to seven local calendar days in history or seven equal intervals ending now in session views. Focus it and use the arrow keys to inspect costs. A gap means there is no recorded price for that interval. A confirmed zero has a point on the baseline.

**Смета по моделям** saves Markdown, CSV or JSON in one click. Use the report for the chosen projects, scope and period, or the pre-flight calculator for a plan. The exports contain model groups, confirmed net charges, estimate ranges, unpriced counts and independently rounded USD and RUB totals at the displayed rates. Free text and identifiers stay out. Unrecognized names receive local numbered labels. The separate **CSV с ID** and backups are internal files.

## Daily pace and forecast

Click the toolbar icon to check today's spend, see the last seven days, switch files, copy a summary or open **Весь отчёт**. The report keeps the full history, model corrections, budget and estimator. Drag the dock by its handle or focus it and use the arrow keys. Hold Shift for one-pixel adjustments.

Daily pace divides the last seven local calendar days of priced activity by seven, including today. The cost per run uses priced runs only. The remaining-days forecast requires a budget, at least two days with priced runs and positive pace. Unpriced, undated or future runs and a high estimate crossing the limit suppress the forecast. Missing history can make the estimate optimistic.

## Download and install

Version **2.3.1**, Chrome **116+**. **[Download the ready-to-load ZIP](downloads/WEAVY-CREDITS-2.3.1.zip)** (`SHA256SUMS` verified in `downloads/`). The archive contains **`WEAVY-CREDITS-2.3.1/extension/`**, `INSTALL.txt`, `THIRD_PARTY_NOTICES.md`, and `PACKAGE-CONTENTS.sha256` (unpacked developer extension, not Chrome Web Store signed; no build tools required to install).

1. Extract the archive completely.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Select the extracted **`WEAVY-CREDITS-2.3.1/extension`** directory, reload an open `https://app.weavy.ai/` project, and open its saved history.
4. Click the toolbar icon and choose **Весь отчёт**. Unpriced models expose an inline searchable picker directly under the total; selecting a model applies immediately for equivalent names or as a node/run exception.

**Updating:** back up data in Settings, replace all files in the existing **`extension`** directory, click **Reload** in `chrome://extensions`, and reload open Weavy tabs. Keep the installed extension directory to preserve local history.

---

## Key features

- **Light, Dark and System** use neutral gray throughout the toolbar, full report and dock. System follows the operating system. Imported colors and custom presets are converted by luminance. Motion respects reduced-motion preferences.
- **Report Quick-Filter Chips, Today/7d Pace & Daily Breakdown:** One-click time-window (`Всё время`, `Сегодня`, `7 дн.`, `30 дн.`) and status (`Все`, `Уточнить`, `Списания`, `По тарифу`, `Диапазоны`) filter chips, Hero Today/7-day pace toggles, and a per-day spend breakdown inside *Подробнее о расчёте* (without inventing timestamps for undated records or hiding full-project budget alerts).
- **Command Palette (`Ctrl+K` / `Cmd+K` / `?`):** Layout-independent (`KeyboardEvent.code`) monochrome palette — works even on Russian keyboard layouts — to switch tabs, toggle theme or floating Weavy dock, filter report time windows, apply dock presets, jump to loaded project files, load estimator templates, or copy summaries/audits.
- **Pre-flight estimator, templates & budget guardrail:** Collapse-ready **Калькулятор сметы до запуска** in *Тарифы моделей* features live model filtering, active-project model chips, one-click workflow templates (plus custom templates in `settings.estimatorTemplates`), `−`/`+` batch steppers, session draft persistence, and a live **Budget Impact Guardrail** (`current% → projected%`).
- **Sliders, unbounded inputs & double-click reset:** Visual settings (`fontSize`, `panelScale`, `budgetAlertPercent`, dock geometry, background dot grid) pair sliders with exact decimal inputs supporting out-of-rail values, `wheel` accidental-scroll blocking, `Enter`/`blur` commit deduplication, `Escape` draft revert, and double-click slider reset (`touch-action: manipulation`, plus `↺` button parity).
- **Compact themed color editor (`HEX` / `RGB` / `HSL` / `OKLCH`):** Swatch button + editable multi-format field + reset button opening a viewport-clamped `R=G=B` popover (fitting cleanly without scrollbars when space allows) with `Tab` focus trap, neutral/contrast cues, arrow-key swatch grid, and `Escape` focus return.

---

## Settings snapshot copy/paste & default promotion

Use **Снимок и масштаб** in the popup or **Настройки** in the panel. Snapshots omit custom titles, project data and coordinates. A conflicting edit in another window requires a fresh preview.

| Action | Behavior |
| --- | --- |
| **Копировать настройки / Копировать оформление** | Copies an allowlisted JSON snapshot (`schemaVersion: 1`, `product: "weavy-credits"`, explicit `0`/`false`, units & save state) with modal + download fallback if clipboard access is blocked. |
| **Вставить / импорт** | Validates pasted JSON or `.json` files and shows a line-by-line `old → new` diff before applying. |
| **Обновить указанные** (*Merge*) | Applies only the keys present in the snapshot while keeping your active theme and remaining settings intact. |
| **Заменить все** (*Replace*) | Resets unspecified portable keys to defaults. A missing personal title keeps the local title. |
| **Сделать по умолчанию / Сохранить как пресет** | Promotes imported or current settings (including flushed pending edits) into **Мои по умолчанию** or saves a reusable dock appearance preset. |

---

## Keyboard shortcuts

Shortcuts use physical `KeyboardEvent.code`, so `Ctrl+K`, `/`, `?`, and `1`–`4` work regardless of active EN/RU keyboard layout.

| Shortcut | Action |
| --- | --- |
| Report or popup `H` / `E` / `W` | History, browser session, source tab |
| `M` / `X` / `J` | Download model breakdown as Markdown, CSV or JSON for the visible report or open plan |
| Popup `P` | Open quick settings, snapshot and dock scale |
| Settings `P` / `I` | Copy settings or preview an import |
| Focused slider `Delete` | Reset to the current default, also available by double-click |
| Popup `R` / `S` / `C` / `D` / `T` | Open report / settings, copy summary, toggle dock, cycle theme |
| `Ctrl+K` / `Cmd+K` / `?` | Open Command Palette & shortcut hints |
| `1`–`4` or `Alt+1`–`Alt+4` | Switch views (*Отчёт*, *Тарифы моделей*, *Настройки*, *Данные*) |
| `/` | Focus active search input across Report, Catalog/Estimator, or Data prices |
| `Escape` | Revert invalid partial input or close active menu / color popover / modal |

---

## Package validation, lifecycle & Defender

- `node scripts/audit-runtime.mjs` verifies local imports, CSP (`script-src 'self'; object-src 'none'`), minimal permissions (`sidePanel`, `storage`), host restrictions (`app.weavy.ai`, `www.cbr.ru`), and absence of dynamic code execution.
- MV3 Service Worker throttles CBR FX auto-refreshes across idle restarts via `chrome.storage.session`, flushes pending settings on tab switch/`pagehide`/default promotion, skips polling when Weavy tabs are hidden, throttles badge invalidation scans during typing, and removes content listeners/observers on `pagehide`.
- The Windows CI job updates Microsoft Defender signatures and scans both the distributed ZIP and extracted runtime files, publishing SHA-256 and scan output in [GitHub Actions](https://github.com/NasaatR/Weavy_Credits/actions).

---

## Accuracy, permissions and data

The extension observes available saved history and `nodeRuns` on `https://app.weavy.ai/`, plus optional USD/RUB exchange-rate refreshes from `https://www.cbr.ru/`. No external backend or analytics exist. Midpoint catalog estimates are approximations, never proof of account charges; see [pricing sources and limitations](docs/PRICING-RESEARCH.md) and [data format](docs/DATA-FORMAT.md).

---

## Development and verified checks

Requires Node.js 24+, npm, and Python 3.9+ (for packaging).

```sh
npm ci
npm run build        # or: python build.py
npm run audit-runtime
npm test
npm run test:reference
npm run preview      # synthetic UI server at http://127.0.0.1:18765 (?width=320&theme=light&font=22)
npm run package      # deterministic ZIP in downloads/
```

See [the 2.3.1 test record](docs/TESTING.md) for reproduction steps, browser coverage and limitations.

Maintained by [NasaatR](https://github.com/NasaatR). Made by Nasaat. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
