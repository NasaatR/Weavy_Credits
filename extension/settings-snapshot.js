import {tr, settingsLanguage} from './settings-language.js';
import {VERSION} from './version.js';
import {APPEARANCE} from './appearance.js';
import {DEFAULTS, cleanUserDefaults, number, text} from './core.js';
import {CREDIT_PLANS} from './currency.js';
import {copyTextWithFallback, segmentedControl} from './controls.js';

export const SNAPSHOT_SCHEMA = 1;
export const SNAPSHOT_PRODUCT = 'weavy-credits';

export const SNAPSHOT_UNITS = Object.freeze({
  fontSize: 'px',
  panelScale: 'x',
  budgetAlertPercent: '%',
  usdPer10k: 'USD',
  rubPerUsd: 'RUB',
  borderRadius: 'px',
  dockButtonSize: 'px',
  dockOpacity: '%',
  dockBlur: 'px',
  dockShadow: 'scale(0..48)',
  dockShadowSoftness: 'px',
  dockShadowDirection: 'deg',
  dockShadowDistance: 'px',
  dockBorderWidth: 'px',
  dockBorderOpacity: '%',
  settingsPatternSpacing: 'px',
  settingsPatternOpacity: '%'
});

const GENERAL_KEYS = Object.freeze([
  'title', 'theme', 'fontSize', 'panelScale', 'budgetAlertPercent',
  'creditPlan', 'usdPer10k', 'fxMode', 'rubPerUsd', 'fxDate',
  'dock', 'showCredits', 'showUsd', 'showRub', 'autoFollow', 'showPreview'
]);

