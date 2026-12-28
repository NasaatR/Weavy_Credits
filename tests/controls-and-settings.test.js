import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {APPEARANCE} from '../extension/appearance.js';
import {cleanSettings, initial, DEFAULTS} from '../extension/core.js';
import {
  sliderWithInput,
  segmentedControl,
  switchControl,
  colorControl,
  middleTruncate,
  floatingPosition
} from '../extension/controls.js';
import {
  buildSettingsSnapshot,
  parseSettingsSnapshot,
  diffSnapshotDetails,
  resolveSnapshotPatch,
  openSettingsSnapshotDialog,
  promoteToUserDefaults,
  copySettingsControl,
  SNAPSHOT_SCHEMA,
  SNAPSHOT_PRODUCT
} from '../extension/settings-snapshot.js';

const {window, document} = parseHTML('<html><body></body></html>');
Object.assign(globalThis, {window, document});
window.HTMLElement.prototype.showModal = function () { this.open = true; };
window.HTMLElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new window.Event('close'));
};

test('strict R=G=B neutral helpers hold for built-in dark and light palettes', () => {
  assert.equal(APPEARANCE.foreground('#ffffff'), '#141414');
  assert.equal(APPEARANCE.foreground('#1e1e1e'), '#ffffff');
  for (const theme of ['dark', 'light']) {
    const td = APPEARANCE.themeDefaults(theme);
    for (const hex of Object.values(td)) {
      assert.equal(APPEARANCE.isNeutralGray(hex), true, `${theme} ${hex} must satisfy R=G=B`);
    }
  }
  assert.equal(APPEARANCE.isNeutralGray('#141414'), true);
  assert.equal(APPEARANCE.isNeutralGray('#16161d'), false);
});

test('color format conversions keep valid RGB/HSL/HEX parsing', () => {
  assert.equal(APPEARANCE.parseColor('#abc'), '#aabbcc');
  assert.equal(APPEARANCE.parseColor('rgb(30, 30, 30)'), '#1e1e1e');
  assert.equal(APPEARANCE.parseColor('hsl(0, 0%, 100%)'), '#ffffff');
  assert.equal(APPEARANCE.formatColor('#1e1e1e', 'rgb'), 'rgb(30, 30, 30)');
  assert.equal(APPEARANCE.formatColor('#ffffff', 'hsl'), 'hsl(0, 0%, 100%)');
});

test('sliderWithInput supports unbounded numeric entry, preserves numeric dblclick, and guards slider dblclick reset races', () => {
  const previews = [], commits = [];
  let def = 11;
  const ctrl = sliderWithInput({
    name: 'borderRadius',
    label: 'Радиус углов',
    value: 11,
    getDefault: () => def,
    railMin: 0,
    railMax: 24,
    min: 0,
    max: 1000,
    step: 1,
    unit: 'px',
    onPreview: v => previews.push(v),
    onCommit: v => commits.push(v)
  });
  document.body.replaceChildren(ctrl.el);

  // Typing beyond rail convenience (96px > 24px rail) extends rail without clamping!
  ctrl.input.value = '96';
  ctrl.input.dispatchEvent(new window.Event('input', {bubbles: true}));
  ctrl.input.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(ctrl.getValue(), 96);
  assert.equal(ctrl.range.max, '96');
  assert.equal(ctrl.el.dataset.extended, 'true');
  assert.equal(commits.at(-1), 96);

  // Double-clicking inside numeric input MUST NOT reset (preserves text selection).
  ctrl.input.dispatchEvent(new window.Event('dblclick', {bubbles: true}));
  assert.equal(ctrl.getValue(), 96);

  // Double-clicking slider resets to default and blocks a trailing stale change from pointerup!
  ctrl.range.dispatchEvent(new window.Event('pointerdown', {bubbles: true}));
  ctrl.range.value = '20';
  ctrl.range.dispatchEvent(new window.Event('input', {bubbles: true}));
  ctrl.range.dispatchEvent(new window.Event('dblclick', {bubbles: true}));
  assert.equal(ctrl.getValue(), 11);
  assert.equal(ctrl.range.max, '24');
  assert.equal(ctrl.el.dataset.extended, 'false');
  assert.equal(commits.at(-1), 11);

  // Trailing stale change after dblclick must NOT clobber the reset default!
  ctrl.range.value = '20';
  ctrl.range.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(ctrl.getValue(), 11);
  assert.equal(commits.at(-1), 11);

  // Explicit 0 stays intact!
  ctrl.input.value = '0';
  ctrl.input.dispatchEvent(new window.Event('input', {bubbles: true}));
  ctrl.input.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(ctrl.getValue(), 0);
  assert.equal(ctrl.resetButton.disabled, false);

  // Keyboard/touch reset button restores dynamic promoted default.
  def = 16;
  ctrl.resetButton.click();
  assert.equal(ctrl.getValue(), 16);
});

