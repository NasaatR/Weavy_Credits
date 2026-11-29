# WEAVY CREDITS

[Русская документация](README.ru.md)

Chrome Manifest V3 extension for estimating credit usage from saved Weavy (`app.weavy.ai`) generations. Confirmed debits/refunds and catalog estimates stay strictly separated in the audit; the main UI displays one midpoint estimate while unpriced runs remain explicitly uncounted. The extension UI is in Russian.

## Download and install

Version **1.9.0**, Chrome **116+**. [Download the ready-to-load ZIP](https://github.com/NasaatR/Weavy_Credits/raw/refs/heads/main/downloads/WEAVY-CREDITS-1.9.0.zip). The archive contains **`WEAVY-CREDITS-1.9.0/extension/`**, `INSTALL.txt`, `THIRD_PARTY_NOTICES.md`, and `PACKAGE-CONTENTS.sha256` (not a signed Chrome Web Store package; no build tools required to install).

1. Extract the archive completely.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Select the extracted **`extension`** directory, reload an open `https://app.weavy.ai/` project, and open its saved history.
4. Open the extension side panel. Unpriced models expose an inline searchable picker directly under the total; selecting a model applies immediately for equivalent names or as a node/run exception.

**Updating:** back up data in Settings, replace all files in the existing **`extension`** directory, click **Reload** in `chrome://extensions`, and reload open Weavy tabs. Keep the installed extension directory to preserve local history.

## Key features in 1.9.0

- **Strict `R=G=B` monochrome & semantic controls:** Pure neutral gray surfaces across dark and light modes (`#141414` / `#1e1e1e` / `#2b2b2b` and `#f4f4f4` / `#ffffff`) with theme-matched `color-scheme` and overlays. Replaced mismatched dropdowns/checkboxes with radio cards (`creditPlan`), segmented controls (`fxMode`, `accentMode`), and `role="switch"` toggles.
- **Sliders, unbounded exact inputs & double-click reset:** Every visual dimension (`fontSize`, `panelScale`, `budgetAlertPercent`, dock radii/blur/shadow/border, page pattern) pairs a range slider with an exact numeric field that accepts valid values outside the slider rail without clamping. Double-clicking any slider thumb/track (or pressing `↺`) resets it to default while double-clicking inside the numeric input preserves text selection.
- **Compact themed color editor:** Clickable swatch + editable `HEX`/`RGB`/`HSL` input + reset button, expanding into a theme-matched neutral monochrome popover picker with `R=G=B` swatches, HSL sliders, and `Escape` focus return.
- **Pre-flight cost estimator & budget alerts:** Collapse-ready **Калькулятор сметы до запуска** in *Тарифы моделей* plans multi-step generation batches in credits/USD/RUB without mixing into history; Report Hero shows a live budget progress bar and configurable alert threshold (`budgetAlertPercent`, default `80%`, reflected in the Weavy floating dock).

## Settings snapshot & shortcuts

- **One-click Copy & Paste / Promote:** Copy portable, allowlisted JSON (`schemaVersion: 1`, `product: "weavy-credits"`, active units, `pending` vs `saved` state — zero secrets, paths, or project data) with selectable fallback if clipboard access is blocked; paste/import snapshots with live diff preview, save custom presets, or promote a snapshot to personal defaults (`Мои по умолчанию`).
- **Keyboard shortcuts:** `1`–`4` (or `Alt+1`–`Alt+4`) switch views (*Отчёт*, *Тарифы моделей*, *Настройки*, *Данные*); `/` focuses search; `Escape` closes active menus/popovers/dialogs.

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

**Verified checks (1.9.0):** `npm run build` / `python build.py`, `node scripts/audit-runtime.mjs` (26 JS files), `npm test` (270 synthetic extension/DOM tests), `npm run test:reference` (10 reference analyzer test files), `npm run package` + `SHA256SUMS`, and live headless Chrome CDP inspection at `420×760` dark and `320×600` light (`scrollWidth <= clientWidth`, `R=G=B` computed colors, zero console errors, real mouse double-click slider reset, popover bounds/Escape, and snapshot validation). Authenticated live Weavy billing remains outside local synthetic verification. See [testing notes](docs/TESTING.md) and [project guidance](AGENTS.md).

Maintained by [NasaatR](https://github.com/NasaatR). Made by Nasaat. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
