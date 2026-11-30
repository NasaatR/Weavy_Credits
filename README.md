# WEAVY CREDITS

[![CI](https://github.com/NasaatR/Weavy_Credits/actions/workflows/check.yml/badge.svg)](https://github.com/NasaatR/Weavy_Credits/actions/workflows/check.yml)
![Release v2.0.4](https://img.shields.io/badge/release-v2.0.4-181818?style=flat-square&labelColor=353535)
![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-181818?style=flat-square&labelColor=353535)
![UI Russian](https://img.shields.io/badge/UI-Russian-181818?style=flat-square&labelColor=353535)

[Русская документация](README.ru.md) · [Testing notes](docs/TESTING.md) · [Pricing sources](docs/PRICING-RESEARCH.md) · [Data format](docs/DATA-FORMAT.md)

Chrome Manifest V3 extension for tracking and estimating credit usage from saved Weavy (`app.weavy.ai`) generations. Confirmed debits/refunds and catalog estimates stay strictly separated in the audit; the main UI displays one midpoint estimate while unpriced runs remain explicitly uncounted. The extension UI is in Russian.

---

## Preview

| Report, Pace & Inline Model Picker | Pre-flight Estimator & Budget Guardrail | Settings, Live Dock Preview & Presets |
| :---: | :---: | :---: |
| ![Report Overview](assets/preview-report.png) | ![Pre-flight Estimator](assets/preview-estimator.png) | ![Appearance & Dock Preview](assets/preview-settings.png) |

---

## Download and install

Version **2.0.4**, Chrome **116+**. **[Download the ready-to-load ZIP](https://github.com/NasaatR/Weavy_Credits/raw/refs/heads/main/downloads/WEAVY-CREDITS-2.0.4.zip)** (`SHA256SUMS` verified in `downloads/`). The archive contains **`WEAVY-CREDITS-2.0.4/extension/`**, `INSTALL.txt`, `THIRD_PARTY_NOTICES.md`, and `PACKAGE-CONTENTS.sha256` (unpacked developer extension, not Chrome Web Store signed; no build tools required to install).

1. Extract the archive completely.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Select the extracted **`WEAVY-CREDITS-2.0.4/extension`** directory, reload an open `https://app.weavy.ai/` project, and open its saved history.
4. Open the extension side panel. Unpriced models expose an inline searchable picker directly under the total; selecting a model applies immediately for equivalent names or as a node/run exception.

**Updating:** back up data in Settings, replace all files in the existing **`extension`** directory, click **Reload** in `chrome://extensions`, and reload open Weavy tabs. Keep the installed extension directory to preserve local history.

---

## Key features

- **Strict `R=G=B` monochrome & WCAG 2.2 AA polish:** Pure neutral gray surfaces across dark and light themes (`#141414` / `#1e1e1e` / `#2b2b2b` and `#f4f4f4` / `#ffffff`) with `>= 3.0:1` light/dark interactive borders, `40×24 px` switch inputs & `>= 24×24 px` hit targets, `320 px` reflow even at `36 px` text scale, `scroll-padding-top` focus clearance under sticky headers, focus recovery after dialog/palette re-renders (never dropping to `document.body`), and `@media (forced-colors: active)` High Contrast borders.
- **Report Quick-Filter Chips, Today/7d Pace & Daily Breakdown:** One-click time-window (`Всё время`, `Сегодня`, `7 дн.`, `30 дн.`) and status (`Все`, `Уточнить`, `Списания`, `По тарифу`, `Диапазоны`) filter chips, Hero Today/7-day pace toggles, and a per-day spend breakdown inside *Подробнее о расчёте* (without inventing timestamps for undated records or hiding full-project budget alerts).
- **Command Palette (`Ctrl+K` / `Cmd+K` / `?`):** Layout-independent (`KeyboardEvent.code`) monochrome palette — works even on Russian keyboard layouts — to switch tabs, toggle theme or floating Weavy dock, filter report time windows, apply dock presets, jump to loaded project files, load estimator templates, or copy summaries/audits.
- **Pre-flight estimator, templates & budget guardrail:** Collapse-ready **Калькулятор сметы до запуска** in *Тарифы моделей* features live model filtering, active-project model chips, one-click workflow templates (plus custom templates in `settings.estimatorTemplates`), `−`/`+` batch steppers, session draft persistence, and a live **Budget Impact Guardrail** (`current% → projected%`).
- **Sliders, unbounded inputs & double-click reset:** Visual settings (`fontSize`, `panelScale`, `budgetAlertPercent`, dock geometry, background dot grid) pair sliders with exact decimal inputs supporting out-of-rail values, `wheel` accidental-scroll blocking, `Enter`/`blur` commit deduplication, `Escape` draft revert, and double-click slider reset (`touch-action: manipulation`, plus `↺` button parity).
- **Compact themed color editor (`HEX` / `RGB` / `HSL` / `OKLCH`):** Swatch button + editable multi-format field + reset button opening a viewport-clamped `R=G=B` popover (fitting cleanly without scrollbars when space allows) with `Tab` focus trap, neutral/contrast cues, arrow-key swatch grid, and `Escape` focus return.

---

## Settings snapshot copy/paste & default promotion

Transfer, inspect, or promote your configuration via **Настройки** without exposing project names, prompt data, or local coordinates:

| Action | Behavior |
| --- | --- |
| **Копировать настройки / Копировать оформление** | Copies an allowlisted JSON snapshot (`schemaVersion: 1`, `product: "weavy-credits"`, explicit `0`/`false`, units & save state) with modal + download fallback if clipboard access is blocked. |
| **Вставить / импорт** | Validates pasted JSON or `.json` files and shows a line-by-line `old → new` diff before applying. |
| **Обновить указанные** (*Merge*) | Applies only the keys present in the snapshot while keeping your active theme and remaining settings intact. |
| **Заменить все** (*Replace*) | Resets unspecified keys back to factory/theme defaults alongside the imported values. |
| **Сделать по умолчанию / Сохранить как пресет** | Promotes imported or current settings (including flushed pending edits) into **Мои по умолчанию** or saves a reusable dock appearance preset. |

---

## Keyboard shortcuts

Shortcuts use physical `KeyboardEvent.code`, so `Ctrl+K`, `/`, `?`, and `1`–`4` work regardless of active EN/RU keyboard layout.

| Shortcut | Action |
| --- | --- |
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
node scripts/audit-runtime.mjs
npm test
npm run test:reference
npm run preview      # synthetic UI server at http://127.0.0.1:18765 (?width=320&theme=light&font=22)
npm run package      # deterministic ZIP in downloads/
```

**Verified checks (2.0.4):** `npm run build` / `python build.py`, `node scripts/audit-runtime.mjs` (28 JS files), `npm test` (294 synthetic extension/DOM tests), `npm run test:reference` (10 reference analyzer test files), `npm run package` (`WEAVY-CREDITS-2.0.4.zip` SHA-256 `3c1c2ab8d188d66343587b63ac281b290bf1f1e7d31377feb87da7e4a386433c` + `SHA256SUMS`), and live headless Chrome CDP verification across `320×568`, `390×600`, `460×800`, `800×600`, and `1440×900` in Dark/Light themes plus `320×600 font=36` across all 4 tabs (`0 px` horizontal overflow, zero protruding elements, zero console/network errors, clamped Command Palette / Model Picker / scrollbar-free Color Popover bounds). Authenticated live Weavy billing remains outside local synthetic verification. See [testing notes](docs/TESTING.md) and [project guidance](AGENTS.md).

Maintained by [NasaatR](https://github.com/NasaatR). Made by Nasaat. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