test('colorControl opens themed popover, converts formats, resets, and closes on Escape', () => {
  const commits = [];
  const c = colorControl({
    name: 'accentColor',
    label: 'Акцент дока',
    value: '#ffffff',
    defaultValue: '#ffffff',
    onPreview: () => {},
    onCommit: hex => commits.push(hex)
  });
  document.body.replaceChildren(c.el);

  c.swatch.click();
  assert.equal(c.popover.hidden, false);
  assert.equal(c.swatch.getAttribute('aria-expanded'), 'true');

  // Switch format pill to RGB
  [...c.popover.querySelectorAll('.mini-pill')].find(b => b.textContent === 'RGB').click();
  assert.equal(c.input.value, 'rgb(255, 255, 255)');

  // Select neutral gray chip #141414
  [...c.popover.querySelectorAll('.swatch-chip')].find(b => b.dataset.hex === '#141414').click();
  assert.equal(c.getValue(), '#141414');
  assert.equal(c.input.value, 'rgb(20, 20, 20)');
  assert.equal(commits.at(-1), '#141414');

  // Escape closes popover
  const esc = new window.Event('keydown', {bubbles: true});
  esc.key = esc.code = 'Escape';
  esc.preventDefault = () => {};
  esc.stopPropagation = () => {};
  document.dispatchEvent(esc);
  assert.equal(c.popover.hidden, true);
  assert.equal(c.swatch.getAttribute('aria-expanded'), 'false');

  // Reset restores #ffffff
  c.resetButton.click();
  assert.equal(c.getValue(), '#ffffff');
});

test('segmentedControl and switchControl expose semantic ARIA roles and preserve false', () => {
  const changes = [];
  const seg = segmentedControl({
    name: 'fxMode',
    label: 'Курс',
    value: 'auto',
    options: [{value: 'auto', label: 'ЦБ'}, {value: 'manual', label: 'Мой'}],
    onChange: v => changes.push(v)
  });
  const sw = switchControl({
    name: 'dock',
    label: 'Показывать',
    checked: false,
    onChange: v => changes.push(v)
  });
  document.body.replaceChildren(seg.el, sw.el);
  assert.equal(seg.el.querySelector('[role=radiogroup]') !== null, true);
  assert.equal(sw.input.getAttribute('role'), 'switch');
  assert.equal(sw.input.getAttribute('aria-checked'), 'false');
  sw.input.checked = true;
  sw.input.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(sw.input.getAttribute('aria-checked'), 'true');
  assert.deepEqual(changes, [true]);
});

