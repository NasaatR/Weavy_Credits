import {dockIcon} from './dock-icon.js';
import {APPEARANCE} from './appearance.js';
import {sliderWithInput, segmentedControl, switchControl, colorControl} from './controls.js';
import {copySettingsControl, openSettingsSnapshotDialog, promoteToUserDefaults} from './settings-snapshot.js';

export function applyPageAppearance(settings) {
  const a = APPEARANCE.effective(settings);
  const root = document.documentElement;
  const fg = APPEARANCE.foreground(a.settingsPanelColor);
  const bgFg = APPEARANCE.foreground(a.settingsBgColor);
  const isLight = fg !== '#ffffff';

  const tokens = {
    '--bg': a.settingsBgColor,
    '--surface': a.settingsPanelColor,
    '--surface2': `color-mix(in srgb, ${fg} 7%, ${a.settingsPanelColor})`,
    '--text': fg,
    '--muted': fg + 'a6',
    '--border': fg + '24',
    '--border-interactive': `color-mix(in srgb, ${fg} 48%, ${a.settingsPanelColor})`,
    '--accent': a.settingsAccentColor,
    '--accent-text': APPEARANCE.foreground(a.settingsAccentColor),
    '--pattern': a.settingsPatternEnabled
      ? `rgba(${APPEARANCE.rgb(bgFg).join(',')},${a.settingsPatternOpacity / 100})`
      : 'transparent',
    '--pattern-step': a.settingsPatternSpacing + 'px'
  };

  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v);
  root.classList.toggle('light', isLight);
  root.style.colorScheme = isLight ? 'light' : 'dark';
  if (document.body) document.body.classList.toggle('light', isLight);
  root.style.setProperty('--font', (settings.fontSize ?? 14) + 'px');
}