function validDate(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function buildSettingsSnapshot(settings = {}, { scope = 'all', status = 'saved' } = {}) {
  const safeScope = scope === 'appearance' ? 'appearance' : 'all';
  const safeStatus = status === 'pending' ? 'pending' : 'saved';
  const appearance = APPEARANCE.snapshot(settings.appearance || APPEARANCE.defaults);

  const snapshot = {
    schemaVersion: SNAPSHOT_SCHEMA,
    product: SNAPSHOT_PRODUCT,
    version: VERSION,
    scope: safeScope,
    status: safeStatus,
    exportedAt: new Date().toISOString(),
    units: Object.fromEntries(
      Object.entries(SNAPSHOT_UNITS).filter(([k]) => safeScope === 'all' || APPEARANCE.keys.includes(k))
    )
  };

  if (safeScope === 'all') {
    const general = {};
    for (const k of GENERAL_KEYS) {
      if (['autoFollow', 'dock', 'showCredits', 'showUsd', 'showRub', 'showPreview'].includes(k)) {
        general[k] = typeof settings[k] === 'boolean' ? settings[k] : DEFAULTS[k];
      } else if (k === 'theme') {
        general[k] = ['light','system'].includes(settings[k]) ? settings[k] : 'dark';
      } else if (k === 'title') {
        // Personal titles are unrestricted free text. Keep them local, while
        // still accepting titles from previous schema-1 snapshots on import.
        continue;
      } else if (k === 'fontSize') {
        const n = number(settings[k]);
        general[k] = n !== null ? Math.max(8, n) : DEFAULTS.fontSize;
      } else if (k === 'panelScale') {
        const n = number(settings[k]);
        general[k] = n !== null ? Math.max(0.25, n) : DEFAULTS.panelScale;
      } else if (k === 'budgetAlertPercent') {
        const n = number(settings[k]);
        general[k] = n !== null ? Math.max(1, Math.min(100, n)) : DEFAULTS.budgetAlertPercent;
      } else if (k === 'creditPlan') {
        general[k] = CREDIT_PLANS.some(p => p.id === settings[k]) ? settings[k] : 'custom';
      } else if (k === 'fxMode') {
        general[k] = settings[k] === 'auto' ? 'auto' : 'manual';
      } else if (k === 'usdPer10k' || k === 'rubPerUsd') {
        general[k] = number(settings[k]);
      } else if (k === 'fxDate') {
        general[k] = validDate(settings[k]) ? settings[k] : null;
      }
    }
    snapshot.general = general;
  }

  snapshot.appearance = appearance;
  return snapshot;
}

const fieldLabels = () => ({
  title: tr('Название', 'Title'),
  theme: tr('Тема', 'Theme'),
  fontSize: tr('Размер текста', 'Text size'),
  panelScale: tr('Масштаб дока', 'Widget scale'),
  budgetAlertPercent: tr('Порог бюджета', 'Budget threshold'),
  creditPlan: tr('Тариф Weavy', 'Weavy plan'),
  usdPer10k: tr('Цена 10 000 кр.', 'Price per 10,000 credits'),
  fxMode: tr('Режим курса', 'Rate mode'),
  rubPerUsd: tr('Курс RUB/USD', 'RUB/USD rate'),
  fxDate: tr('Дата курса', 'Rate date'),
  dock: tr('Док в Weavy', 'Weavy widget'),
  showCredits: tr('Кредиты в доке', 'Widget credits'),
  showUsd: tr('USD в доке', 'Widget USD'),
  showRub: tr('RUB в доке', 'Widget RUB'),
  autoFollow: tr('Следовать за файлом', 'Follow file'),
  showPreview: tr('Предпросмотр на кнопке', 'Price preview'),
  accentColor: tr('Акцент дока', 'Widget accent'),
  bgColor: tr('Фон дока', 'Widget background'),
  borderRadius: tr('Радиус углов', 'Corner radius'),
  dockButtonSize: tr('Размер кнопок', 'Button size'),
  dockOpacity: tr('Непрозрачность дока', 'Widget opacity'),
  dockBlur: tr('Размытие дока', 'Widget blur'),
  accentMode: tr('Акцент кнопки', 'Button accent'),
  dockShadow: tr('Сила тени', 'Shadow strength'),
  dockShadowSoftness: tr('Мягкость тени', 'Shadow softness'),
  dockShadowDirection: tr('Угол тени', 'Shadow angle'),
  dockShadowDistance: tr('Смещение тени', 'Shadow offset'),
  dockBorderWidth: tr('Обводка дока', 'Widget border'),
  dockBorderColor: tr('Цвет обводки', 'Border color'),
  dockBorderOpacity: tr('Прозрачность обводки', 'Border opacity'),
  settingsBgColor: tr('Фон страницы', 'Page background'),
  settingsPanelColor: tr('Панель и карточки', 'Header and cards'),
  settingsAccentColor: tr('Акцент страницы', 'Page accent'),
  settingsPatternSpacing: tr('Шаг точек', 'Dot spacing'),
  settingsPatternOpacity: tr('Контраст точек', 'Dot contrast'),
  settingsPatternEnabled: tr('Точки на фоне', 'Show dots')
});

const formatDiffVal = (key, val) => {
  if (val === undefined || val === null) return '—';
  if (typeof val === 'boolean') return val ? tr('Вкл', 'On') : tr('Выкл', 'Off');
  const unit = SNAPSHOT_UNITS[key];
  return unit ? `${val} ${unit}` : String(val);
};

export function parseSettingsSnapshot(rawInput) {
  let obj = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > 1024*1024 || new TextEncoder().encode(rawInput).byteLength > 1024*1024) throw Error(tr('Размер снимка превышает 1 МБ.', 'Snapshot exceeds 1 MB.'));
    const trimmed = rawInput.trim();
    if (!trimmed) throw Error(tr('Вставьте JSON снимка настроек.', 'Paste a settings snapshot in JSON.'));
    try {
      obj = JSON.parse(trimmed);
    } catch {
      throw Error(tr('Некорректный JSON: проверьте синтаксис скобок и кавычек.', 'Invalid JSON. Check the brackets and quotes.'));
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw Error(tr('Снимок должен быть JSON-объектом.', 'A snapshot must be a JSON object.'));
  }
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== SNAPSHOT_SCHEMA) {
    throw Error(tr(`Неподдерживаемая версия схемы: ${obj.schemaVersion}. Ожидается ${SNAPSHOT_SCHEMA}.`, `Unsupported schema version. Expected ${SNAPSHOT_SCHEMA}.`));
  }
  if (obj.product !== undefined && obj.product !== SNAPSHOT_PRODUCT) {
    throw Error(tr(`Снимок принадлежит другому инструменту (${String(obj.product)}).`, `Snapshot belongs to another product.`));
  }

  for(const field of ['appearance','general','units'])if(Object.hasOwn(obj,field)&&
    (obj[field]===null || typeof obj[field]!=='object' || Array.isArray(obj[field])))throw Error(tr('Неверный формат раздела ', 'Invalid section format · ')+field);
  const rawAppearance = obj.appearance && typeof obj.appearance === 'object' && !Array.isArray(obj.appearance)
    ? obj.appearance
    : (!obj.general && APPEARANCE.keys.some(k => Object.prototype.hasOwnProperty.call(obj, k)) ? obj : null);

  const rawGeneral = obj.general && typeof obj.general === 'object' && !Array.isArray(obj.general)
    ? obj.general
    : null;

  if (!rawAppearance && !rawGeneral) {
    throw Error(tr('В JSON не найдены разделы general или appearance.', 'Missing general or appearance section.'));
  }

  if (obj.scope != null && !['all','appearance'].includes(obj.scope)) throw Error(tr('Неизвестный раздел снимка.', 'Unknown snapshot scope.'));
  if (obj.scope === 'appearance' && rawGeneral) throw Error(tr('Снимок оформления содержит общие настройки.', 'Appearance snapshot contains general settings.'));
  if (obj.units) for(const [k,unit] of Object.entries(obj.units)){
    if(Object.hasOwn(SNAPSHOT_UNITS,k) && SNAPSHOT_UNITS[k]!==unit) throw Error(tr('Неверные единицы для ', 'Invalid units for ')+k);
  }
  const warnings = [];
  if (obj.status === 'pending') warnings.push(tr('Снимок содержит несохранённые изменения.', 'Snapshot includes unsaved changes.'));
  if (obj.status != null && !['pending','saved'].includes(obj.status)) throw Error(tr('Неверный статус снимка.', 'Invalid snapshot status.'));
  const ignored = [rawAppearance && rawAppearance !== obj ? Object.keys(rawAppearance).filter(k=>!APPEARANCE.keys.includes(k)) : [],
    rawGeneral ? Object.keys(rawGeneral).filter(k=>!GENERAL_KEYS.includes(k)) : []].flat().length;
  if (ignored) warnings.push(tr('Пропущено неизвестных полей · ', 'Ignored unsupported fields · ') + ignored);
  let appearancePatch = null;
  let appearanceKeys = [];
  if (rawAppearance) {
    const candidate = {};
    for (const [k, v] of Object.entries(rawAppearance)) {
      if (FORBIDDEN_KEYS.has(k) || !APPEARANCE.keys.includes(k)) continue;
      if (['accentColor', 'bgColor', 'settingsBgColor', 'settingsPanelColor', 'settingsAccentColor', 'dockBorderColor'].includes(k)) {
        const hex = typeof v === 'string' && v.length < 256 && APPEARANCE.parseColor(v);
        if (!hex) throw Error(tr(`Некорректный цвет для ${k}: ${String(v)}`, `Invalid color for ${k}`));
        candidate[k] = APPEARANCE.neutral(hex);
        if (!APPEARANCE.isNeutralGray(hex)) warnings.push(k + tr(' приведён к нейтральному серому.', ' converted to neutral gray.'));
      } else if (k === 'accentMode') {
        if (!['minimal', 'normal', 'strong'].includes(v)) throw Error(tr(`Неизвестный режим акцента: ${String(v)}`, `Invalid button accent mode`));
        candidate[k] = v;
      } else if (k === 'settingsPatternEnabled') {
        if (typeof v !== 'boolean') throw Error(tr('settingsPatternEnabled должен быть boolean (true/false)', 'settingsPatternEnabled must be boolean'));
        candidate[k] = v;
      } else {
        const n = typeof v === 'number' ? v : NaN;
        if (v === null || v === '' || typeof v === 'boolean' || !Number.isFinite(n)) {
          throw Error(tr(`Поле ${k} должно быть конечным числом.`, `${k} must be a finite number.`));
        }
        const [bMin, bMax] = APPEARANCE.bounds[k] || [-Infinity, Infinity];
        if (n < bMin || n > bMax) {
          warnings.push(tr(`${k}: ${n} ограничено до допустимых границ [${bMin}, ${bMax}]`, `${k} · ${n} constrained to [${bMin}, ${bMax}]`));
          candidate[k] = Math.min(bMax, Math.max(bMin, n));
        } else {
          candidate[k] = n;
        }
      }
    }
    appearanceKeys = Object.keys(candidate);
    if (!appearanceKeys.length && !rawGeneral) {
      throw Error(tr('В разделе appearance не найдено допустимых полей.', 'No supported appearance fields.'));
    }
    if (appearanceKeys.length) appearancePatch = candidate;
  }

  let generalPatch = null;
  let generalKeys = [];
  if (rawGeneral) {
    generalPatch = {};
    for (const [k, v] of Object.entries(rawGeneral)) {
      if (FORBIDDEN_KEYS.has(k) || !GENERAL_KEYS.includes(k)) continue;
      if (['autoFollow', 'dock', 'showCredits', 'showUsd', 'showRub', 'showPreview'].includes(k)) {
        if (typeof v !== 'boolean') throw Error(tr(`Поле ${k} должно быть boolean (true/false).`, `${k} must be true or false.`));
        generalPatch[k] = v;
      } else if (k === 'theme') {
        if (!['light', 'dark', 'system'].includes(v)) throw Error(tr('Допустимые темы — dark, light, system.', 'Allowed themes · dark, light, system.'));
        generalPatch[k] = v;
      } else if (k === 'title') {
        if (typeof v !== 'string' || !v.trim()) throw Error(tr('Название должно быть непустой строкой.', 'The title must be a non-empty string.'));
        generalPatch[k] = text(v.trim(), 48);
      } else if (['fontSize', 'panelScale', 'budgetAlertPercent'].includes(k)) {
        const n = typeof v === 'number' ? v : NaN;
        if (v === null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) || n < 0) {
          throw Error(tr(`Поле ${k} должно быть неотрицательным числом.`, `${k} must be a non-negative number.`));
        }
        const [gMin, gMax] = k === 'fontSize' ? [8, Infinity] : k === 'panelScale' ? [0.25, Infinity] : [1, 100];
        if (n < gMin || n > gMax) {
          warnings.push(tr(`${k}: ${n} ограничено до допустимых границ [${gMin}, ${gMax}]`, `${k} · ${n} constrained to [${gMin}, ${gMax}]`));
        }
        generalPatch[k] = Math.max(gMin, Math.min(gMax, n));
      } else if (k === 'creditPlan') {
        if (!CREDIT_PLANS.some(p => p.id === v)) throw Error(tr(`Неизвестный тариф: ${String(v)}`, `Unknown plan`));
        generalPatch[k] = v;
      } else if (k === 'fxMode') {
        if (!['auto', 'manual'].includes(v)) throw Error(tr('fxMode должен быть "auto" или "manual".', 'fxMode must be "auto" or "manual".'));
        generalPatch[k] = v;
      } else if (k === 'usdPer10k' || k === 'rubPerUsd') {
        if (v !== null) {
          const n = typeof v === 'number' ? v : NaN;
          if (typeof v === 'boolean' || !Number.isFinite(n) || n < 0) {
            throw Error(tr(`Поле ${k} должно быть числом >= 0 или null.`, `${k} must be a non-negative number or null.`));
          }
          generalPatch[k] = n;
        } else {
          generalPatch[k] = null;
        }
      } else if (k === 'fxDate') {
        if (v !== null && !validDate(v)) throw Error(tr('Введите корректную дату курса.', 'Invalid exchange rate date.'));
        generalPatch[k] = v;
      }
    }
    generalKeys = Object.keys(generalPatch);
    if (!generalKeys.length) generalPatch = null;
  }

  if (!generalPatch && !appearancePatch) throw Error(tr('Нет поддерживаемых настроек.', 'No supported settings.'));
  return {
    schemaVersion: SNAPSHOT_SCHEMA,
    scope: generalPatch ? 'all' : 'appearance',
    general: generalPatch,
    appearance: appearancePatch,
    generalKeys,
    appearanceKeys,
    isPartial: (generalPatch ? GENERAL_KEYS.some(k => k !== 'title' && !generalKeys.includes(k)) : false) || (appearancePatch ? appearanceKeys.length < APPEARANCE.keys.length : false),
    warnings
  };
}