test('settings snapshot exports allowlisted portable JSON (zero secrets/paths), validates imports, and promotes userDefaults', async () => {
  const s = initial().settings;
  s.dock = false;
  s.appearance.borderRadius = 0;
  s.appearance.dockBlur = 32;
  s.position = {x: 900, y: 500};
  s.fxSource = 'https://www.cbr.ru/private-internal-path';

  const snap = buildSettingsSnapshot(s, {scope: 'all', status: 'saved'});
  assert.equal(snap.schemaVersion, SNAPSHOT_SCHEMA);
  assert.equal(snap.product, SNAPSHOT_PRODUCT);
  assert.equal(snap.status, 'saved');
  assert.equal(snap.general.dock, false);
  assert.equal(snap.appearance.borderRadius, 0);
  assert.equal(snap.appearance.dockBlur, 32);
  assert.equal('position' in snap.general, false);
  assert.equal('fxSource' in snap.general, false);

  const parsed = parseSettingsSnapshot(JSON.stringify(snap));
  assert.equal(parsed.general.dock, false);
  assert.equal(parsed.appearance.borderRadius, 0);
  assert.equal(parsed.appearance.dockBlur, 32);

  // Reject wrong product or invalid schema
  assert.throws(() => parseSettingsSnapshot({schemaVersion: 99, appearance: {}}), /версия схемы/);
  assert.throws(() => parseSettingsSnapshot({schemaVersion: 1, product: 'other', appearance: {}}), /другому инструменту/);

  // Promote snapshot into userDefaults and round-trip through cleanSettings
  const promoted = promoteToUserDefaults(s, parsed);
  const cleaned = cleanSettings({...s, userDefaults: promoted});
  assert.equal(cleaned.userDefaults.general.dock, false);
  assert.equal(cleaned.userDefaults.appearance.borderRadius, 0);

  // Copy fallback dialog works when clipboard API is rejected
  Object.defineProperty(globalThis, 'navigator', {
    value: {clipboard: {writeText: async () => { throw Error('Denied'); }}},
    configurable: true
  });
  const copyCtrl = copySettingsControl({
    getSettings: () => s,
    getStatus: () => 'saved'
  });
  document.body.replaceChildren(copyCtrl.button, copyCtrl.status);
  copyCtrl.button.click();
  await new Promise(r => setTimeout(r, 10));
  const dialog = document.querySelector('dialog.diagnostics-dialog');
  assert.ok(dialog && dialog.open);
  assert.equal(JSON.parse(dialog.querySelector('textarea').value).general.dock, false);
  dialog.close();
});

test('middleTruncate keeps distinguishing prefix and file extension', () => {
  const short = middleTruncate('short.weavy', 30);
  assert.equal(short, 'short.weavy');
  const long = middleTruncate('Client_Commercial_Autumn_Campaign_v12_final.weavy', 32);
  assert.ok(long.length <= 32);
  assert.ok(long.includes('…'));
  assert.ok(long.endsWith('.weavy'));
  assert.ok(long.startsWith('Client_'));
});

test('detectPreset distinguishes presets from modified custom appearance including uppercase hex', () => {
  const glass = APPEARANCE.presets.find(p => p.id === 'builtin-glass').values;
  assert.equal(APPEARANCE.detectPreset(glass, [], APPEARANCE.dockKeys)?.id, 'builtin-glass');
  assert.equal(APPEARANCE.detectPreset({...glass, bgColor: '#1E1E1E', accentColor: '#FFFFFF'}, [], APPEARANCE.dockKeys)?.id, 'builtin-glass');
  assert.equal(APPEARANCE.detectPreset({...glass, dockBlur: 40}, [], APPEARANCE.dockKeys), null);
  assert.equal(DEFAULTS.budgetAlertPercent, 80);
});

test('extreme numeric inputs, negative angles, decimals, null fallback, and Escape revert work safely', () => {
  const commits = [];
  const dir = sliderWithInput({
    name: 'dockShadowDirection',
    label: 'Угол тени',
    value: null,
    defaultValue: 90,
    railMin: 0,
    railMax: 360,
    min: -360,
    max: 720,
    step: 1,
    unit: '°',
    onCommit: v => commits.push(v)
  });
  document.body.replaceChildren(dir.el);

  // null/'' value uses defaultValue (90), NOT Number(null) === 0
  assert.equal(dir.getValue(), 90);
  assert.equal(dir.input.value, '90');

  // Negative valid angle & comma decimal accepted cleanly
  dir.input.value = '-180,5';
  dir.input.dispatchEvent(new window.Event('input', {bubbles: true}));
  dir.input.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(dir.getValue(), -180.5);
  assert.equal(dir.input.value, '-180.5');
  assert.equal(dir.range.min, '-180.5');
  assert.equal(dir.range.step, 'any');
  assert.equal(dir.el.dataset.extended, 'true');

  // Out-of-bounds invalid input flags aria-invalid and Escape reverts cleanly
  dir.input.value = '-999';
  dir.input.dispatchEvent(new window.Event('input', {bubbles: true}));
  assert.equal(dir.input.getAttribute('aria-invalid'), 'true');
  const esc = new window.Event('keydown', {bubbles: true});
  esc.key = esc.code = 'Escape';
  esc.preventDefault = () => {};
  esc.stopPropagation = () => {};
  dir.input.dispatchEvent(esc);
  assert.equal(dir.input.hasAttribute('aria-invalid'), false);
  assert.equal(dir.getValue(), -180.5);
  assert.equal(dir.input.value, '-180.5');

  // Keyboard Arrow after dblclick reset clears ignoreNextChange and works normally
  dir.range.dispatchEvent(new window.Event('dblclick', {bubbles: true}));
  assert.equal(dir.getValue(), 90);
  assert.equal(dir.range.step, '1');
  dir.range.dispatchEvent(Object.assign(new window.Event('keydown', {bubbles: true}), {code:'ArrowRight'}));
  dir.range.value = '120';
  dir.range.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.equal(dir.getValue(), 120);

  // Explicit 0 stays 0 even when defaultValue is 90
  const zeroSlider = sliderWithInput({
    name: 'dockBlur',
    label: 'Размытие',
    value: 0,
    defaultValue: 7,
    railMin: 0,
    railMax: 24,
    min: 0,
    max: 200,
    step: 1
  });
  assert.equal(zeroSlider.getValue(), 0);
  assert.equal(zeroSlider.input.value, '0');
});

