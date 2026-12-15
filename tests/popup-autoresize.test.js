import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseHTML} from 'linkedom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const popupHtml = fs.readFileSync(path.join(root, 'extension/popup.html'), 'utf8');
const popupCss = fs.readFileSync(path.join(root, 'extension/popup.css'), 'utf8');

function findPythonWithPlaywright() {
  const candidates = [process.env.PYTHON, 'python', 'python3'].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['-c', 'import playwright'], {stdio: 'ignore', timeout: 10000});
      return bin;
    } catch {}
  }
  return null;
}

function hasBundledChromium() {
  for (const key of ['CHROME_BIN', 'CHROMIUM_PATH']) {
    if (process.env[key] && fs.existsSync(process.env[key])) return true;
  }
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const base of roots) {
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base)) {
      if (!entry.startsWith('chromium-')) continue;
      for (const rel of [
        'chrome-win64/chrome.exe',
        'chrome-linux/chrome',
        'chrome-linux64/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
      ]) {
        if (fs.existsSync(path.join(base, entry, rel))) return true;
      }
    }
  }
  return false;
}

test('popup.html and popup.css enforce frame-0 fixed 374px bounds without 100vw/100dvh deadlocks', () => {
  const inlineStyles = [...popupHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  assert.ok(inlineStyles.length >= 1, 'popup.html must include a synchronous frame-0 <style>');
  const inlineCss = inlineStyles.join('\n');
  assert.match(inlineCss, /width\s*:\s*var\(--popup-w\s*,\s*374px\)/);
  assert.match(inlineCss, /max-height\s*:\s*var\(--popup-h\s*,\s*600px\)/);
  assert.doesNotMatch(inlineCss, /100vw|100dvh|min\s*\(\s*374px\s*,\s*100%\s*\)/i);

  const strippedCss = popupCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(strippedCss, /width\s*:\s*var\(--popup-w\s*,\s*374px\)/);
  assert.match(strippedCss, /max-height\s*:\s*var\(--popup-h\s*,\s*600px\)/);
  assert.doesNotMatch(strippedCss, /width\s*:\s*min\s*\(\s*374px\s*,\s*100%\s*\)/i);
  assert.doesNotMatch(strippedCss, /100dvh/i);
  assert.doesNotMatch(strippedCss, /(?:^|[}\s])(?:html|body)[^{]*\{[^}]*100vw/i);
});

test('popup.js delays syncPopupBounds on chrome-extension: and avoids clamping bootstrap viewports', async () => {
  const {window, document} = parseHTML(popupHtml);
  const listeners = new Map();
  const winAdd = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  const winRemove = (type, fn) => listeners.get(type)?.delete(fn);
  const fireWin = type => {
    for (const fn of [...(listeners.get(type) || [])]) fn();
  };

  let innerW = 25, innerH = 25, docScrollH = 540;
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    get: () => docScrollH,
  });
  Object.defineProperty(document.body, 'scrollHeight', {
    configurable: true,
    get: () => docScrollH,
  });

  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    innerWidth: Object.getOwnPropertyDescriptor(globalThis, 'innerWidth'),
    innerHeight: Object.getOwnPropertyDescriptor(globalThis, 'innerHeight'),
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    matchMedia: globalThis.matchMedia,
    chrome: globalThis.chrome,
    Option: globalThis.Option,
  };

  const quickReply = {
    files: [],
    fk: null,
    active: null,
    settings: {theme: 'dark', title: 'WEAVY CREDITS', dock: true, fontSize: 14, budgetAlertPercent: 80, appearance: {}},
    sum: {total: 0, actualCount: 0, estimateCount: 0, unknown: 0},
    total: 0,
    money: {},
    budget: null,
    pace: {today: null, week: null, daily: null, all: null, days: []},
    trend: null,
    session: {},
    scope: 'history',
    updatedAt: 0,
  };

  const winProxy = {
    addEventListener: winAdd,
    removeEventListener: winRemove,
  };

  try {
    Object.assign(globalThis, {
      window: winProxy,
      document,
      location: {protocol: 'chrome-extension:'},
      addEventListener: winAdd,
      removeEventListener: winRemove,
      matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}}),
      Option: function Option(text, value = '') {
        const el = document.createElement('option');
        el.textContent = text;
        el.value = value;
        return el;
      },
      chrome: {
        tabs: {query: async () => [{id: 1, url: 'https://app.weavy.ai/demo'}]},
        runtime: {
          sendMessage: async () => quickReply,
          onMessage: {addListener() {}, removeListener() {}},
        },
        storage: {session: {set: async () => {}}},
      },
    });
    Object.defineProperty(globalThis, 'innerWidth', {configurable: true, get: () => innerW});
    Object.defineProperty(globalThis, 'innerHeight', {configurable: true, get: () => innerH});

    // Unique query string forces a fresh ES module evaluation for this test.
    await import('../extension/popup.js?autoresize-test=' + Date.now());

    // Frame 0 at 25x25: must not clamp --popup-w or --popup-h.
    assert.equal(document.documentElement.style.getPropertyValue('--popup-w'), '');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '');

    // Intermediate resize during the 160ms AutoResize window must be ignored.
    innerW = 300; innerH = 320;
    fireWin('resize');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-w'), '');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '');

    // Wait past the 160ms initial delay -> now narrow 300x320 clamps cleanly.
    await new Promise(r => setTimeout(r, 210));
    assert.equal(document.documentElement.style.getPropertyValue('--popup-w'), '300px');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '320px');

    // Expanding back to 374x600 removes both overrides.
    innerW = 374; innerH = 600;
    fireWin('resize');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-w'), '');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '');

    // Tiny 100x100 viewport never clamps below 374x600.
    innerW = 100; innerH = 100;
    fireWin('resize');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-w'), '');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '');

    // Empty popup at 374x260 where natural height fits (238 <= 260) must NOT lock --popup-h.
    innerW = 374; innerH = 260; docScrollH = 238;
    fireWin('resize');
    assert.equal(document.documentElement.style.getPropertyValue('--popup-h'), '');

    // Dispatching keydown directly on document (non-Element target without .closest) must not throw.
    const docKey = new window.Event('keydown', {bubbles: true, cancelable: true});
    docKey.key = 'Enter'; docKey.code = 'Enter';
    assert.doesNotThrow(() => document.dispatchEvent(docKey));

    // pagehide cleans up resize listener.
    fireWin('pagehide');
    assert.equal(listeners.get('resize')?.size || 0, 0);
  } finally {
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.location = saved.location;
    if (saved.innerWidth) Object.defineProperty(globalThis, 'innerWidth', saved.innerWidth);
    else delete globalThis.innerWidth;
    if (saved.innerHeight) Object.defineProperty(globalThis, 'innerHeight', saved.innerHeight);
    else delete globalThis.innerHeight;
    globalThis.addEventListener = saved.addEventListener;
    globalThis.removeEventListener = saved.removeEventListener;
    globalThis.matchMedia = saved.matchMedia;
    globalThis.chrome = saved.chrome;
    globalThis.Option = saved.Option;
  }
});

test('live Chromium MV3 popup expands cleanly to 374px with non-zero main from 25x25 and 100x100', t => {
  const pythonBin = findPythonWithPlaywright();
  const chromiumReady = hasBundledChromium();
  if (!pythonBin || !chromiumReady) {
    if (process.env.REQUIRE_BROWSER_TESTS === '1') {
      assert.fail(`Playwright Chromium required (python=${pythonBin}, chromium=${chromiumReady})`);
    }
    t.skip(`Bundled Playwright Chromium unavailable in this environment (python=${pythonBin}, chromium=${chromiumReady})`);
    return;
  }
  const output = execFileSync(pythonBin, [path.join(root, 'scripts/test-popup-autoresize.py')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90000,
  });
  assert.match(output, /Popup AutoResize Chromium regression passed/);
});