export function resolveSnapshotPatch(parsed, currentSettings = {}, mode = 'merge') {
  const isReplace = mode === 'replace';
  const patch = {};
  if (parsed.general) {
    if (isReplace) {
      for (const k of GENERAL_KEYS) {
        if (k==='title' && !Object.hasOwn(parsed.general,k)) continue;
        patch[k] = Object.prototype.hasOwnProperty.call(parsed.general, k) ? parsed.general[k] : DEFAULTS[k];
      }
    } else {
      Object.assign(patch, parsed.general);
    }
  }
  // Mirror the worker derivations in the diff and include them in its conflict check.
  if ('usdPer10k' in patch && !('creditPlan' in patch)) patch.creditPlan = 'custom';
  if ('rubPerUsd' in patch && !('fxMode' in patch)) patch.fxMode = 'manual';
  const plan = CREDIT_PLANS.find(p => p.id === patch.creditPlan);
  if (plan && plan.id !== 'custom') patch.usdPer10k = plan.usdPer10k;
  const targetTheme = patch.theme;
  const themeChanged = ['light','dark','system'].includes(targetTheme)
    && (isReplace || targetTheme !== currentSettings?.theme);
  const pageThemePatch = themeChanged ? APPEARANCE.themeDefaults(targetTheme) : null;

  if (parsed.appearance || pageThemePatch || isReplace) {
    const baseApp = isReplace
      ? {
          ...APPEARANCE.defaults,
          ...((targetTheme === 'light' || (!parsed.general && currentSettings?.theme === 'light'))
            ? APPEARANCE.themeDefaults('light')
            : {})
        }
      : APPEARANCE.snapshot(currentSettings?.appearance || APPEARANCE.defaults);
    patch.appearance = APPEARANCE.snapshot({
      ...baseApp,
      ...(pageThemePatch || {}),
      ...(parsed.appearance || {})
    });
  }
  return patch;
}