test('colorControl supports OKLCH, R=G=B contrast cues, Escape partial revert, and swatch Arrow keys', () => {
  assert.equal(APPEARANCE.parseColor('oklch(1 0 0)'), '#ffffff');
  assert.equal(APPEARANCE.parseColor('oklch(0% 0 none)'), '#000000');
  const oklchStr = APPEARANCE.formatColor('#1e1e1e', 'oklch');
  assert.match(oklchStr, /^oklch\(0\.\d+ 0 0\)$/);
  assert.equal(APPEARANCE.parseColor(oklchStr), '#1e1e1e');
  assert.ok(APPEARANCE.contrastRatio('#ffffff', '#141414') > 15);

  const c = colorControl({
    name: 'settingsPanelColor',
    label: 'Панель',
    value: '#2b2b2b',
    defaultValue: '#2b2b2b',
    preferNeutral: true,
    contrastAgainst: () => '#ffffff'
  });
  document.body.replaceChildren(c.el);
  let swatchFocused = false;
  c.swatch.focus = () => { swatchFocused = true; };

  c.swatch.click();
  assert.equal(c.popover.hidden, false);
  const oklchBtn = [...c.popover.querySelectorAll('.mini-pill')].find(b => b.textContent === 'OKLCH');
  assert.ok(oklchBtn);
  oklchBtn.click();
  assert.match(c.input.value, /^oklch\(/);

  // Every offered swatch, including the low-contrast selection, is neutral.
  assert.match(c.popover.querySelector('.color-meta-cue').textContent, /R=G=B.*контраст/);
  const swatches=[...c.popover.querySelectorAll('.swatch-chip')];
  assert.ok(swatches.every(b=>APPEARANCE.isNeutralGray(b.dataset.hex)));
  swatches.find(b => b.dataset.hex === '#d4d4d4').click();
  assert.equal(c.popover.querySelector('.color-meta-cue').dataset.state, 'warn');
  assert.match(c.popover.querySelector('.color-meta-cue').textContent, /R=G=B/);

  // Partial invalid typing + Escape inside textInput reverts without closing popover
  c.input.value = 'oklch(0.5';
  c.input.dispatchEvent(new window.Event('input', {bubbles: true}));
  assert.equal(c.input.getAttribute('aria-invalid'), 'true');
  const escInput = new window.Event('keydown', {bubbles: true, cancelable: true});
  escInput.key = escInput.code = 'Escape';
  c.input.dispatchEvent(escInput);
  assert.equal(c.input.hasAttribute('aria-invalid'), false);
  assert.equal(c.getValue(), '#d4d4d4');
  assert.equal(c.popover.hidden, false);

  // Escape on popover closes and restores focus to swatch
  const escDoc = new window.Event('keydown', {bubbles: true, cancelable: true});
  escDoc.key = escDoc.code = 'Escape';
  document.dispatchEvent(escDoc);
  assert.equal(c.popover.hidden, true);
  assert.equal(swatchFocused, true);
});

test('partial snapshot import merges cleanly without clobbering light theme, supports replace mode, and verifies 4 promotion states', () => {
  const lightSettings = cleanSettings({
    ...initial().settings,
    theme: 'light',
    appearance: {
      ...APPEARANCE.defaults,
      ...APPEARANCE.themeDefaults('light'),
      borderRadius: 18
    }
  });

  // Partial appearance snapshot only specifies dockBlur: 24
  const partial = parseSettingsSnapshot('{"schemaVersion":1,"appearance":{"dockBlur":24},"general":{"fontSize":999}}');
  assert.equal(partial.isPartial, true);
  assert.equal(partial.general.fontSize, 999);
  assert.deepEqual(partial.warnings, []);

  // Merge mode keeps light theme colors and borderRadius: 18!
  const merged = resolveSnapshotPatch(partial, lightSettings, 'merge');
  assert.equal(merged.appearance.dockBlur, 24);
  assert.equal(merged.appearance.borderRadius, 18);
  assert.equal(merged.appearance.settingsBgColor, '#f4f4f4');
  assert.equal(diffSnapshotDetails(partial, lightSettings, 'merge').length, 2);

  // Replace mode resets unspecified appearance keys back to light defaults
  const replaced = resolveSnapshotPatch(partial, lightSettings, 'replace');
  assert.equal(replaced.appearance.dockBlur, 24);
  assert.equal(replaced.appearance.borderRadius, 11);

  // Dialog renders diff preview and switches between merge & replace
  const dlg = openSettingsSnapshotDialog({ currentSettings: lightSettings });
  const area = dlg.querySelector('textarea');
  area.value = '{"schemaVersion":1,"appearance":{"dockBlur":24}}';
  area.dispatchEvent(new window.Event('input', {bubbles: true}));
  assert.match(dlg.querySelector('.snapshot-validation').textContent, /Будет изменено параметров: 1/);
  assert.match(dlg.querySelector('.snapshot-diff-list').textContent, /24 px/);
  const replaceRadio = dlg.querySelector('[name=snapshotImportMode][value=replace]');
  replaceRadio.checked = true;
  replaceRadio.dispatchEvent(new window.Event('change', {bubbles: true}));
  assert.ok(dlg.querySelectorAll('.snapshot-diff-list li').length > 1);
  dlg.close();

  // 4 post-promotion states:
  // (a) fresh first-run has factory defaults; (b) promote 0/false defaults; (c) reset resolves to promoted; (d) local override preserved
  const fresh = initial().settings;
  assert.equal(fresh.appearance.borderRadius, 11);
  const promoted = promoteToUserDefaults(fresh, parseSettingsSnapshot('{"schemaVersion":1,"general":{"dock":false,"fontSize":16},"appearance":{"borderRadius":0,"dockBlur":20}}'));
  assert.equal(promoted.general.dock, false);
  assert.equal(promoted.general.fontSize, 16);
  assert.equal(promoted.appearance.borderRadius, 0);
  const withUserOverride = cleanSettings({ ...fresh, userDefaults: promoted, fontSize: 20 });
  assert.equal(withUserOverride.fontSize, 20);
  assert.equal(withUserOverride.userDefaults.general.fontSize, 16);
});

test('floatingPosition clamps popovers inside tight 320x600 viewport bounds without overflowing', () => {
  const swatch = floatingPosition({left:29, top:363, bottom:397}, {width:460,height:640},272,260);
  assert.equal(swatch.placement,'above');
  assert.ok(swatch.maxHeight>=260);
  assert.ok(swatch.top+260<=363);
  const vp = { width: 320, height: 600 };
  for (const anchorTop of [20, 240, 480, 560]) {
    const pos = floatingPosition({ left: 260, top: anchorTop, bottom: anchorTop + 34 }, vp, 272, 420);
    assert.ok(pos.left >= 8 && pos.left + pos.width <= vp.width - 8);
    assert.ok(pos.top >= 8 && pos.top + pos.maxHeight <= vp.height - 8, `anchorTop=${anchorTop} overflowed`);
  }
  const tall = floatingPosition({ left: 20, top: 100, bottom: 134 }, { width: 480, height: 820 }, 272, 390);
  assert.ok(tall.maxHeight >= 390 && tall.top + tall.maxHeight <= 820 - 8);
});

test('Wave 3: slider & color inputs deduplicate Enter+blur commits, block focused wheel, and detach orphaned popovers', () => {
  const commits = [];
  const s = sliderWithInput({
    name: 'dockBlur',
    label: 'Размытие',
    value: 7,
    defaultValue: 7,
    railMin: 0,
    railMax: 24,
    min: 0,
    max: 200,
    step: 1,
    onCommit: v => commits.push(v)
  });
  document.body.replaceChildren(s.el);

  // Typing 15 + Enter + change + blur should emit exactly ONE commit (15)
  s.input.value = '15';
  s.input.dispatchEvent(new window.Event('input', { bubbles: true }));
  const enter = new window.Event('keydown', { bubbles: true, cancelable: true });
  enter.key = enter.code = 'Enter';
  s.input.dispatchEvent(enter);
  s.input.dispatchEvent(new window.Event('change', { bubbles: true }));
  s.input.dispatchEvent(new window.Event('blur', { bubbles: true }));
  assert.deepEqual(commits, [15]);

  // Focused numeric input prevents accidental wheel scroll mutation
  s.input.focus?.();
  Object.defineProperty(document, 'activeElement', { value: s.input, configurable: true });
  let wheelPrevented = false;
  const wheel = new window.Event('wheel', { bubbles: true, cancelable: true });
  wheel.preventDefault = () => { wheelPrevented = true; };
  s.input.dispatchEvent(wheel);
  assert.equal(wheelPrevented, true);
  Object.defineProperty(document, 'activeElement', { value: document.body, configurable: true });

  // Color control deduplicates Enter+blur and detaches listeners if disconnected while open
  const colorCommits = [];
  const c = colorControl({
    name: 'accentColor',
    label: 'Акцент',
    value: '#ffffff',
    defaultValue: '#ffffff',
    onCommit: hex => colorCommits.push(hex)
  });
  document.body.replaceChildren(c.el);
  c.input.value = '#141414';
  c.input.dispatchEvent(new window.Event('input', { bubbles: true }));
  c.input.dispatchEvent(enter);
  c.input.dispatchEvent(new window.Event('change', { bubbles: true }));
  c.input.dispatchEvent(new window.Event('blur', { bubbles: true }));
  assert.deepEqual(colorCommits, ['#141414']);

  c.swatch.click();
  assert.equal(c.popover.hidden, false);
  document.body.replaceChildren();
  const outside = new window.Event('pointerdown', { bubbles: true });
  document.dispatchEvent(outside);
  assert.equal(c.popover.hidden, true);
});

test('Wave 4: slider ignoreNextChange clears asynchronously after dblclick, and general theme snapshot aligns page colors', async () => {
  const commits = [];
  const s = sliderWithInput({
    name: 'dockBlur',
    label: 'Размытие',
    value: 15,
    defaultValue: 7,
    railMin: 0,
    railMax: 24,
    min: 0,
    max: 200,
    step: 1,
    onCommit: v => commits.push(v)
  });
  document.body.replaceChildren(s.el);

  // dblclick resets to 7 and blocks immediate synchronous change, then clears on microtask
  s.range.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  assert.equal(s.getValue(), 7);
  s.range.value = '20';
  s.range.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(s.getValue(), 7);

  await Promise.resolve();
  s.range.value = '18';
  s.range.dispatchEvent(new window.Event('input', { bubbles: true }));
  s.range.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(s.getValue(), 18);
  assert.equal(commits.at(-1), 18);

  // Snapshot with general.theme = 'light' without explicit page colors switches page colors cleanly
  const darkBase = initial().settings;
  const lightParsed = parseSettingsSnapshot('{"schemaVersion":1,"product":"weavy-credits","general":{"theme":"light"}}');
  const resolved = resolveSnapshotPatch(lightParsed, darkBase, 'merge');
  assert.equal(resolved.theme, 'light');
  assert.equal(resolved.appearance.settingsBgColor, '#f4f4f4');
  assert.equal(resolved.appearance.settingsPanelColor, '#ffffff');
  assert.equal(resolved.appearance.settingsAccentColor, '#141414');

  // Explicit appearance color overrides auto theme alignment
  const explicitParsed = parseSettingsSnapshot('{"schemaVersion":1,"product":"weavy-credits","general":{"theme":"light"},"appearance":{"settingsBgColor":"#d4d4d4"}}');
  const resolvedExplicit = resolveSnapshotPatch(explicitParsed, darkBase, 'merge');
  assert.equal(resolvedExplicit.appearance.settingsBgColor, '#d4d4d4');
  assert.equal(resolvedExplicit.appearance.settingsPanelColor, '#ffffff');
});
