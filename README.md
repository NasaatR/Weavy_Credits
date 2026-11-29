# WEAVY CREDITS

[Русская документация](README.ru.md)

Chrome Manifest V3 extension for tracking and estimating credit usage from saved Weavy (`app.weavy.ai`) generations. Confirmed debits/refunds and catalog estimates stay strictly separated in the audit; the main UI displays one midpoint estimate while unpriced runs remain explicitly uncounted. The extension UI is in Russian.

## Download and install

Version **2.0.0**, Chrome **116+**. [Download the ready-to-load ZIP](https://github.com/NasaatR/Weavy_Credits/raw/refs/heads/main/downloads/WEAVY-CREDITS-2.0.0.zip). The archive contains **`WEAVY-CREDITS-2.0.0/extension/`**, `INSTALL.txt`, `THIRD_PARTY_NOTICES.md`, and `PACKAGE-CONTENTS.sha256` (unpacked developer extension, not Chrome Web Store signed; no build tools required to install).

1. Extract the archive completely.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Select the extracted **`extension`** directory, reload an open `https://app.weavy.ai/` project, and open its saved history.
4. Open the extension side panel. Unpriced models expose an inline searchable picker directly under the total; selecting a model applies immediately for equivalent names or as a node/run exception.

**Updating:** back up data in Settings, replace all files in the existing **`extension`** directory, click **Reload** in `chrome://extensions`, and reload open Weavy tabs. Keep the installed extension directory to preserve local history.

## Key features

- **Strict `R=G=B` monochrome & semantic controls:** Pure neutral gray surfaces across dark and light modes (`#141414` / `#1e1e1e` / `#2b2b2b` and `#f4f4f4` / `#ffffff`) with theme-matched `color-scheme` and overlays, radio cards (`creditPlan`), segmented controls (`fxMode`, `accentMode`), and `role="switch"` toggles.
- **Command Palette (`Ctrl+K` / `Cmd+K` or `⌘K`):** Monochrome quick-action palette to jump between tabs, switch dock presets, toggle dark/light theme or Weavy floating dock, focus any loaded project file, load pre-flight estimator templates, or copy reports/settings without mouse hunting.
- **Pre-flight estimator, workflow templates & budget guardrail:** Collapse-ready **Калькулятор сметы до запуска** in *Тарифы моделей* includes live model filtering, active-project model chips, one-click workflow templates (plus custom saved templates in `settings.estimatorTemplates`), `−`/`+` batch steppers, session draft persistence, and a live **Budget Impact Guardrail** (`current% → projected%`) against the active project budget.
- **Sliders, unbounded exact inputs & double-click reset:** Visual settings (`fontSize`, `panelScale`, `budgetAlertPercent`, dock geometry, page dot pattern) pair range sliders with exact numeric fields supporting out-of-rail values, `Escape` revert on invalid edits, and double-click slider reset (`touch-action: manipulation`, plus `↺` button parity and numeric text-selection isolation).
- **Compact themed color editor (`HEX` / `RGB` / `HSL` / `OKLCH`):** Clickable swatch + editable color field + reset button, expanding into a viewport-clamped `R=G=B` popover with focus trapping, neutral/contrast cues, arrow-key swatch grid, and `Escape` focus return.
- **Settings snapshot diff (`Merge` vs `Replace`) & default promotion:** Copy portable allowlisted JSON (`schemaVersion: 1`, explicit `0`/`false`, zero secrets/paths) with manual-copy fallback; paste/import partial or full snapshots with readable `old → new` diff preview, save custom presets, or promote to personal defaults (`Мои по умолчанию`).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` / `Cmd+K` / `?` | Open Command Palette & shortcut hints |
| `1`–`4` or `Alt+1`–`Alt+4` | Switch views (*Отчёт*, *Тарифы моделей*, *Настройки*, *Данные*) |
| `/` | Focus active search input |
| `Escape` | Revert invalid partial input or close active menu / color popover / modal |

## Package validation and Defender

`node scripts/audit-runtime.mjs` verifies local imports, CSP (`script-src 'self'; object-src 'none'`), minimal permissions (`sidePanel`, `storage`), host restrictions (`app.weavy.ai`, `www.cbr.ru`), and absence of dynamic execution. The Windows CI job updates Microsoft Defender signatures and scans both the distributed ZIP and extracted runtime files, publishing SHA-256 and scan output in [GitHub Actions](https://github.com/NasaatR/Weavy_Credits/actions).

## Accuracy, permissions and data

The extension observes available saved history and `nodeRuns` on `https://app.weavy.ai/`, plus optional USD/RUB exchange-rate refreshes from `https://www.cbr.ru/`. No external backend or analytics exist. Midpoint catalog estimates are approximations, never proof of account charges; see [pricing sources and limitations](docs/PRICING-RESEARCH.md) and [data format](docs/DATA-FORMAT.md).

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

**Verified checks (2.0.0):** `npm run build` / `python build.py`, `node scripts/audit-runtime.mjs` (27 JS files), `npm test` (281 synthetic extension/DOM tests), `npm run test:reference` (10 reference analyzer test files), `npm run package` (`WEAVY-CREDITS-2.0.0.zip` + `SHA256SUMS`), and live headless Chrome CDP inspection at `420×760` dark, `320×600` light, `320×600` `font=22`, and `320×600` `font=36` (`scrollWidth <= clientWidth`, `R=G=B` computed surfaces, zero console/runtime errors, `Ctrl+K` command palette, real mouse double-click slider reset, color popover viewport bounds + `OKLCH` + `Tab` trap + `Escape` focus return, partial snapshot diff preview, and estimator template layout). Authenticated live Weavy billing remains outside local synthetic verification. See [testing notes](docs/TESTING.md) and [project guidance](AGENTS.md).

Maintained by [NasaatR](https://github.com/NasaatR). Made by Nasaat. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
