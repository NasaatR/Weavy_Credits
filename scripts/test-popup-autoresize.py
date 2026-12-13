"""Live Chromium MV3 AutoResize regression test for the Weavy Credits popup.

Uses bundled Playwright Chromium (e.g. ms-playwright/chromium-*/chrome-win64/chrome.exe)
via executable_path — never branded Google Chrome (137+ disables --load-extension).
Verifies clean 374px expansion and non-zero main height from both 25x25 and 100x100
bootstrap viewports, plus post-load narrow/short viewport clamping without locking
AutoResize.
"""
from __future__ import annotations

import glob
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXTENSION_DIR = Path(os.environ.get("EXTENSION_DIR", ROOT / "extension")).resolve()
POPUP_W = 374
POPUP_H = 600


def is_branded_chrome(path_str: str) -> bool:
    norm = path_str.replace("\\", "/").lower()
    return (
        "/google/chrome/" in norm
        or norm.endswith("/google-chrome")
        or norm.endswith("/google-chrome-stable")
        or "/applications/google chrome.app/" in norm
    )


def find_bundled_chromium(pw) -> str:
    for env_key in ("CHROME_BIN", "CHROMIUM_PATH"):
        raw = os.environ.get(env_key, "").strip()
        if raw:
            candidate = Path(raw)
            if not candidate.is_file():
                raise FileNotFoundError(f"{env_key} does not exist: {raw}")
            if is_branded_chrome(str(candidate)):
                raise RuntimeError(
                    f"Refusing branded Chrome ({raw}); use bundled Playwright Chromium."
                )
            return str(candidate)

    patterns = []
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        patterns.append(
            os.path.join(
                local_app_data, "ms-playwright", "chromium-*", "chrome-win64", "chrome.exe"
            )
        )
    home = Path.home()
    patterns.extend([
        str(home / ".cache" / "ms-playwright" / "chromium-*" / "chrome-linux" / "chrome"),
        str(home / ".cache" / "ms-playwright" / "chromium-*" / "chrome-linux64" / "chrome"),
        str(
            home
            / "Library"
            / "Caches"
            / "ms-playwright"
            / "chromium-*"
            / "chrome-mac*"
            / "Chromium.app"
            / "Contents"
            / "MacOS"
            / "Chromium"
        ),
    ])

    matches: list[str] = []
    for pattern in patterns:
        matches.extend(glob.glob(pattern))
    matches = sorted({m for m in matches if os.path.isfile(m) and not is_branded_chrome(m)})
    if matches:
        return matches[-1]

    fallback = pw.chromium.executable_path
    if fallback and os.path.isfile(fallback) and not is_branded_chrome(fallback):
        return fallback

    raise FileNotFoundError(
        "Bundled Playwright Chromium not found under ms-playwright/chromium-*; "
        "install with `python -m playwright install chromium` or set CHROME_BIN."
    )


def measure(page) -> dict:
    return page.evaluate(
        """() => {
            const b = document.body.getBoundingClientRect();
            const main = document.querySelector('main');
            const header = document.querySelector('header');
            const footer = document.querySelector('footer');
            return {
                iw: window.innerWidth,
                ih: window.innerHeight,
                bw: Math.round(b.width),
                bh: Math.round(b.height),
                docSW: document.documentElement.scrollWidth,
                docSH: document.documentElement.scrollHeight,
                mainOH: main ? main.offsetHeight : -1,
                mainSH: main ? main.scrollHeight : -1,
                headerBottom: header ? Math.round(header.getBoundingClientRect().bottom) : -1,
                footerBottom: footer ? Math.round(footer.getBoundingClientRect().bottom) : -1,
                popW: document.documentElement.style.getPropertyValue('--popup-w').trim(),
                popH: document.documentElement.style.getPropertyValue('--popup-h').trim(),
            };
        }"""
    )


