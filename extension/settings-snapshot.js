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
        if (!settings[k] || settings[k]===DEFAULTS.title) general[k]=DEFAULTS.title;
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
        general[k] = typeof settings[k] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(settings[k]) ? settings[k] : null;
      }
    }
    snapshot.general = general;
  }

  snapshot.appearance = appearance;
  return snapshot;
}

const FIELD_LABELS = Object.freeze({
  title: 'Название',
  theme: 'Тема',
  fontSize: 'Размер текста',
  panelScale: 'Масштаб дока',
  budgetAlertPercent: 'Порог бюджета',
  creditPlan: 'Тариф Weavy',
  usdPer10k: 'Цена 10 000 кр.',
  fxMode: 'Режим курса',
  rubPerUsd: 'Курс RUB/USD',
  fxDate: 'Дата курса',
  dock: 'Док в Weavy',
  showCredits: 'Кредиты в доке',
  showUsd: 'USD в доке',
  showRub: 'RUB в доке',
  autoFollow: 'Следовать за файлом',
  showPreview: 'Предпросмотр на кнопке',
  accentColor: 'Акцент дока',
  bgColor: 'Фон дока',
  borderRadius: 'Радиус углов',
  dockButtonSize: 'Размер кнопок',
  dockOpacity: 'Непрозрачность дока',
  dockBlur: 'Размытие дока',
  accentMode: 'Акцент кнопки',
  dockShadow: 'Сила тени',
  dockShadowSoftness: 'Мягкость тени',
  dockShadowDirection: 'Угол тени',
  dockShadowDistance: 'Смещение тени',
  dockBorderWidth: 'Обводка дока',
  dockBorderColor: 'Цвет обводки',
  dockBorderOpacity: 'Прозрачность обводки',
  settingsBgColor: 'Фон страницы',
  settingsPanelColor: 'Панель и карточки',
  settingsAccentColor: 'Акцент страницы',
  settingsPatternSpacing: 'Шаг точек',
  settingsPatternOpacity: 'Контраст точек',
  settingsPatternEnabled: 'Точки на фоне'
});

const formatDiffVal = (key, val) => {
  if (val === undefined || val === null) return '—';
  if (typeof val === 'boolean') return val ? 'Вкл' : 'Выкл';
  const unit = SNAPSHOT_UNITS[key];
  return unit ? `${val} ${unit}` : String(val);
};

