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
  middleTruncate
} from '../extension/controls.js';
import {
  buildSettingsSnapshot,
  parseSettingsSnapshot,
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
  esc.key = 'Escape';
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

test('detectPreset distinguishes presets from modified custom appearance', () => {
  const glass = APPEARANCE.presets.find(p => p.id === 'builtin-glass').values;
  assert.equal(APPEARANCE.detectPreset(glass, [], APPEARANCE.dockKeys)?.id, 'builtin-glass');
  assert.equal(APPEARANCE.detectPreset({...glass, dockBlur: 40}, [], APPEARANCE.dockKeys), null);
  assert.equal(DEFAULTS.budgetAlertPercent, 80);
});
