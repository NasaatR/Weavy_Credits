import {tr} from './settings-language.js';
import {dockIcon} from './dock-icon.js';
import {APPEARANCE} from './appearance.js';
import {sliderWithInput, segmentedControl, switchControl, colorControl} from './controls.js';
import {copySettingsControl} from './settings-snapshot.js';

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

export function appendAppearancePreset(presets, name, values) {
  // Match cleanSettings' persisted capacity without silently dropping either end.
  if (presets.length >= 20) throw Error(tr('Сохранено 20 пресетов. Удалите один, чтобы добавить новый.',
    'You have 20 presets. Delete one to save a new one.'));
  return [...presets, { id: 'custom-' + crypto.randomUUID(), name, values: APPEARANCE.snapshot(values) }];
}

export function appearanceSections(
  settings,
  { el, btn, actions, save, saveSettings, download, openSnapshot, registerFlush, onDraft, onPickerClose }
) {
  let value = APPEARANCE.snapshot(settings.appearance);
  let savedValue = APPEARANCE.snapshot(settings.appearance);
  let customPresets = APPEARANCE.sanitizePresets(settings.customPresets);
  let timer = null;
  let busy = 0;
  let activeSave, savedSeq = 0;
  let saveSeq = 0;
  let dirty = false;

  const status = el(
    'p',
    { class: 'appearance-status', role: 'status', 'aria-live': 'polite' },
    tr('Двойной клик по любому ползунку сбрасывает параметр к стандарту.', 'Double-click a slider to restore its default.')
  );

  const preview = el(
    'div',
    { id: 'dock-preview-box' },
    el('span', { class: 'value' }, tr('≈ 124 кр.', '≈ 124 cr.')),
    ...['report', 'settings'].map((s, i) =>
      el(
        'button',
        { type: 'button', 'data-wcr-role': i === 0 ? 'primary' : 'action', 'aria-label': [tr('Отчёт', 'Report'), tr('Настройки', 'Settings')][i] },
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

  const presetWrap = el('div', { class: 'preset-pills', role: 'group', 'aria-label': tr('Пресеты дока', 'Widget presets') });
  const customBadge = el('span', { class: 'badge preset-custom-badge', hidden: true }, tr('Изменён', 'Modified'));

  const updatePresets = async next => {
    if (savePresetBtn.disabled) return;
    savePresetBtn.disabled = true;
    presetWrap.inert = true;
    try {
      await saveSettings({customPresets:next}, {customPresets});
      customPresets = next;
      syncPresetBar();
    } finally {
      savePresetBtn.disabled = false;
      presetWrap.inert = false;
    }
  };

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
      const del = btn('×', () => updatePresets(customPresets.filter(x => x.id !== p.id)), 'preset-del-btn');
      del.title = tr(`Удалить пресет «${p.name}»`, `Delete preset “${p.name}”`);
      del.setAttribute('aria-label', del.title);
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

  const saveDraft = async () => {
    clearTimeout(timer);
    timer = null;
    // The worker serializes writes. Dispatch even during pagehide when an
    // earlier save has not replied yet, or the final draft may be lost.
    busy++;
    const seq = ++saveSeq;
    const snapshot = APPEARANCE.snapshot(value);
    status.dataset.state = 'saving';
    status.textContent = tr('Сохранение…', 'Saving…');
    try {
      await save(snapshot);
      if (seq > savedSeq) {
        savedSeq = seq;
        savedValue = snapshot;
      }
      if (seq === saveSeq) {
        dirty = false;
        status.dataset.state = 'ok';
        status.textContent = tr('✓ Сохранено', '✓ Saved');
      }
      return true;
    } catch (e) {
      if (seq === saveSeq) {
        status.dataset.state = 'error';
        status.textContent = tr('Не сохранено: ', 'Could not save · ') + e.message;
      }
      return false;
    } finally {
      busy--;
    }
  };
  const persist = () => (activeSave = saveDraft());

  const previewChange = (key, v) => {
    saveSeq++;
    value = APPEARANCE.snapshot({ ...value, [key]: v });
    paint();
    if (APPEARANCE.equal(value, savedValue) && !busy) {
      clearTimeout(timer);
      timer = null;
      dirty = false;
      status.dataset.state = 'ok';
      status.textContent = tr('✓ Сохранено', '✓ Saved');
      return;
    }
    dirty = true;
    status.dataset.state = 'dirty';
    status.textContent = tr('Есть несохранённые изменения…', 'Unsaved changes…');
    clearTimeout(timer);
    timer = setTimeout(persist, 260);
  };

  registerFlush?.(() => {
    if (dirty && (timer !== null || !busy)) return persist();
    return busy ? activeSave : undefined;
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
      onClose: onPickerClose,
      onPreview: hex => previewChange(key, hex),
      onCommit: hex => commitKey(key, hex),
      onReset: def => commitKey(key, def)
    });
    controls.set(key, ctrl);
    return ctrl.el;
  };

  const accentModeCtrl = segmentedControl({
    name: 'accentMode',
    label: tr('Акцент главной кнопки', 'Primary button'),
    value: value.accentMode,
    options: [
      { value: 'minimal', label: tr('Контур', 'Outline') },
      { value: 'normal', label: tr('Заливка', 'Fill') },
      { value: 'strong', label: tr('Все кнопки', 'All buttons') }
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
    label: tr('Копировать оформление', 'Copy appearance'),
    scope: 'appearance',
    getSettings: () => ({ ...settings, appearance: value }),
    getStatus: () => (dirty || busy ? 'pending' : 'saved'),
    download
  });

  // Both entry points use the same guarded preview and commit path.
  const pasteAppBtn = btn(tr('Вставить / импорт', 'Paste / import'), () => openSnapshot(pasteAppBtn));

  const savePresetBtn = btn(tr('+ В пресеты', '+ Save preset'), async () => {
    const name = tr('Мой стиль ', 'My style ') + (customPresets.length + 1);
    await updatePresets(appendAppearancePreset(customPresets, name, value));
    status.dataset.state = 'ok';
    status.textContent = tr(`✓ Пресет «${name}» сохранён`, `✓ Saved preset “${name}”`);
  });

  const dock = el(
    'section',
    { class: 'card section', id: 'dock-appearance' },
    el('h2', {}, tr('Оформление панели', 'Widget appearance')),
    el('p', { class: 'small muted' }, tr('Внешний вид плавающей панели внутри Weavy. Двойной клик по ползунку сбрасывает к стандарту; числовое поле принимает точные значения вне шкалы.', 'Double-click a slider to reset. Type exact values outside its range in the number field.')),
    el('div', { class: 'preset-toolbar' }, presetWrap),
    actions(
      copyApp.button,
      pasteAppBtn,
      savePresetBtn,
      btn(tr('Сбросить док', 'Reset widget'), () => resetKeys(APPEARANCE.dockKeys, false)),
      ...(settings.userDefaults?.appearance ? [btn(tr('Заводской док', 'Factory widget'), () => resetKeys(APPEARANCE.dockKeys, true))] : [])
    ),
    copyApp.status,
    el('div', { class: 'preview-stage' }, preview),
    el('p', { class: 'preview-caption' }, tr('Живой предпросмотр плавающей панели', 'Live widget preview')),
    el(
      'div',
      { class: 'appearance-grid' },
      color('accentColor', tr('Акцент дока', 'Widget accent'), { contrastAgainst: () => value.bgColor }),
      color('bgColor', tr('Фон дока', 'Widget background'), { preferNeutral: true, contrastAgainst: () => APPEARANCE.foreground(value.bgColor) }),
      slider('borderRadius', tr('Радиус углов', 'Corner radius'), 'px', 1),
      slider('dockButtonSize', tr('Размер кнопок', 'Button size'), 'px', 1),
      slider('dockOpacity', tr('Непрозрачность фона', 'Background opacity'), '%', 1),
      slider('dockBlur', tr('Размытие за доком', 'Background blur'), 'px', 1)
    ),
    accentModeCtrl.el,
    el('p', { class: 'small muted' }, tr('При непрозрачности 100% размытие скрыто фоном. Текст и кнопки остаются непрозрачными.', 'At 100% opacity, the background hides the blur. Text and buttons stay opaque.')),
    el(
      'details',
      {},
      el('summary', {}, tr('Тень и обводка', 'Shadow and border')),
      el(
        'div',
        { class: 'appearance-grid' },
        slider('dockShadow', tr('Сила тени', 'Shadow strength'), '%', 1, {
          toDisplay: v => +(v / 48 * 100).toPrecision(15),
          fromDisplay: d => d * 48 / 100,
          formatPrecision: 0
        }),
        slider('dockShadowSoftness', tr('Мягкость тени', 'Shadow softness'), 'px', 1),
        slider('dockShadowDirection', tr('Направление тени', 'Shadow direction'), '°', 1),
        slider('dockShadowDistance', tr('Смещение тени', 'Shadow offset'), 'px', 0.25, { formatPrecision: 2 }),
        slider('dockBorderWidth', tr('Толщина обводки', 'Border width'), 'px', 0.5, { formatPrecision: 2 }),
        color('dockBorderColor', tr('Цвет обводки', 'Border color')),
        slider('dockBorderOpacity', tr('Непрозрачность обводки', 'Border opacity'), '%', 1)
      )
    ),
    status
  );

  const patternSwitch = switchControl({
    name: 'settingsPatternEnabled',
    label: tr('Показывать точки на фоне', 'Show background dots'),
    checked: value.settingsPatternEnabled,
    hint: tr('Фоновая сетка в панели и на предпросмотре', 'Dot grid in the panel and preview'),
    onChange: checked => commitKey('settingsPatternEnabled', checked)
  });
  controls.set('settingsPatternEnabled', patternSwitch);

  const page = el(
    'section',
    { class: 'card section', id: 'page-appearance' },
    el('h2', {}, tr('Оформление страницы', 'Page appearance')),
    el('p', { class: 'small muted' }, settings.theme==='system'
      ?tr('Системная тема подбирает оттенки автоматически. Для ручной настройки выберите светлую или тёмную тему.', 'System theme picks shades automatically. Choose Light or Dark to adjust them.')
      :tr('Цвета страницы и отчёта сохраняются в оттенках серого.', 'Page and report backgrounds use neutral grays.')),
    el(
      'div',
      { class: 'appearance-grid' },
      ...(settings.theme==='system'?[]:[color('settingsBgColor', tr('Фон страницы', 'Page background'), { preferNeutral: true }),
      color('settingsPanelColor', tr('Карточки и верхняя панель', 'Cards and header'), { preferNeutral: true, contrastAgainst: () => APPEARANCE.foreground(value.settingsPanelColor) }),
      color('settingsAccentColor', tr('Акцент элементов', 'Control accent'), { preferNeutral: true, contrastAgainst: () => value.settingsPanelColor })]),
      slider('settingsPatternSpacing', tr('Шаг точек фона', 'Dot spacing'), 'px', 1),
      slider('settingsPatternOpacity', tr('Контраст точек', 'Dot contrast'), '%', 1)
    ),
    patternSwitch.el,
    actions(
      btn(tr('Сбросить страницу', 'Reset page'), () => resetKeys(APPEARANCE.pageKeys, false)),
      ...(settings.userDefaults?.appearance ? [btn(tr('Заводская страница', 'Factory page'), () => resetKeys(APPEARANCE.pageKeys, true))] : [])
    )
  );

  paint();
  return [dock, page];
}