def assert_bootstrap_autoresize(page, label: str, min_main_h: int) -> dict:
    # Check both frame-0/early load and post-160ms settle (after syncPopupBounds timer).
    early = measure(page)
    assert early["bw"] == POPUP_W, f"{label} early body width != {POPUP_W}: {early}"
    assert early["docSW"] == POPUP_W, f"{label} early scrollWidth != {POPUP_W}: {early}"
    assert early["mainOH"] >= min_main_h, f"{label} early main.offsetHeight too small: {early}"
    assert early["bh"] <= POPUP_H, f"{label} early body height > {POPUP_H}: {early}"
    assert early["popW"] == "" and early["popH"] == "", f"{label} early clamped prematurely: {early}"

    page.wait_for_timeout(240)
    settled = measure(page)
    assert settled["bw"] == POPUP_W, f"{label} settled body width != {POPUP_W}: {settled}"
    assert settled["docSW"] == POPUP_W, f"{label} settled scrollWidth != {POPUP_W}: {settled}"
    assert settled["mainOH"] >= min_main_h, f"{label} settled main.offsetHeight too small: {settled}"
    assert settled["bh"] <= POPUP_H, f"{label} settled body height > {POPUP_H}: {settled}"
    assert settled["popW"] == "" and settled["popH"] == "", f"{label} settled clamped bootstrap: {settled}"
    return settled