export function appearanceSections(
  settings,
  { el, btn, actions, save, saveSettings, download, onRefresh, registerFlush, onDraft }
) {
  let value = APPEARANCE.snapshot(settings.appearance);
  let savedValue = APPEARANCE.snapshot(settings.appearance);
  let customPresets = APPEARANCE.sanitizePresets(settings.customPresets);
  let timer = null;
  let busy = false;
  let pending = false;
  let saveSeq = 0;
  let dirty = false;

  const status = el(
    'p',
    { class: 'appearance-status', role: 'status', 'aria-live': 'polite' },
    'Двойной клик по любому ползунку сбрасывает параметр к стандарту.'
  );

  const preview = el(
    'div',
    { id: 'dock-preview-box' },
    el('span', { class: 'value' }, '≈ 124 кр.'),
    ...['report', 'settings'].map((s, i) =>
      el(
        'button',
        { type: 'button', 'data-wcr-role': i === 0 ? 'primary' : 'action', 'aria-label': ['Отчёт', 'Настройки'][i] },
        dockIcon(s)
      )
    )
  );

  const controls = new Map();

  const currentTheme = () => {
    const fg = APPEARANCE.foreground(value.settingsPanelColor);
    return fg === '#ffffff' ? 'dark' : 'light';
  };

  const getDefaultFor = key => {
    const promoted = settings.userDefaults?.appearance?.[key];
    if (promoted !== undefined) return promoted;
    if (key === 'settingsAccentColor') {
      return APPEARANCE.themeDefaults(currentTheme())[key];
    }
    if (key === 'settingsBgColor' || key === 'settingsPanelColor') {
      return APPEARANCE.themeDefaults(APPEARANCE.resolveTheme(settings.theme))[key];
    }
    return APPEARANCE.defaults[key];
  };

  const presetWrap = el('div', { class: 'preset-pills', role: 'group', 'aria-label': 'Пресеты дока' });
  const customBadge = el('span', { class: 'badge preset-custom-badge', hidden: true }, 'Изменён');

  const syncPresetBar = () => {
    const matched = APPEARANCE.detectPreset(value, customPresets, APPEARANCE.dockKeys);
    customBadge.hidden = !!matched;
    presetWrap.replaceChildren();

    for (const p of APPEARANCE.presets) {
      const active = matched?.id === p.id;
      const b = el(
        'button',
        {
          type: 'button',
          class: 'preset-pill' + (active ? ' is-active' : ''),
          'aria-pressed': String(active)
        },
        p.name
      );
      b.onclick = () => {
        // Apply dock keys only so user's Light/Dark page theme stays untouched.
        const next = { ...value };
        for (const k of APPEARANCE.dockKeys) next[k] = p.values[k];
        commitImmediate(next);
      };
      presetWrap.append(b);
    }

    for (const p of customPresets) {
      const active = matched?.id === p.id;
      const chip = el('span', { class: 'custom-preset-chip' });
      const b = el(
        'button',
        {
          type: 'button',
          class: 'preset-pill' + (active ? ' is-active' : ''),
          'aria-pressed': String(active)
        },
        p.name
      );
      b.onclick = () => commitImmediate({ ...value, ...p.values });
      const del = el(
        'button',
        {
          type: 'button',
          class: 'preset-del-btn',
          title: `Удалить пресет «${p.name}»`,
          'aria-label': `Удалить пресет ${p.name}`
        },
        '×'
      );
      del.onclick = async () => {
        customPresets = customPresets.filter(x => x.id !== p.id);
        settings.customPresets = customPresets;
        syncPresetBar();
        if (saveSettings) await saveSettings({ customPresets });
      };
      chip.append(b, del);
      presetWrap.append(chip);
    }
    presetWrap.append(customBadge);
  };

  const paint = () => {
    onDraft?.(value);
    APPEARANCE.apply(preview, APPEARANCE.effective({...settings,appearance:value}));
    applyPageAppearance({ ...settings, appearance: value });
    for (const [k, ctrl] of controls) {
      ctrl.setValue?.(value[k], { skipTextIfFocused: true });
      ctrl.setChecked?.(value[k]);
    }
    syncPresetBar();
  };

  const persist = async () => {
    clearTimeout(timer);
    timer = null;
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    pending = false;
    const seq = ++saveSeq;
    const snapshot = APPEARANCE.snapshot(value);
    status.dataset.state = 'saving';
    status.textContent = 'Сохранение…';
    try {
      await save(snapshot);
      savedValue = snapshot;
      if (seq === saveSeq) {
        dirty = false;
        status.dataset.state = 'ok';
        status.textContent = '✓ Сохранено';
      }
    } catch (e) {
      if (seq === saveSeq) {
        status.dataset.state = 'error';
        status.textContent = 'Не сохранено: ' + e.message;
      }
    } finally {
      busy = false;
      if (pending) persist();
    }
  };

  const previewChange = (key, v) => {
    saveSeq++;
    value = APPEARANCE.snapshot({ ...value, [key]: v });
    paint();
    if (APPEARANCE.equal(value, savedValue) && !busy) {
      clearTimeout(timer);
      timer = null;
      dirty = false;
      status.dataset.state = 'ok';
      status.textContent = '✓ Сохранено';
      return;
    }
    dirty = true;
    status.dataset.state = 'dirty';
    status.textContent = 'Есть несохранённые изменения…';
    clearTimeout(timer);
    timer = setTimeout(persist, 260);
  };

  registerFlush?.(() => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      if (dirty) return persist();
    }
  });

  const commitImmediate = nextValues => {
    clearTimeout(timer);
    timer = null;
    saveSeq++;
    value = APPEARANCE.snapshot(nextValues);
    dirty = true;
    paint();
    return persist();
  };

  const commitKey = (key, v) => commitImmediate({ ...value, [key]: v });

  const slider = (key, label, unit = 'px', step = 1, extra = {}) => {
    const [railMin, railMax] = APPEARANCE.rails[key];
    const [min, max] = APPEARANCE.bounds[key];
    const ctrl = sliderWithInput({
      name: key,
      label,
      value: value[key],
      getDefault: () => getDefaultFor(key),
      railMin,
      railMax,
      min,
      max,
      step,
      unit,
      ...extra,
      onPreview: raw => previewChange(key, raw),
      onCommit: raw => commitKey(key, raw),
      onReset: def => commitKey(key, def)
    });
    controls.set(key, ctrl);
    return ctrl.el;
  };

  const color = (key, label, extra = {}) => {
    const ctrl = colorControl({
      name: key,
      label,
      value: value[key],
      getDefault: () => getDefaultFor(key),
      ...extra,
      onPreview: hex => previewChange(key, hex),
      onCommit: hex => commitKey(key, hex),
      onReset: def => commitKey(key, def)
    });
    controls.set(key, ctrl);
    return ctrl.el;
  };

  const accentModeCtrl = segmentedControl({
    name: 'accentMode',
    label: 'Акцент главной кнопки',
    value: value.accentMode,
    options: [
      { value: 'minimal', label: 'Контур' },
      { value: 'normal', label: 'Заливка' },
      { value: 'strong', label: 'Все кнопки' }
    ],
    onChange: v => commitKey('accentMode', v)
  });
  controls.set('accentMode', accentModeCtrl);

  const resetKeys = (subset, useFactory = false) => {
    const next = { ...value };
    for (const k of subset) {
      if (useFactory) {
        next[k] = ['settingsBgColor', 'settingsPanelColor', 'settingsAccentColor'].includes(k)
          ? APPEARANCE.themeDefaults(APPEARANCE.resolveTheme(settings.theme))[k]
          : APPEARANCE.defaults[k];
      } else {
        next[k] = getDefaultFor(k);
      }
    }
    return commitImmediate(next);
  };

  const copyApp = copySettingsControl({
    label: 'Копировать оформление',
    scope: 'appearance',
    getSettings: () => ({ ...settings, appearance: value }),
    getStatus: () => (dirty || busy ? 'pending' : 'saved'),
    download
  });

  const pasteAppBtn = btn('Вставить / импорт', () => {
    openSettingsSnapshotDialog({
      currentSettings: { ...settings, appearance: value },
      getStatus: () => (dirty || busy ? 'pending' : 'saved'),
      download,
      triggerBtn: pasteAppBtn,
      onApply: async parsed => {
        if (parsed.general && saveSettings) {
          await saveSettings({ ...parsed.general, ...(parsed.appearance ? { appearance: parsed.appearance } : {}) });
          onRefresh?.();
          return;
        }
        if (parsed.appearance) {
          await commitImmediate(parsed.appearance);
          value = APPEARANCE.snapshot(parsed.appearance);
          paint();
        }
      },
      onPromoteDefaults: async parsed => {
        const userDefaults = promoteToUserDefaults({ ...settings, appearance: value }, parsed);
        const patch = { userDefaults };
        if (parsed.general) Object.assign(patch, parsed.general);
        if (parsed.appearance) patch.appearance = parsed.appearance;
        if (saveSettings) await saveSettings(patch);
        settings.userDefaults = userDefaults;
        if (parsed.general) {
          onRefresh?.();
          return;
        }
        if (parsed.appearance) await commitImmediate(parsed.appearance);
        else paint();
      },
      onSavePreset: async (name, app) => {
        const nextPreset = { id: 'custom-' + crypto.randomUUID(), name, values: APPEARANCE.snapshot(app) };
        customPresets = APPEARANCE.sanitizePresets([...customPresets, nextPreset]).slice(0, 20);
        settings.customPresets = customPresets;
        if (saveSettings) await saveSettings({ customPresets, appearance: app });
        value = APPEARANCE.snapshot(app);
        paint();
      }
    });
  });

  const savePresetBtn = btn('+ В пресеты', async () => {
    const name = 'Мой стиль ' + (customPresets.length + 1);
    const nextPreset = { id: 'custom-' + crypto.randomUUID(), name, values: APPEARANCE.snapshot(value) };
    customPresets = APPEARANCE.sanitizePresets([...customPresets, nextPreset]).slice(0, 20);
    settings.customPresets = customPresets;
    syncPresetBar();
    if (saveSettings) await saveSettings({ customPresets });
    status.dataset.state = 'ok';
    status.textContent = `✓ Пресет «${name}» сохранён`;
  });

  const dock = el(
    'section',
    { class: 'card section', id: 'dock-appearance' },
    el('h2', {}, 'Оформление панели'),
    el('p', { class: 'small muted' }, 'Внешний вид плавающей панели внутри Weavy. Двойной клик по ползунку сбрасывает к стандарту; числовое поле принимает точные значения вне шкалы.'),
    el('div', { class: 'preset-toolbar' }, presetWrap),
    actions(
      copyApp.button,
      pasteAppBtn,
      savePresetBtn,
      btn('Сбросить док', () => resetKeys(APPEARANCE.dockKeys, false)),
      ...(settings.userDefaults?.appearance ? [btn('Заводской док', () => resetKeys(APPEARANCE.dockKeys, true))] : [])
    ),
    copyApp.status,
    el('div', { class: 'preview-stage' }, preview),
    el('p', { class: 'preview-caption' }, 'Живой предпросмотр плавающей панели'),
    el(
      'div',
      { class: 'appearance-grid' },
      color('accentColor', 'Акцент дока', { contrastAgainst: () => value.bgColor }),
      color('bgColor', 'Фон дока', { preferNeutral: true, contrastAgainst: () => APPEARANCE.foreground(value.bgColor) }),
      slider('borderRadius', 'Радиус углов', 'px', 1),
      slider('dockButtonSize', 'Размер кнопок', 'px', 1),
      slider('dockOpacity', 'Непрозрачность фона', '%', 1),
      slider('dockBlur', 'Размытие за доком', 'px', 1)
    ),
    accentModeCtrl.el,
    el('p', { class: 'small muted' }, 'При непрозрачности 100% размытие скрыто фоном. Текст и кнопки остаются непрозрачными.'),
    el(
      'details',
      {},
      el('summary', {}, 'Тень и обводка'),
      el(
        'div',
        { class: 'appearance-grid' },
        slider('dockShadow', 'Сила тени', '%', 1, {
          toDisplay: v => +(v / 48 * 100).toPrecision(15),
          fromDisplay: d => d * 48 / 100,
          formatPrecision: 0
        }),
        slider('dockShadowSoftness', 'Мягкость тени', 'px', 1),
        slider('dockShadowDirection', 'Направление тени', '°', 1),
        slider('dockShadowDistance', 'Смещение тени', 'px', 0.25, { formatPrecision: 2 }),
        slider('dockBorderWidth', 'Толщина обводки', 'px', 0.5, { formatPrecision: 2 }),
        color('dockBorderColor', 'Цвет обводки'),
        slider('dockBorderOpacity', 'Непрозрачность обводки', '%', 1)
      )
    ),
    status
  );

  const patternSwitch = switchControl({
    name: 'settingsPatternEnabled',
    label: 'Показывать точки на фоне',
    checked: value.settingsPatternEnabled,
    hint: 'Фоновая сетка в панели и на предпросмотре',
    onChange: checked => commitKey('settingsPatternEnabled', checked)
  });
  controls.set('settingsPatternEnabled', patternSwitch);

  const page = el(
    'section',
    { class: 'card section', id: 'page-appearance' },
    el('h2', {}, 'Оформление страницы'),
    el('p', { class: 'small muted' }, settings.theme==='system'
      ?'Системная тема подбирает оттенки автоматически. Для ручной настройки выберите светлую или тёмную тему.'
      :'Цвета страницы и отчёта сохраняются в оттенках серого.'),
    el(
      'div',
      { class: 'appearance-grid' },
      ...(settings.theme==='system'?[]:[color('settingsBgColor', 'Фон страницы', { preferNeutral: true }),
      color('settingsPanelColor', 'Карточки и верхняя панель', { preferNeutral: true, contrastAgainst: () => APPEARANCE.foreground(value.settingsPanelColor) }),
      color('settingsAccentColor', 'Акцент элементов', { preferNeutral: true, contrastAgainst: () => value.settingsPanelColor })]),
      slider('settingsPatternSpacing', 'Шаг точек фона', 'px', 1),
      slider('settingsPatternOpacity', 'Контраст точек', '%', 1)
    ),
    patternSwitch.el,
    actions(
      btn('Сбросить страницу', () => resetKeys(APPEARANCE.pageKeys, false)),
      ...(settings.userDefaults?.appearance ? [btn('Заводская страница', () => resetKeys(APPEARANCE.pageKeys, true))] : [])
    )
  );

  paint();
  return [dock, page];
}