export function parseSettingsSnapshot(rawInput) {
  let obj = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > 1024*1024) throw Error('Размер снимка превышает 1 МБ.');
    const trimmed = rawInput.trim();
    if (!trimmed) throw Error('Вставьте JSON снимка настроек.');
    try {
      obj = JSON.parse(trimmed);
    } catch {
      throw Error('Некорректный JSON: проверьте синтаксис скобок и кавычек.');
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw Error('Снимок должен быть JSON-объектом.');
  }
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== SNAPSHOT_SCHEMA) {
    throw Error(`Неподдерживаемая версия схемы: ${obj.schemaVersion}. Ожидается ${SNAPSHOT_SCHEMA}.`);
  }
  if (obj.product !== undefined && obj.product !== SNAPSHOT_PRODUCT) {
    throw Error(`Снимок принадлежит другому инструменту (${String(obj.product)}).`);
  }

  for(const field of ['appearance','general','units'])if(Object.hasOwn(obj,field)&&
    (obj[field]===null || typeof obj[field]!=='object' || Array.isArray(obj[field])))throw Error('Неверный формат раздела '+field);
  const rawAppearance = obj.appearance && typeof obj.appearance === 'object' && !Array.isArray(obj.appearance)
    ? obj.appearance
    : (!obj.general && APPEARANCE.keys.some(k => Object.prototype.hasOwnProperty.call(obj, k)) ? obj : null);

  const rawGeneral = obj.general && typeof obj.general === 'object' && !Array.isArray(obj.general)
    ? obj.general
    : null;

  if (!rawAppearance && !rawGeneral) {
    throw Error('В JSON не найдены разделы general или appearance.');
  }

  if (obj.scope != null && !['all','appearance'].includes(obj.scope)) throw Error('Неизвестный раздел снимка.');
  if (obj.scope === 'appearance' && rawGeneral) throw Error('Снимок оформления содержит общие настройки.');
  if (obj.units) for(const [k,unit] of Object.entries(obj.units)){
    if(Object.hasOwn(SNAPSHOT_UNITS,k) && SNAPSHOT_UNITS[k]!==unit) throw Error('Неверные единицы для '+k);
  }
  const warnings = [];
  let appearancePatch = null;
  let appearanceKeys = [];
  if (rawAppearance) {
    const candidate = {};
    for (const [k, v] of Object.entries(rawAppearance)) {
      if (FORBIDDEN_KEYS.has(k) || !APPEARANCE.keys.includes(k)) continue;
      if (['accentColor', 'bgColor', 'settingsBgColor', 'settingsPanelColor', 'settingsAccentColor', 'dockBorderColor'].includes(k)) {
        const hex = APPEARANCE.parseColor(String(v ?? ''));
        if (!hex) throw Error(`Некорректный цвет для ${k}: ${String(v)}`);
        candidate[k] = APPEARANCE.neutral(hex);
        if (!APPEARANCE.isNeutralGray(hex)) warnings.push(k + ' приведён к нейтральному серому.');
      } else if (k === 'accentMode') {
        if (!['minimal', 'normal', 'strong'].includes(v)) throw Error(`Неизвестный режим акцента: ${String(v)}`);
        candidate[k] = v;
      } else if (k === 'settingsPatternEnabled') {
        if (typeof v !== 'boolean') throw Error('settingsPatternEnabled должен быть boolean (true/false)');
        candidate[k] = v;
      } else {
        const n = typeof v === 'number' ? v : NaN;
        if (v === null || v === '' || typeof v === 'boolean' || !Number.isFinite(n)) {
          throw Error(`Поле ${k} должно быть конечным числом.`);
        }
        const [bMin, bMax] = APPEARANCE.bounds[k] || [-Infinity, Infinity];
        if (n < bMin || n > bMax) {
          warnings.push(`${k}: ${n} ограничено до допустимых границ [${bMin}, ${bMax}]`);
          candidate[k] = Math.min(bMax, Math.max(bMin, n));
        } else {
          candidate[k] = n;
        }
      }
    }
    appearanceKeys = Object.keys(candidate);
    if (!appearanceKeys.length && !rawGeneral) {
      throw Error('В разделе appearance не найдено допустимых полей.');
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
        if (typeof v !== 'boolean') throw Error(`Поле ${k} должно быть boolean (true/false).`);
        generalPatch[k] = v;
      } else if (k === 'theme') {
        if (!['light', 'dark', 'system'].includes(v)) throw Error('Допустимые темы — dark, light, system.');
        generalPatch[k] = v;
      } else if (k === 'title') {
        if (typeof v !== 'string' || !v.trim()) throw Error('Название должно быть непустой строкой.');
        generalPatch[k] = text(v.trim(), 48);
      } else if (['fontSize', 'panelScale', 'budgetAlertPercent'].includes(k)) {
        const n = typeof v === 'number' ? v : NaN;
        if (v === null || v === '' || typeof v === 'boolean' || !Number.isFinite(n) || n < 0) {
          throw Error(`Поле ${k} должно быть неотрицательным числом.`);
        }
        const [gMin, gMax] = k === 'fontSize' ? [8, Infinity] : k === 'panelScale' ? [0.25, Infinity] : [1, 100];
        if (n < gMin || n > gMax) {
          warnings.push(`${k}: ${n} ограничено до допустимых границ [${gMin}, ${gMax}]`);
        }
        generalPatch[k] = Math.max(gMin, Math.min(gMax, n));
      } else if (k === 'creditPlan') {
        if (!CREDIT_PLANS.some(p => p.id === v)) throw Error(`Неизвестный тариф: ${String(v)}`);
        generalPatch[k] = v;
      } else if (k === 'fxMode') {
        if (!['auto', 'manual'].includes(v)) throw Error('fxMode должен быть "auto" или "manual".');
        generalPatch[k] = v;
      } else if (k === 'usdPer10k' || k === 'rubPerUsd') {
        if (v !== null) {
          const n = typeof v === 'number' ? v : NaN;
          if (typeof v === 'boolean' || !Number.isFinite(n) || n < 0) {
            throw Error(`Поле ${k} должно быть числом >= 0 или null.`);
          }
          generalPatch[k] = n;
        } else {
          generalPatch[k] = null;
        }
      } else if (k === 'fxDate') {
        if (v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) {
          generalPatch[k] = v;
        }
      }
    }
    generalKeys = Object.keys(generalPatch);
    if (!generalKeys.length) generalPatch = null;
  }

  if (!generalPatch && !appearancePatch) throw Error('Нет поддерживаемых настроек.');
  return {
    schemaVersion: SNAPSHOT_SCHEMA,
    scope: generalPatch ? 'all' : 'appearance',
    general: generalPatch,
    appearance: appearancePatch,
    generalKeys,
    appearanceKeys,
    isPartial: (generalPatch ? generalKeys.length < GENERAL_KEYS.length : false) || (appearancePatch ? appearanceKeys.length < APPEARANCE.keys.length : false),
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
  for (const k of GENERAL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(resolved, k)) continue;
    const prev = currentSettings?.[k];
    const next = resolved[k];
    if (prev !== next) {
      details.push({
        key: k,
        label: FIELD_LABELS[k] || k,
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
          label: FIELD_LABELS[k] || k,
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
  label = 'Копировать настройки',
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
    dialogTitle: scope === 'appearance' ? 'Снимок оформления' : 'Снимок настроек',
    okMessage: scope === 'appearance' ? '✓ Оформление скопировано (JSON)' : '✓ Настройки скопированы (JSON)'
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
  dialog.setAttribute('aria-labelledby', titleId);

  const head = document.createElement('div');
  head.className = 'dialoghead';
  const h2 = document.createElement('h2');
  h2.id = titleId;
  h2.textContent = 'Импорт / вставка снимка настроек';
  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.className = 'dialog-close';
  closeX.setAttribute('aria-label', 'Закрыть');
  closeX.textContent = '×';
  head.append(h2, closeX);

  const intro = document.createElement('p');
  intro.className = 'small muted';
  intro.textContent = 'Вставьте скопированный JSON настроек или оформления. Перед применением проверьте список изменений. Данные проектов в снимок не входят.';

  const toolbar = document.createElement('div');
  toolbar.className = 'actions';
  let actionPending=false, revision=0;
  const mkBtn = (text, fn, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    if (cls) b.className = cls;
    b.textContent = text;
    b.addEventListener('click', async event=>{
      if(actionPending)return;
      actionPending=true;
      try{await fn(event);}
      catch(error){
        validationBox.textContent='Не удалось применить настройки — '+error.message;
        validationBox.setAttribute('role','alert');
      }finally{actionPending=false;}
    });
    return b;
  };

  const area = document.createElement('textarea');
  area.className = 'diagnostics-text snapshot-textarea';
  area.setAttribute('spellcheck', 'false');
  area.setAttribute('aria-label', 'JSON снимка настроек');
  area.placeholder = '{\n  "schemaVersion": 1,\n  "product": "weavy-credits",\n  ...\n}';

  let importMode = 'merge';
  const modeCtrl = segmentedControl({
    name: 'snapshotImportMode',
    label: 'Режим импорта',
    value: importMode,
    options: [
      { value: 'merge', label: 'Обновить указанные' },
      { value: 'replace', label: 'Заменить все (остальное — стандарт)' }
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
  presetName.placeholder = 'Название пресета (опционально)';
  presetName.setAttribute('aria-label', 'Название пресета');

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
    const raw = area.value;
    if (!raw.trim()) {
      parsedSnapshot = null;
      validationBox.replaceChildren();
      const p = document.createElement('p');
      p.className = 'small muted';
      p.textContent = 'Вставьте JSON или загрузите файл, чтобы увидеть отличия перед применением.';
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
      strong.textContent = `✓ Снимок проверен · ${parsed.scope === 'all' ? 'все настройки и оформление' : 'только оформление'}${parsed.isPartial ? ' (частичный)' : ''}`;
      const info = document.createElement('p');
      info.className = 'small muted';
      info.textContent = details.length
        ? `Будет изменено параметров: ${details.length}`
        : 'Значения совпадают с текущими настройками.';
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
      validationBox.append(err);
      applyBtn.disabled = promoteBtn.disabled = savePresetBtn.disabled = true;
    }
  };

  const pasteBtn = mkBtn('Вставить из буфера', async () => {
    const before=revision;
    try {
      if (typeof navigator?.clipboard?.readText !== 'function') {
        throw Error('Чтение буфера недоступно — вставьте через Ctrl+V в поле ниже.');
      }
      const txt = await navigator.clipboard.readText();
      if(before!==revision || !dialog.isConnected)return;
      if (!txt) throw Error('Буфер обмена пуст.');
      area.value = txt;
      validate();
    } catch (e) {
      if (before!==revision || !dialog.isConnected) return;
      validationBox.replaceChildren();
      const p = document.createElement('p');
      p.className = 'small warn';
      p.textContent = e.message || 'Вставьте JSON в поле вручную (Ctrl+V).';
      validationBox.append(p);
      area.focus?.();
    }
  });

  const loadFileBtn = mkBtn('Загрузить .json', () => {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    const before=revision;
    fileInput.onchange = async () => {
      const f = fileInput.files?.[0];
      fileInput.onchange = null;
      if (!f || before!==revision || !dialog.isConnected) return;
      try{
        if(f.size>1024*1024)throw Error('Размер файла превышает 1 МБ.');
        const contents=await f.text();
        if(before!==revision||!dialog.isConnected)return;
        area.value=contents;
        validate();
      }catch(error){
        if(before!==revision)return;
        parsedSnapshot=null;
        applyBtn.disabled=promoteBtn.disabled=savePresetBtn.disabled=true;
        validationBox.textContent=error.message;
      }
    };
    fileInput.click();
  });

  const fillCurrentBtn = mkBtn('Подставить текущие', () => {
    area.value = JSON.stringify(
      buildSettingsSnapshot(currentSettings, { scope: 'all', status: getStatus() }),
      null,
      2
    );
    validate();
  });

  const exportDefaultsBtn = mkBtn('Скачать конфиг JSON', () => {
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

  const applyBtn = mkBtn('Применить сейчас', async () => {
    if (!parsedSnapshot) return;
    await onApply?.(resolveForMode(parsedSnapshot));
    dialog.close();
  }, 'primary');

  const promoteBtn = mkBtn('Сделать по умолчанию', async () => {
    if (!parsedSnapshot) return;
    await onPromoteDefaults?.(resolveForMode(parsedSnapshot));
    dialog.close();
  });

  const savePresetBtn = mkBtn('Сохранить как пресет', async () => {
    if (!parsedSnapshot?.appearance) return;
    const resolved = resolveForMode(parsedSnapshot);
    const name = presetName.value.trim() || ('Пресет ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    await onSavePreset?.(name, resolved.appearance);
    dialog.close();
  });

  presetRow.append(presetName, savePresetBtn);
  presetRow.hidden=!onSavePreset;
  promoteBtn.hidden=!onPromoteDefaults;

  const footer = document.createElement('div');
  footer.className = 'dialog-footer';
  const cancelBtn = mkBtn('Отмена', () => dialog.close());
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