export function diffSnapshotDetails(parsed, currentSettings, mode = 'merge') {
  const resolved = resolveSnapshotPatch(parsed, currentSettings, mode);
  const details = [];
  const labels = fieldLabels();
  for (const k of GENERAL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(resolved, k)) continue;
    const prev = currentSettings?.[k];
    const next = resolved[k];
    if (prev !== next) {
      details.push({
        key: k,
        label: labels[k] || k,
        from: formatDiffVal(k, prev),
        to: formatDiffVal(k, next)
      });
    }
  }
  if (resolved.appearance) {
    const curApp = APPEARANCE.snapshot(currentSettings?.appearance || APPEARANCE.defaults);
    for (const k of APPEARANCE.keys) {
      const prev = curApp[k];
      const next = resolved.appearance[k];
      const same = APPEARANCE.COLOR_KEYS.has(k)
        ? String(prev).toLowerCase() === String(next).toLowerCase()
        : prev === next;
      if (!same) {
        details.push({
          key: 'appearance.' + k,
          label: labels[k] || k,
          from: formatDiffVal(k, prev),
          to: formatDiffVal(k, next)
        });
      }
    }
  }
  return details;
}

export function diffSnapshot(parsed, currentSettings, mode = 'merge') {
  return diffSnapshotDetails(parsed, currentSettings, mode).map(d => d.key);
}