def main() -> int:
    errors: list[str] = []
    with tempfile.TemporaryDirectory() as profile, sync_playwright() as pw:
        chrome_exe = find_bundled_chromium(pw)
        ctx = pw.chromium.launch_persistent_context(
            profile,
            executable_path=chrome_exe,
            headless=True,
            args=[
                f"--disable-extensions-except={EXTENSION_DIR}",
                f"--load-extension={EXTENSION_DIR}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
            ],
        )
        ctx.set_default_timeout(30000)
        ctx.on("weberror", lambda e: errors.append(f"weberror: {e.error}"))
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
            root = sw.url.rsplit("/", 1)[0] + "/"
            sw.evaluate("chrome.storage.session.set({fxLastAttempt: Date.now()})")

            def open_popup(w: int, h: int, file_id: str | None = None):
                page = ctx.new_page()
                page.on(
                    "console",
                    lambda m: errors.append(f"console.{m.type}: {m.text}")
                    if m.type == "error"
                    else None,
                )
                page.set_viewport_size({"width": w, "height": h})
                page.goto(root + "popup.html")
                page.locator("#quick-settings:enabled").wait_for()
                if file_id:
                    page.locator("#files:not(:disabled)").wait_for()
                    page.select_option("#files", file_id)
                    page.locator("#metrics:not([hidden])").wait_for()
                return page

            # 1. Empty state from 25x25 and 100x100 AutoResize bootstrap viewports.
            for w, h in ((25, 25), (100, 100)):
                p = open_popup(w, h)
                try:
                    assert_bootstrap_autoresize(p, f"empty@{w}x{h}", min_main_h=60)
                finally:
                    p.close()

            # 2. Seed synthetic project runs & budget via worker IPC.
            seeder = open_popup(374, 600)
            try:
                now = datetime.now(timezone.utc)
                runs = [
                    {
                        "workspaceId": "qa-ws",
                        "fileId": "qa-proj",
                        "fileName": "AutoResize Fixture",
                        "runId": f"run-{i}",
                        "nodeId": f"n-{i}",
                        "model": "Recraft V3",
                        "status": "completed",
                        "createdAt": (now - timedelta(days=i)).isoformat(),
                        "events": [{"id": f"deb-{i}", "kind": "debit", "credits": 25 + i * 7}],
                    }
                    for i in range(10)
                ]
                file_id = seeder.evaluate(
                    """async (runs) => {
                        await chrome.runtime.sendMessage({type:'settings', settings:{fxMode:'manual', rubPerUsd:85}});
                        await chrome.runtime.sendMessage({type:'importRuns', runs});
                        const q = await chrome.runtime.sendMessage({type:'quick'});
                        await chrome.runtime.sendMessage({type:'budget', files:[q.files[0].id], amount:600});
                        return q.files[0].id;
                    }""",
                    runs,
                )
            finally:
                seeder.close()

            # 3. Populated state from 25x25 and 100x100 bootstrap viewports.
            for w, h in ((25, 25), (100, 100)):
                p = open_popup(w, h, file_id=file_id)
                try:
                    assert_bootstrap_autoresize(p, f"populated@{w}x{h}", min_main_h=280)
                finally:
                    p.close()

            # 4. Narrow viewport (320x600): clamps cleanly to 320px after 160ms settle.
            p = open_popup(320, 600, file_id=file_id)
            try:
                p.wait_for_timeout(240)
                m = measure(p)
                assert m["popW"] == "320px", f"narrow@320x600 did not clamp --popup-w: {m}"
                assert m["bw"] == 320 and m["docSW"] <= 320, f"narrow@320x600 overflow: {m}"
                assert m["mainOH"] >= 280 and m["bh"] <= POPUP_H, f"narrow@320x600 bad height: {m}"
            finally:
                p.close()

            # 5. Short overflowing viewports (374x340 & 320x340): clamps height, keeps footer reachable, main scrolls.
            for w in (374, 320):
                p = open_popup(w, 340, file_id=file_id)
                try:
                    p.wait_for_timeout(240)
                    m = measure(p)
                    assert m["popH"] == "340px", f"short@{w}x340 did not clamp --popup-h: {m}"
                    assert m["bh"] <= 340 and m["docSH"] <= 340, f"short@{w}x340 vertical overflow: {m}"
                    assert m["footerBottom"] <= 341, f"short@{w}x340 footer clipped: {m}"
                    assert m["mainOH"] > 120 and m["mainSH"] > m["mainOH"], f"short@{w}x340 main not scrollable: {m}"
                    if w < POPUP_W:
                        assert m["popW"] == f"{w}px" and m["docSW"] <= w, f"short@{w}x340 width overflow: {m}"
                    else:
                        assert m["popW"] == "" and m["bw"] == POPUP_W, f"short@{w}x340 width wrong: {m}"
                finally:
                    p.close()

            # 6. Normal empty short viewport (374x260) must NOT lock --popup-h before metrics open.
            p = open_popup(374, 260)
            try:
                p.wait_for_timeout(240)
                empty_m = measure(p)
                assert empty_m["popH"] == "", f"empty@374x260 locked --popup-h prematurely: {empty_m}"
                p.select_option("#files", file_id)
                p.locator("#metrics:not([hidden])").wait_for()
                p.set_viewport_size({"width": 374, "height": 600})
                p.wait_for_timeout(240)
                grown_m = measure(p)
                assert grown_m["bw"] == POPUP_W and grown_m["bh"] >= 450 and grown_m["popH"] == "", (
                    f"empty->populated growth blocked: {grown_m}"
                )
            finally:
                p.close()

            # 7. Standard 374x600 viewport.
            p = open_popup(374, 600, file_id=file_id)
            try:
                p.wait_for_timeout(240)
                m = measure(p)
                assert m["bw"] == POPUP_W and m["docSW"] <= POPUP_W, f"std@374x600 width: {m}"
                assert m["bh"] <= POPUP_H and m["mainOH"] >= 280, f"std@374x600 height: {m}"
                assert m["popW"] == "" and m["popH"] == "", f"std@374x600 unexpected clamp: {m}"
            finally:
                p.close()

            assert not errors, f"Uncaught browser errors: {errors}"
            print(
                f"Popup AutoResize Chromium regression passed ({Path(chrome_exe).parent.parent.name}): "
                "25x25, 100x100, 320x600, 374x340, 320x340, 374x260->600, 374x600."
            )
            return 0
        finally:
            ctx.close()


if __name__ == "__main__":
    sys.exit(main())