export function copySettingsControl({
  label = tr('Копировать настройки', 'Copy settings'),
  scope = 'all',
  getSettings,
  getStatus = () => 'saved',
  download,
  className = ''
}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  if (className) btn.className = className;
  btn.textContent = label;

  const status = document.createElement('span');
  status.className = 'small muted snapshot-copy-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const runCopy = copyTextWithFallback({
    getText: async () => JSON.stringify(
      buildSettingsSnapshot(getSettings(), { scope, status: getStatus() }),
      null,
      2
    ),
    filename: scope === 'appearance' ? 'weavy-credits-appearance.json' : 'weavy-credits-settings.json',
    download,
    triggerBtn: btn,
    statusEl: status,
    dialogTitle: scope === 'appearance' ? tr('Снимок оформления', 'Appearance snapshot') : tr('Снимок настроек', 'Settings snapshot'),
    okMessage: scope === 'appearance' ? tr('✓ Оформление скопировано (JSON)', '✓ Appearance copied (JSON)') : tr('✓ Настройки скопированы (JSON)', '✓ Settings copied (JSON)')
  });

  btn.addEventListener('click', runCopy);
  return { button: btn, status };
}

let snapshotDialogSeq = 0;

export function openSettingsSnapshotDialog({
  currentSettings,
  getStatus = () => 'saved',
  onApply,
  onPromoteDefaults,
  onSavePreset,
  download,
  triggerBtn
}) {
  const titleId = 'snapshot-dialog-title-' + (++snapshotDialogSeq);
  const dialog = document.createElement('dialog');
  dialog.className = 'snapshot-dialog';
  dialog.lang = settingsLanguage();
  dialog.setAttribute('aria-labelledby', titleId);

  const head = document.createElement('div');
  head.className = 'dialoghead';
  const h2 = document.createElement('h2');
  h2.id = titleId;
  h2.textContent = tr('Импорт настроек', 'Import settings');
  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'dialog-close';
  closeX.setAttribute('aria-label', tr('Закрыть', 'Close'));
  closeX.textContent = '×';
  head.append(h2, closeX);

  const intro = document.createElement('p');
  intro.className = 'small muted';
  intro.textContent = tr('Проверьте изменения до применения. Данные проектов останутся здесь.', 'Review changes before applying. Project data stays local.');

  const toolbar = document.createElement('div');
  toolbar.className = 'actions';
  let actionPending=false, revision=0;
  const mkBtn = (text, fn, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    if (cls) b.className = cls;
    b.textContent = text;
    b.addEventListener('click', async event=>{
      if(actionPending || !dialog.isConnected)return;
      actionPending=true;
      try{await fn(event);}
      catch(error){
        const message = validationBox.querySelector('.snapshot-error') || document.createElement('p');
        message.className = 'small warn snapshot-error';
        message.textContent=tr('Не удалось применить настройки — ', 'Could not apply settings — ')+error.message;
        validationBox.prepend(message);
        validationBox.setAttribute('role','alert');
      }finally{actionPending=false;}
    });
    return b;
  };

  const area = document.createElement('textarea');
  area.className = 'diagnostics-text snapshot-textarea';
  area.setAttribute('spellcheck', 'false');
  area.setAttribute('aria-label', tr('JSON снимка настроек', 'Settings JSON'));
  area.placeholder = '{\n  "schemaVersion": 1,\n  "product": "weavy-credits",\n  ...\n}';

  let importMode = 'merge';
  const modeCtrl = segmentedControl({
    name: 'snapshotImportMode',
    label: tr('Режим импорта', 'Import mode'),
    value: importMode,
    options: [
      { value: 'merge', label: tr('Обновить указанные', 'Merge listed values') },
      { value: 'replace', label: tr('Заменить все (остальное — стандарт)', 'Replace and reset omitted values') }
    ],
    onChange: nextMode => {
      importMode = nextMode;
      validate();
    }
  });

  const validationBox = document.createElement('div');
  validationBox.className = 'money-result snapshot-validation';
  validationBox.setAttribute('aria-live', 'polite');

  const presetRow = document.createElement('div');
  presetRow.className = 'preset-save-row';
  const presetName = document.createElement('input');
  presetName.type = 'text';
  presetName.maxLength = 60;
  presetName.placeholder = tr('Название пресета (опционально)', 'Optional preset name');
  presetName.setAttribute('aria-label', tr('Название пресета', 'Preset name'));

  let parsedSnapshot = null;

  const resolveForMode = parsed => {
    const resolved = resolveSnapshotPatch(parsed, currentSettings, importMode);
    const general = parsed.general ? { ...resolved } : null;
    if (general) delete general.appearance;
    return {
      ...parsed,
      mode: importMode,
      general,
      appearance: resolved.appearance || null
    };
  };

  const validate = () => {
    revision++;
    validationBox.setAttribute('role','status');
    const raw = area.value;
    if (!raw.trim()) {
      parsedSnapshot = null;
      validationBox.replaceChildren();
      const p = document.createElement('p');
      p.className = 'small muted';
      p.textContent = tr('Вставьте JSON или загрузите файл, чтобы увидеть отличия перед применением.', 'Paste or load JSON to preview changes.');
      validationBox.append(p);
      applyBtn.disabled = promoteBtn.disabled = savePresetBtn.disabled = true;
      return;
    }
    try {
      const parsed = parseSettingsSnapshot(raw);
      const details = diffSnapshotDetails(parsed, currentSettings, importMode);
      parsedSnapshot = parsed;
      validationBox.replaceChildren();
      const strong = document.createElement('strong');
      const section = parsed.general && parsed.appearance ? tr('настройки и оформление', 'settings and appearance')
        : parsed.general ? tr('основные настройки','general settings') : tr('оформление','appearance');
      strong.textContent = tr('Проверено · ', 'Validated · ') + section + (parsed.isPartial ? tr(' (частично)', ' (partial)') : '');
      const info = document.createElement('p');
      info.className = 'small muted';
      info.textContent = details.length
        ? tr(`Будет изменено параметров: ${details.length}`, `Settings to change · ${details.length}`)
        : tr('Значения совпадают с текущими настройками.', 'Values match your current settings.');
      validationBox.append(strong, info);
      if (details.length) {
        const list = document.createElement('ul');
        list.className = 'snapshot-diff-list';
        for (const d of details) {
          const li = document.createElement('li');
          const lbl = document.createElement('span');
          lbl.textContent = d.label;
          const val = document.createElement('span');
          val.className = 'snapshot-diff-vals';
          val.textContent = `${d.from} → ${d.to}`;
          li.append(lbl, val);
          list.append(li);
        }
        validationBox.append(list);
      }
      if (importMode === 'replace') parsed.warnings.push(tr(
        'Отсутствующие параметры выбранного раздела будут сброшены. При замене основных настроек оформление тоже сбрасывается.',
        'Omitted values in this section reset to defaults. Replacing general settings also resets appearance.'));
      if (parsed.warnings.length) {
        const warn = document.createElement('p');
        warn.className = 'small warn';
        warn.textContent = parsed.warnings.join('; ');
        validationBox.append(warn);
      }
      applyBtn.disabled = false;
      promoteBtn.disabled = false;
      savePresetBtn.disabled = !parsed.appearance;
    } catch (e) {
      parsedSnapshot = null;
      validationBox.replaceChildren();
      const err = document.createElement('p');
      err.className = 'small warn';
      err.textContent = e.message;
      validationBox.setAttribute('role','alert');
      validationBox.append(err);
      applyBtn.disabled = promoteBtn.disabled = savePresetBtn.disabled = true;
    }
  };

  const pasteBtn = mkBtn(tr('Вставить из буфера', 'Paste clipboard'), async () => {
    const before=++revision;
    try {
      if (typeof navigator?.clipboard?.readText !== 'function') {
        throw Error(tr('Чтение буфера недоступно — вставьте через Ctrl+V в поле ниже.', 'Paste manually with Ctrl+V.'));
      }
      const txt = await navigator.clipboard.readText();
      if(before!==revision || !dialog.isConnected)return;
      if (!txt) throw Error(tr('Буфер обмена пуст.', 'Clipboard empty.'));
      area.value = txt;
      validate();
    } catch (e) {
      if (before!==revision || !dialog.isConnected) return;
      validationBox.replaceChildren();
      const p = document.createElement('p');
      p.className = 'small warn';
      parsedSnapshot = null;
      applyBtn.disabled = promoteBtn.disabled = savePresetBtn.disabled = true;
      p.textContent = tr('Вставьте JSON вручную (Ctrl+V) или выберите файл.', 'Paste JSON manually (Ctrl+V) or choose a file.');
      validationBox.append(p);
      area.focus?.();
    }
  });

  const loadFileBtn = mkBtn(tr('Загрузить .json', 'Open .json'), () => {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    const before=++revision;
    fileInput.onchange = async () => {
      const f = fileInput.files?.[0];
      fileInput.onchange = null;
      if (!f || before!==revision || !dialog.isConnected) return;
      parsedSnapshot = null;
      applyBtn.disabled = promoteBtn.disabled = savePresetBtn.disabled = true;
      validationBox.setAttribute('role','status');
      validationBox.textContent=tr('Чтение файла…', 'Reading file…');
      try{
        if(f.size>1024*1024)throw Error(tr('Размер файла превышает 1 МБ.', 'File exceeds 1 MB.'));
        const contents=await f.text();
        if(before!==revision||!dialog.isConnected)return;
        area.value=contents;
        validate();
      }catch(error){
        if(before!==revision||!dialog.isConnected)return;
        validationBox.setAttribute('role','alert');
        parsedSnapshot=null;
        applyBtn.disabled=promoteBtn.disabled=savePresetBtn.disabled=true;
        validationBox.textContent=error.message;
      }
    };
    fileInput.click();
  });

  const fillCurrentBtn = mkBtn(tr('Подставить текущие', 'Use current'), () => {
    area.value = JSON.stringify(
      buildSettingsSnapshot(currentSettings, { scope: 'all', status: getStatus() }),
      null,
      2
    );
    validate();
  });

  const exportDefaultsBtn = mkBtn(tr('Скачать конфиг JSON', 'Download JSON'), () => {
    const resolved = parsedSnapshot ? resolveForMode(parsedSnapshot) : null;
    const payload = resolved
      ? buildSettingsSnapshot({
          ...currentSettings,
          ...(resolved.general || {}),
          appearance: resolved.appearance || currentSettings.appearance
        }, { scope: resolved.scope, status: 'saved' })
      : buildSettingsSnapshot(currentSettings, { scope: 'all', status: getStatus() });
    download?.('weavy-credits-defaults.json', JSON.stringify(payload, null, 2));
  });

  toolbar.append(pasteBtn, loadFileBtn, fillCurrentBtn, exportDefaultsBtn);

  // Keep the reviewed contents fixed until the worker acknowledges this exact patch.
  const guardedWrite = async write => {
    revision++;
    const controls = [...dialog.querySelectorAll('button:not(:disabled), textarea, input:not(:disabled)')];
    const hold = event => event.preventDefault();
    dialog.addEventListener('cancel',hold);
    for (const control of controls) control.disabled = true;
    try { await write(); }
    finally {
      for (const control of controls) control.disabled = false;
      dialog.removeEventListener('cancel',hold);
    }
  };

  const applyBtn = mkBtn(tr('Применить сейчас', 'Apply now'), async () => {
    if (!parsedSnapshot) return;
    await guardedWrite(() => onApply?.(resolveForMode(parsedSnapshot)));
    dialog.close();
  }, 'primary');

  const promoteBtn = mkBtn(tr('Сделать по умолчанию', 'Set as defaults'), async () => {
    if (!parsedSnapshot) return;
    await guardedWrite(() => onPromoteDefaults?.(resolveForMode(parsedSnapshot)));
    dialog.close();
  });

  const savePresetBtn = mkBtn(tr('Сохранить как пресет', 'Save preset'), async () => {
    if (!parsedSnapshot?.appearance) return;
    const resolved = resolveForMode(parsedSnapshot);
    const name = presetName.value.trim() || (tr('Пресет ', 'Preset ') + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    await guardedWrite(() => onSavePreset?.(name, resolved.appearance));
    dialog.close();
  });

  presetRow.append(presetName, savePresetBtn);
  presetRow.hidden=!onSavePreset;
  promoteBtn.hidden=!onPromoteDefaults;

  const footer = document.createElement('div');
  footer.className = 'dialog-footer';
  const cancelBtn = mkBtn(tr('Отмена', 'Cancel'), () => dialog.close());
  footer.append(cancelBtn, promoteBtn, applyBtn);

  closeX.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (triggerBtn && triggerBtn.isConnected) {
      triggerBtn.focus?.({ preventScroll: true });
    } else if (!document.querySelector('dialog[open]') && (!document.activeElement || document.activeElement === document.body)) {
      (document.querySelector('.topnav button.active') || document.querySelector('#main'))?.focus?.({ preventScroll: true });
    }
  }, { once: true });

  area.addEventListener('input', validate);
  dialog.append(head, intro, toolbar, modeCtrl.el, area, validationBox, presetRow, footer);
  document.body.append(dialog);
  validate();
  dialog.showModal();
  area.focus?.();
  return dialog;
}

export function promoteToUserDefaults(settings, parsed = null, mode = 'merge') {
  const patch = parsed ? resolveSnapshotPatch(parsed, settings, parsed.mode || mode) : null;
  const source = patch
    ? {
        ...settings,
        ...patch,
        appearance: patch.appearance || settings.appearance
      }
    : settings;
  const snap = buildSettingsSnapshot(source, { scope: 'all', status: 'saved' });
  return cleanUserDefaults({ general:{...snap.general,title:source.title}, appearance:snap.appearance });
}
