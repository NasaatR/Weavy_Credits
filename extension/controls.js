import {tr} from './settings-language.js';
import {APPEARANCE} from './appearance.js';
import {ignoredKey, plainKey} from './keyboard.js';

let nextControlId = 0;
let activeColorClose = null;

export function closeActiveColorPicker() {
  activeColorClose?.();
}

export function middleTruncate(text, maxLen = 42) {
  const str = String(text ?? '');
  if (str.length <= maxLen || maxLen < 10) return str;
  const dot = str.lastIndexOf('.');
  const hasExt = dot > 0 && str.length - dot <= 10 && !str.slice(dot).includes('/');
  const ext = hasExt ? str.slice(dot) : '';
  const tailKeep = Math.max(6, ext.length + 5);
  const headKeep = Math.max(6, maxLen - tailKeep - 1);
  if (headKeep + tailKeep + 1 >= str.length) return str;
  return str.slice(0, headKeep) + '…' + str.slice(str.length - tailKeep);
}

export function floatingPosition(anchor, viewport, width = 264, height = 270) {
  const margin = 8, gap = 6;
  const w = Math.min(width, Math.max(180, viewport.width - margin * 2));
  const below = Math.max(0, viewport.height - anchor.bottom - gap - margin);
  const above = Math.max(0, anchor.top - gap - margin);
  const up = below < height && above > below;
  const availHeight = up ? above : below;
  const left = Math.min(Math.max(margin, anchor.left), Math.max(margin, viewport.width - w - margin));
  const maxHeightLimit = Math.max(120, Math.min(420, viewport.height - margin * 2));
  const usedHeight = Math.min(height, Math.max(120, Math.min(maxHeightLimit, availHeight)));
  const maxTop = Math.max(margin, viewport.height - usedHeight - margin);
  const rawTop = up ? anchor.top - gap - usedHeight : anchor.bottom + gap;
  const top = Math.min(maxTop, Math.max(margin, rawTop));
  const maxHeight = Math.max(120, Math.min(maxHeightLimit, up ? (anchor.top - gap - top) : (viewport.height - top - margin)));
  return { left, top, width: w, maxHeight, placement: up ? 'above' : 'below' };
}

export function showCopied(button) {
  if (!button?.isConnected) return;
  button.querySelector('.copy-check')?.remove();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'copy-check');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M4 12.5 9.5 18 20 6');
  path.setAttribute('pathLength', '1');
  svg.append(path);
  button.append(svg);
  setTimeout(() => svg.remove(), 1500).unref?.();
}

export function copyTextWithFallback({
  getText,
  filename = 'export.json',
  download,
  triggerBtn,
  statusEl,
  onSuccess,
  dialogTitle = tr('Копирование JSON', 'Copy JSON'),
  okMessage = tr('Скопировано в буфер обмена (Ctrl+V).', 'Copied to clipboard (Ctrl+V).'),
  pendingMessage = tr('Подготовка…', 'Preparing…')
}) {
  let busy = false;
  const write = text => {
    if (typeof globalThis.navigator?.clipboard?.writeText !== 'function') {
      return Promise.reject(Error('Clipboard unavailable'));
    }
    return navigator.clipboard.writeText(text);
  };
  const setStatus = (state, msg) => {
    if (state === 'ok') {
      showCopied(triggerBtn);
      onSuccess?.();
    }
    if (!statusEl) return;
    statusEl.dataset.copyFeedback = state;
    statusEl.dataset.state = state;
    statusEl.textContent = msg;
  };
  const showFallback = text => {
    const id = 'copy-fallback-title-' + (++nextControlId);
    const dialog = document.createElement('dialog');
    dialog.className = 'diagnostics-dialog';
    dialog.setAttribute('aria-labelledby', id);

    const h2 = document.createElement('h2');
    h2.id = id;
    h2.textContent = dialogTitle;

    const hint = document.createElement('p');
    hint.className = 'small muted';
    hint.setAttribute('role', 'status');
    hint.textContent = tr('Браузер не дал скопировать автоматически. Текст выделен: нажмите Ctrl+C или попробуйте ещё раз.', 'Automatic copy is unavailable. Press Ctrl+C on the selected text or retry.');

    const area = document.createElement('textarea');
    area.className = 'diagnostics-text';
    area.setAttribute('readonly', '');
    area.setAttribute('spellcheck', 'false');
    area.setAttribute('aria-label', dialogTitle);
    area.value = text;

    const actions = document.createElement('div');
    actions.className = 'actions';

    const mkBtn = (label, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      if (cls) b.className = cls;
      b.textContent = label;
      return b;
    };

    const retry = mkBtn(tr('Копировать ещё раз', 'Retry copy'), 'primary');
    const format = filename.endsWith('.txt') ? 'TXT' : 'JSON';
    const save = mkBtn(tr('Скачать ', 'Download ') + format);
    const close = mkBtn(tr('Закрыть', 'Close'));
    const select = () => { area.focus?.(); area.select?.(); };

    retry.onclick = async () => {
      if (retry.disabled) return;
      retry.disabled = true;
      try {
        await write(text);
        if (!dialog.isConnected) return;
        setStatus('ok', okMessage);
        dialog.close();
      } catch {
        if (!dialog.isConnected) return;
        hint.textContent = tr('Копирование заблокировано. Нажмите Ctrl+C в выделенном тексте.', 'Copy blocked. Press Ctrl+C on the selected text.');
        select();
      } finally {
        retry.disabled = false;
      }
    };
    save.onclick = () => download?.(filename, text);
    close.onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (triggerBtn && triggerBtn.isConnected) {
        triggerBtn.focus?.({ preventScroll: true });
      } else if (!document.querySelector('dialog[open]') && (!document.activeElement || document.activeElement === document.body)) {
        (document.querySelector('.topnav button.active') || document.querySelector('#main'))?.focus?.({ preventScroll: true });
      }
    }, { once: true });

    actions.append(retry, ...(download ? [save] : []), close);
    dialog.append(h2, hint, area, actions);
    document.body.append(dialog);
    dialog.showModal();
    select();
  };

  return async () => {
    if (busy || triggerBtn?.disabled) return;
    busy = true;
    const detached = triggerBtn?.isConnected ? () => !triggerBtn.isConnected : () => false;
    if (triggerBtn) {
      triggerBtn.querySelector('.copy-check')?.remove();
      triggerBtn.disabled = true;
      triggerBtn.setAttribute('aria-busy', 'true');
    }
    setStatus('busy', pendingMessage);
    try {
      const text = await getText();
      if (detached()) return;
      if (!text || typeof text !== 'string') throw Error(tr('Пустые данные', 'No data'));
      try {
        await write(text);
        if (detached()) return;
        setStatus('ok', okMessage);
      } catch {
        if (detached()) return;
        setStatus('error', tr('Автокопирование недоступно. Данные открыты для ручного копирования.', 'Automatic copy unavailable. Copy the selected text manually.'));
        showFallback(text);
      }
    } catch (e) {
      setStatus('error', e?.message || tr('Не удалось подготовить данные.', 'Could not prepare the data.'));
    } finally {
      busy = false;
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.removeAttribute('aria-busy');
      }
    }
  };
}

/**
 * Paired range slider + unbounded exact numeric input + unit + double-click slider reset.
 * Double-clicking the slider resets to default while double-clicking inside the numeric
 * input preserves standard text selection.
 */
export function sliderWithInput({
  name,
  label,
  value,
  defaultValue,
  getDefault = () => defaultValue,
  railMin,
  railMax,
  min = -Infinity,
  max = Infinity,
  step = 1,
  integer = false,
  unit = '',
  toDisplay = null,
  fromDisplay = null,
  formatPrecision = 2,
  onPreview,
  onCommit,
  onReset
}) {
  const uid = 'slider-' + (++nextControlId);
  const hasCustomDisplay = typeof toDisplay === 'function';
  const mapToDisplay = hasCustomDisplay ? toDisplay : v => v;
  const mapFromDisplay = typeof fromDisplay === 'function' ? fromDisplay : d => d;
  const normZero = n => (Object.is(n, -0) ? 0 : n);
  const clampRaw = v => normZero(Math.min(max, Math.max(min, v)));
  const cleanNum = (n, prec = formatPrecision) => {
    if (!Number.isFinite(n)) return 0;
    const p = 10 ** prec;
    return normZero(Math.round(n * p) / p);
  };
  const cleanDisplay = normZero;

  const dispRailMin = cleanNum(mapToDisplay(railMin));
  const dispRailMax = cleanNum(mapToDisplay(railMax));
  const dispMin = Number.isFinite(min) ? cleanDisplay(mapToDisplay(min)) : -Infinity;
  const dispMax = Number.isFinite(max) ? cleanDisplay(mapToDisplay(max)) : Infinity;

  const hasValidNum = v => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  let currentRaw = clampRaw(hasValidNum(value) ? Number(value) : getDefault());
  let lastCommittedRaw = currentRaw;
  let hasPendingInput = false;
  let isDragging = false;
  let ignoreNextChange = false;
  let resetFence = false;
  let resetGeneration = 0;
  let dragStartGen = 0;

  const root = document.createElement('div');
  root.className = 'slider-control';
  root.dataset.controlName = name;

  const head = document.createElement('div');
  head.className = 'slider-head';

  const labelEl = document.createElement('label');
  labelEl.setAttribute('for', uid + '-num');
  labelEl.textContent = label;

  const meta = document.createElement('div');
  meta.className = 'slider-meta';

  const extBadge = document.createElement('span');
  extBadge.className = 'badge extended-badge';
  extBadge.textContent = tr('вне шкалы', 'outside range');
  extBadge.title = tr(`Значение выходит за базовую шкалу ползунка (${dispRailMin}–${dispRailMax}${unit ? ' ' + unit : ''})`, `Outside the default slider range (${dispRailMin}–${dispRailMax}${unit ? ' ' + unit : ''})`);
  extBadge.hidden = true;

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'reset-icon-btn';
  resetBtn.textContent = '↺';
  resetBtn.title = tr(`Сбросить «${label}» по умолчанию`, `Reset “${label}” to default`);
  resetBtn.setAttribute('aria-label', tr(`Сбросить ${label} по умолчанию`, `Reset ${label} to default`));

  meta.append(extBadge, resetBtn);
  head.append(labelEl, meta);

  const row = document.createElement('div');
  row.className = 'slider-row';

  const rangeInput = document.createElement('input');
  rangeInput.type = 'range';
  rangeInput.id = uid + '-range';
  rangeInput.name = name + '_slider';
  rangeInput.min = String(dispRailMin);
  rangeInput.max = String(dispRailMax);
  rangeInput.step = String(step);
  rangeInput.title = tr('Двойной клик по ползунку — сбросить к стандартному значению', 'Double-click to reset');
  rangeInput.setAttribute('aria-label', tr(`${label} (ползунок, двойной клик сбрасывает)`, `${label} (slider, double-click to reset)`));

  const numWrap = document.createElement('div');
  numWrap.className = 'num-unit-wrap';

  const numInput = document.createElement('input');
  // Text + inputmode keeps comma decimals and incomplete typed drafts intact
  // on both EN and RU layouts. The rail owns keyboard stepping.
  numInput.type = 'text';
  numInput.autocomplete = 'off';
  numInput.id = uid + '-num';
  numInput.name = name;
  numInput.step = 'any';
  numInput.setAttribute('inputmode', 'decimal');
  numInput.setAttribute('aria-label', `${label}${unit ? ', ' + unit : ''}`);
  if (Number.isFinite(dispMin) && dispMin >= 0) numInput.min = String(dispMin);
  // Deliberately omit restrictive `max` so user can enter valid values beyond rail convenience.

  numWrap.append(numInput);
  if (unit) {
    const unitEl = document.createElement('span');
    unitEl.className = 'unit';
    unitEl.textContent = unit;
    unitEl.setAttribute('aria-hidden', 'true');
    numWrap.append(unitEl);
  }

  row.append(rangeInput, numWrap);
  root.append(head, row);

  const isAtDefault = (raw = currentRaw) => raw === getDefault();

  const syncRailBounds = (dispVal, shrinkIfInRange = true) => {
    const curMin = Number(rangeInput.min);
    const curMax = Number(rangeInput.max);
    let nextMin = shrinkIfInRange ? dispRailMin : Math.min(curMin, dispRailMin);
    let nextMax = shrinkIfInRange ? dispRailMax : Math.max(curMax, dispRailMax);
    if (dispVal < nextMin) nextMin = dispVal;
    if (dispVal > nextMax) nextMax = dispVal;
    rangeInput.min = String(nextMin);
    rangeInput.max = String(nextMax);
    const rem = step > 0 ? Math.abs(((dispVal - dispRailMin) / step) - Math.round((dispVal - dispRailMin) / step)) : 0;
    rangeInput.step = rem > Number.EPSILON ? 'any' : String(step);
    const extended = dispVal < dispRailMin || dispVal > dispRailMax;
    extBadge.hidden = !extended;
    root.dataset.extended = extended ? 'true' : 'false';
  };

  const syncVisuals = (raw, { skipTextIfFocused = true, shrinkRail = true } = {}) => {
    currentRaw = clampRaw(raw);
    const disp = cleanDisplay(mapToDisplay(currentRaw));
    syncRailBounds(disp, shrinkRail);
    rangeInput.value = String(disp);
    if (!skipTextIfFocused || document.activeElement !== numInput) {
      numInput.value = String(disp);
      numInput.removeAttribute('aria-invalid');
    }
    resetBtn.disabled = isAtDefault(currentRaw);
  };

  const performReset = () => {
    resetGeneration++;
    isDragging = false;
    hasPendingInput = false;
    ignoreNextChange = true;
    resetFence = true;
    queueMicrotask(() => {
      ignoreNextChange = false;
      dragStartGen = resetGeneration;
    });
    const def = clampRaw(getDefault());
    lastCommittedRaw = def;
    syncVisuals(def, { skipTextIfFocused: false, shrinkRail: true });
    if (onReset) onReset(def);
    else onCommit?.(def);
  };

  // Pointer & keyboard reset guards against pointerup/change race conditions.
  rangeInput.addEventListener('pointerdown', () => {
    resetFence = false;
    isDragging = true;
    ignoreNextChange = false;
    dragStartGen = resetGeneration;
  });
  rangeInput.setAttribute('aria-keyshortcuts','Delete');
  rangeInput.title += tr(' · Delete с клавиатуры', ' · Delete key');
  rangeInput.addEventListener('keydown', e => {
    if (!plainKey(e)) return;
    if (e.code==='Delete') {
      e.preventDefault();
      performReset();
      return;
    }
    resetFence = false;
    ignoreNextChange = false;
    dragStartGen = resetGeneration;
  });
  rangeInput.addEventListener('pointerup', () => {
    isDragging = false;
  });
  rangeInput.addEventListener('pointercancel', () => {
    isDragging = false;
  });
  rangeInput.addEventListener('input', () => {
    if (ignoreNextChange || (isDragging && dragStartGen !== resetGeneration)) return;
    resetFence = false;
    const disp = Number(rangeInput.value);
    if (!Number.isFinite(disp)) return;
    const raw = clampRaw(mapFromDisplay(disp));
    currentRaw = raw;
    if (document.activeElement !== numInput) {
      numInput.value = String(cleanDisplay(disp));
      numInput.removeAttribute('aria-invalid');
    }
    resetBtn.disabled = isAtDefault(currentRaw);
    onPreview?.(currentRaw);
  });
  rangeInput.addEventListener('change', () => {
    isDragging = false;
    if (resetFence || ignoreNextChange || dragStartGen !== resetGeneration) {
      ignoreNextChange = false;
      syncVisuals(lastCommittedRaw,{skipTextIfFocused:false});
      return;
    }
    const disp = Number(rangeInput.value);
    if (!Number.isFinite(disp)) return;
    const raw = clampRaw(mapFromDisplay(disp));
    hasPendingInput = false;
    lastCommittedRaw = raw;
    syncVisuals(raw, { skipTextIfFocused: false, shrinkRail: true });
    onCommit?.(currentRaw);
  });
  rangeInput.addEventListener('dblclick', e => {
    e.preventDefault();
    performReset();
  });

  // Never attach dblclick reset to numInput — double-click inside numeric field selects text!
  // Prevent mouse wheel from accidentally mutating focused numeric values while scrolling.
  numInput.addEventListener('wheel', e => {
    if (document.activeElement === numInput) e.preventDefault();
  }, { passive: false });
  const parseDraft = () => {
    const raw = numInput.value.trim().replace(',', '.');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null;
    const parsed=Number(raw);
    if (!Number.isFinite(parsed) || (parsed===0 && /[1-9]/.test(raw.split(/e/i)[0]))) return null;
    const value = normZero(mapFromDisplay(parsed));
    return Number.isFinite(value) && value>=min && value<=max &&
      (!integer || Number.isSafeInteger(value)) ? value : null;
  };
  const revert = () => {
    const changed = currentRaw !== lastCommittedRaw;
    hasPendingInput = false;
    syncVisuals(lastCommittedRaw,{skipTextIfFocused:false});
    if (changed) onPreview?.(currentRaw);
  };
  numInput.addEventListener('input', () => {
    hasPendingInput = true;
    const raw = parseDraft();
    if (raw === null) {
      numInput.setAttribute('aria-invalid','true');
      resetBtn.disabled = false;
      return;
    }
    numInput.removeAttribute('aria-invalid');
    syncVisuals(raw);
    onPreview?.(raw);
  });

  const commitNumeric = () => {
    if (!hasPendingInput && numInput.value === String(mapToDisplay(lastCommittedRaw))) return;
    const raw = parseDraft();
    if (raw === null) { revert(); return; }
    resetFence = false;
    hasPendingInput=false;
    const changed=raw!==lastCommittedRaw;
    lastCommittedRaw=raw;
    syncVisuals(raw,{skipTextIfFocused:false});
    if(changed)onCommit?.(raw);
  };
  numInput.addEventListener('change', commitNumeric);
  numInput.addEventListener('blur', commitNumeric);
  numInput.addEventListener('keydown', e => {
    if(!plainKey(e))return;
    const key=e.code;
    if (key==='Enter'||key==='NumpadEnter') {
      e.preventDefault();
      commitNumeric();
    } else if (key==='Escape' && (hasPendingInput||numInput.hasAttribute('aria-invalid'))) {
      e.preventDefault();
      e.stopPropagation();
      revert();
      numInput.select?.();
    }
  });

  resetBtn.addEventListener('click', () => {
    performReset();
  });

  syncVisuals(currentRaw, { skipTextIfFocused: false, shrinkRail: true });

  return {
    el: root,
    input: numInput,
    range: rangeInput,
    resetButton: resetBtn,
    getValue: () => currentRaw,
    setValue: (v, opts) => {
      if (opts?.skipTextIfFocused === false) hasPendingInput = false;
      syncVisuals(hasValidNum(v) ? Number(v) : getDefault(), opts);
      if (!hasPendingInput) lastCommittedRaw = currentRaw;
    },
    reset: performReset
  };
}

/**
 * Accessible segmented / radio group for 2-5 mutually exclusive choices.
 */
export function segmentedControl({
  name,
  label,
  value,
  options,
  layout = 'segmented',
  onChange
}) {
  const group = document.createElement('fieldset');
  group.className = layout === 'cards' ? 'radio-cards-fieldset' : 'segmented-fieldset';

  if (label) {
    const legend = document.createElement('legend');
    legend.className = 'field-legend';
    legend.textContent = label;
    group.append(legend);
  }

  const wrap = document.createElement('div');
  wrap.className = layout === 'cards' ? 'radio-cards' : 'segmented-group';
  wrap.setAttribute('role', 'radiogroup');
  if (label) wrap.setAttribute('aria-label', label);

  const inputs = [];
  let current = value;

  const setValue = next => {
    current = next;
    for (const r of inputs) {
      const checked = r.value === String(next);
      r.checked = checked;
      if (checked) r.setAttribute('checked', '');
      else r.removeAttribute('checked');
      r.closest('label')?.classList.toggle('is-active', checked);
    }
  };

  for (const opt of options) {
    const optVal = String(opt.value);
    const pill = document.createElement('label');
    pill.className = 'radio-pill' + (optVal === String(value) ? ' is-active' : '');

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.value = optVal;
    radio.checked = optVal === String(value);
    if (radio.checked) radio.setAttribute('checked', '');

    const textWrap = document.createElement('span');
    textWrap.className = 'radio-pill-text';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'radio-pill-title';
    titleSpan.textContent = opt.label;
    textWrap.append(titleSpan);
    if (opt.hint) {
      const hintSpan = document.createElement('small');
      hintSpan.className = 'radio-pill-hint';
      hintSpan.textContent = opt.hint;
      textWrap.append(hintSpan);
    }

    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      setValue(opt.value);
      onChange?.(opt.value);
    });

    pill.append(radio, textWrap);
    wrap.append(pill);
    inputs.push(radio);
  }

  group.append(wrap);

  return {
    el: group,
    inputs,
    getValue: () => current,
    setValue
  };
}

/**
 * Accessible instant toggle switch (role="switch").
 */
export function switchControl({ name, label, checked, hint = '', onChange }) {
  const row = document.createElement('label');
  row.className = 'switch-row';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.name = name;
  input.className = 'switch-input';
  input.setAttribute('role', 'switch');
  input.checked = !!checked;
  input.setAttribute('aria-checked', String(!!checked));

  const track = document.createElement('span');
  track.className = 'switch-track';
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('span');
  thumb.className = 'switch-thumb';
  track.append(thumb);

  const copy = document.createElement('span');
  copy.className = 'switch-copy';
  const title = document.createElement('span');
  title.className = 'switch-label';
  title.textContent = label;
  copy.append(title);
  if (hint) {
    const sub = document.createElement('small');
    sub.className = 'switch-hint';
    sub.textContent = hint;
    copy.append(sub);
  }

  input.addEventListener('change', () => {
    input.setAttribute('aria-checked', String(input.checked));
    onChange?.(input.checked);
  });

  row.append(copy, input, track);

  return {
    el: row,
    input,
    setChecked: v => {
      input.checked = !!v;
      input.setAttribute('aria-checked', String(!!v));
    }
  };
}

const NEUTRAL_SWATCHES = ['#0f0f0f', '#141414', '#1e1e1e', '#2b2b2b', '#404040', '#737373', '#a3a3a3', '#d4d4d4', '#f4f4f4', '#ffffff'];

/**
 * Compact color control: clickable swatch + editable HEX/RGB/HSL/OKLCH input + reset button,
 * expanding on demand into a theme-matched neutral monochrome popover picker.
 */
export function colorControl({
  name,
  label,
  value,
  defaultValue,
  getDefault = () => defaultValue,
  preferNeutral = false,
  contrastAgainst = null,
  onClose,
  onPreview,
  onCommit,
  onReset
}) {
  const uid = 'color-' + (++nextControlId);
  let currentHex = APPEARANCE.neutral(value) || getDefault();
  let lastCommittedHex = currentHex.toLowerCase();
  let hasPendingColorText = false;
  let format = 'hex';
  let open = false;
  let listening = false;
  let moveFrame = null;

  const root = document.createElement('div');
  root.className = 'color-control';
  root.dataset.controlName = name;

  const head = document.createElement('div');
  head.className = 'slider-head';
  const lbl = document.createElement('label');
  lbl.setAttribute('for', uid + '-text');
  lbl.textContent = label;

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'reset-icon-btn';
  resetBtn.textContent = '↺';
  resetBtn.title = tr(`Сбросить «${label}» по умолчанию`, `Reset “${label}” to default`);
  resetBtn.setAttribute('aria-label', tr(`Сбросить ${label} по умолчанию`, `Reset ${label} to default`));

  head.append(lbl, resetBtn);

  const inline = document.createElement('div');
  inline.className = 'color-inline';

  const swatchBtn = document.createElement('button');
  swatchBtn.type = 'button';
  swatchBtn.className = 'color-swatch';
  swatchBtn.setAttribute('aria-label', tr(`${label}: открыть палитру`, `${label} · open palette`));
  swatchBtn.setAttribute('aria-expanded', 'false');
  swatchBtn.setAttribute('aria-haspopup', 'dialog');
  swatchBtn.setAttribute('aria-controls', uid + '-popover');

  const textInput = document.createElement('input');
  textInput.type = 'text';
  textInput.id = uid + '-text';
  textInput.name = name;
  textInput.className = 'color-text-input';
  textInput.setAttribute('spellcheck', 'false');
  textInput.setAttribute('autocomplete', 'off');
  textInput.setAttribute('aria-label', tr(`${label} (HEX, RGB, HSL или OKLCH)`, `${label} (HEX, RGB, HSL or OKLCH)`));

  // Hidden native fallback picker inside popover trigger
  const nativeInput = document.createElement('input');
  nativeInput.type = 'color';
  nativeInput.className = 'sr-only-color';
  nativeInput.tabIndex = -1;
  nativeInput.setAttribute('aria-hidden', 'true');

  inline.append(swatchBtn, textInput);
  root.append(head, inline);

  // Themed Popover Picker
  const popover = document.createElement('div');
  popover.id = uid + '-popover';
  popover.className = 'color-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-modal', 'true');
  popover.setAttribute('aria-label', tr(`Палитра: ${label}`, `Palette · ${label}`));
  popover.hidden = true;

  const formatRow = document.createElement('div');
  formatRow.className = 'color-format-row';
  const formatBtns = new Map();
  for (const [fmtId, fmtLabel] of [['hex', 'HEX'], ['rgb', 'RGB'], ['hsl', 'HSL'], ['oklch', 'OKLCH']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mini-pill' + (fmtId === format ? ' is-active' : '');
    b.textContent = fmtLabel;
    b.setAttribute('aria-pressed', String(fmtId === format));
    b.onclick = () => {
      format = fmtId;
      for (const [k, btn] of formatBtns) {
        btn.classList.toggle('is-active', k === format);
        btn.setAttribute('aria-pressed', String(k === format));
      }
      textInput.value = APPEARANCE.formatColor(currentHex, format);
    };
    formatBtns.set(fmtId, b);
    formatRow.append(b);
  }

  const swatchesTitle = document.createElement('span');
  swatchesTitle.className = 'color-pop-label';
  swatchesTitle.textContent = tr('Оттенки серого · R=G=B', 'Grays · R=G=B');

  const swatchGrid = document.createElement('div');
  swatchGrid.className = 'swatch-grid';
  const swatchChips = [];
  for (const hex of NEUTRAL_SWATCHES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'swatch-chip';
    chip.style.background = hex;
    chip.dataset.hex = hex;
    chip.title = hex;
    chip.setAttribute('aria-label', tr('Выбрать цвет ', 'Choose color ') + hex);
    chip.onclick = () => {
      applyHex(hex, true);
    };
    swatchGrid.append(chip);
    swatchChips.push(chip);
  }
  swatchGrid.addEventListener('keydown', e => {
    if (!plainKey(e)) return;
    const idx = swatchChips.indexOf(document.activeElement);
    if (idx < 0) return;
    let next = -1;
    if (e.code === 'ArrowRight') next = (idx + 1) % swatchChips.length;
    else if (e.code === 'ArrowLeft') next = (idx - 1 + swatchChips.length) % swatchChips.length;
    else if (e.code === 'ArrowDown') next = Math.min(swatchChips.length - 1, idx + 5);
    else if (e.code === 'ArrowUp') next = Math.max(0, idx - 5);
    else if (e.code === 'Home') next = 0;
    else if (e.code === 'End') next = swatchChips.length - 1;
    if (next >= 0) {
      e.preventDefault();
      swatchChips[next].focus?.();
    }
  });

  const hslSliders = document.createElement('div');
  hslSliders.className = 'color-hsl-sliders';

  const mkHslRow = (axisLabel, maxVal, unitText, getter, setter) => {
    const r = document.createElement('div');
    r.className = 'color-hsl-row';
    const l = document.createElement('span');
    l.textContent = axisLabel;
    const s = document.createElement('input');
    s.type = 'range';
    s.min = '0';
    s.max = String(maxVal);
    s.step = '1';
    s.title = tr('Двойной клик — сбросить яркость по умолчанию', 'Double-click to reset brightness');
    s.setAttribute('aria-label', `${label}: ${axisLabel}`);
    const out = document.createElement('span');
    out.className = 'color-hsl-val';
    const sync = () => {
      const val = getter(APPEARANCE.hexToHsl(currentHex));
      s.value = String(val);
      out.textContent = val + unitText;
    };
    s.setAttribute('aria-keyshortcuts','Delete');
    s.addEventListener('keydown', e => {
      if (e.code!=='Delete' || !plainKey(e)) return;
      e.preventDefault();
      applyHex(getDefault(),true);
    });
    s.addEventListener('input', () => {
      const hsl = APPEARANCE.hexToHsl(currentHex);
      const next = setter(hsl, Number(s.value));
      applyHex(APPEARANCE.hslToHex(next.h, next.s, next.l), false);
    });
    s.addEventListener('change', () => {
      lastCommittedHex=currentHex.toLowerCase();
      onCommit?.(currentHex);
    });
    s.addEventListener('dblclick', e => {
      e.preventDefault();
      applyHex(getDefault(),true);
    });
    r.append(l, s, out);
    hslSliders.append(r);
    return sync;
  };

  const syncL = mkHslRow(tr('Ярк.', 'Light'), 100, '%', c => c.l, (c, v) => ({ ...c, l: v }));

  const metaCue = document.createElement('div');
  metaCue.className = 'color-meta-cue';
  metaCue.setAttribute('aria-live', 'polite');

  const popActions = document.createElement('div');
  popActions.className = 'color-pop-actions';
  const nativeBtn = document.createElement('button');
  nativeBtn.type = 'button';
  nativeBtn.textContent = tr('Пипетка…', 'Picker…');
  nativeBtn.title = tr('Системная пипетка цвета', 'System color picker');
  nativeBtn.onclick = () => nativeInput.click();
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = tr('Готово', 'Done');
  closeBtn.className = 'primary';
  closeBtn.onclick = () => closePopover(true);
  nativeInput.addEventListener('input', () => applyHex(nativeInput.value, false));
  nativeInput.addEventListener('change', () => applyHex(nativeInput.value, true));
  popActions.append(nativeBtn, nativeInput, closeBtn);

  popover.append(formatRow, swatchesTitle, swatchGrid, hslSliders, metaCue, popActions);
  root.append(popover);

  const isDefault = () => currentHex.toLowerCase() === getDefault().toLowerCase();

  const syncMetaCue = () => {
    const neutral = APPEARANCE.isNeutralGray(currentHex);
    const parts = [neutral ? tr('R=G=B (нейтральный)', 'R=G=B (neutral)') : preferNeutral ? tr('Есть оттенок (не R=G=B)', 'Tinted (R≠G or G≠B)') : tr('Акцентный оттенок', 'Accent tone')];
    let warn = !neutral && preferNeutral;
    if (typeof contrastAgainst === 'function') {
      const refHex = contrastAgainst();
      if (refHex) {
        const ratio = APPEARANCE.contrastRatio(currentHex, refHex);
        parts.push(tr(`контраст ${ratio.toFixed(1)}:1`, `contrast ${ratio.toFixed(1)}:1`));
        if (ratio < 4.5) warn = true;
      }
    }
    metaCue.textContent = parts.join(' · ');
    metaCue.dataset.state = warn ? 'warn' : 'ok';
  };

  const syncUi = ({ skipTextIfFocused = true } = {}) => {
    swatchBtn.style.background = currentHex;
    nativeInput.value = currentHex;
    if (!skipTextIfFocused || document.activeElement !== textInput) {
      textInput.value = APPEARANCE.formatColor(currentHex, format);
      textInput.removeAttribute('aria-invalid');
    }
    resetBtn.disabled = isDefault();
    for (const chip of swatchGrid.children) {
      chip.classList.toggle('is-selected', chip.dataset.hex === currentHex.toLowerCase());
    }
    syncL();
    syncMetaCue();
  };

  const applyHex = (hex, commit = false) => {
    const parsed = APPEARANCE.neutral(hex);
    if (!parsed) return;
    currentHex = parsed;
    if (commit) {
      hasPendingColorText = false;
      lastCommittedHex = parsed.toLowerCase();
    }
    syncUi({ skipTextIfFocused: !commit });
    if (commit) onCommit?.(currentHex);
    else onPreview?.(currentHex);
  };

  const viewport = () => ({
    width: globalThis.window?.visualViewport?.width || globalThis.window?.innerWidth || document.documentElement.clientWidth || 360,
    height: globalThis.window?.visualViewport?.height || globalThis.window?.innerHeight || document.documentElement.clientHeight || 600
  });

  const positionPopover = () => {
    if (!open) return;
    if (!swatchBtn.isConnected) { closePopover(false); return; }
    const rect = swatchBtn.getBoundingClientRect?.();
    if (!rect) return;
    const v = viewport();
    const initial = floatingPosition(rect, v, 272, 360);
    popover.style.width = initial.width + 'px';
    const measuredH = Math.min(420, Math.max(260, popover.scrollHeight ? popover.scrollHeight + 4 : 360));
    const pos = floatingPosition(rect, v, 272, measuredH);
    popover.style.left = pos.left + 'px';
    popover.style.top = pos.top + 'px';
    popover.style.width = pos.width + 'px';
    popover.style.maxHeight = pos.maxHeight + 'px';
    popover.dataset.placement = pos.placement;
  };

  const onOutsideDown = e => {
    if (!swatchBtn.isConnected) { closePopover(false); return; }
    const target = e.target;
    if (popover.contains(target) || swatchBtn.contains(target)) return;
    closePopover(false);
  };
  const onDocKeyDown = e => {
    if (!open || ignoredKey(e) || e.altKey || e.metaKey || e.ctrlKey) return;
    if (!swatchBtn.isConnected) { closePopover(false); return; }
    if (e.code === 'Escape' && !e.shiftKey) {
      // Let the input revert its draft before the outer layer can close.
      if (e.target === textInput && (hasPendingColorText || textInput.hasAttribute('aria-invalid'))) return;
      e.preventDefault();
      e.stopPropagation();
      closePopover(true);
      return;
    }
    if (e.code === 'Tab') {
      const focusable = [...popover.querySelectorAll('button:not(:disabled), input:not([tabindex="-1"]):not(:disabled)')];
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!popover.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus?.();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus?.();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus?.();
      }
    }
  };
  const onViewportMove = () => {
    if (typeof requestAnimationFrame === 'function') {
      if (moveFrame !== null) return;
      moveFrame = requestAnimationFrame(() => { moveFrame = null; positionPopover(); });
    } else positionPopover();
  };

  const stopListeners = () => {
    if (moveFrame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(moveFrame);
      moveFrame = null;
    }
    if (!listening) return;
    document.removeEventListener('pointerdown', onOutsideDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    globalThis.window?.removeEventListener('resize', onViewportMove);
    globalThis.window?.removeEventListener('scroll', onViewportMove, true);
    listening = false;
  };

  function closePopover(restoreFocus = false) {
    if (!open) return;
    open = false;
    try { popover.hidePopover?.(); } catch {}
    popover.hidden = true;
    swatchBtn.setAttribute('aria-expanded', 'false');
    stopListeners();
    if (activeColorClose === closeThis) activeColorClose = null;
    if (restoreFocus) swatchBtn.focus?.({ preventScroll: true });
    onClose?.();
  }
  const closeThis = () => closePopover(false);

  const openPopover = () => {
    if (open) { closePopover(true); return; }
    if (activeColorClose && activeColorClose !== closeThis) activeColorClose();
    activeColorClose = closeThis;
    open = true;
    popover.hidden = false;
    swatchBtn.setAttribute('aria-expanded', 'true');
    if (typeof popover.showPopover === 'function') {
      popover.setAttribute('popover', 'manual');
      try { popover.showPopover(); } catch { popover.removeAttribute('popover'); }
    }
    positionPopover();
    if (!listening) {
      document.addEventListener('pointerdown', onOutsideDown, true);
      document.addEventListener('keydown', onDocKeyDown, true);
      globalThis.window?.addEventListener('resize', onViewportMove);
      globalThis.window?.addEventListener('scroll', onViewportMove, { capture: true, passive: true });
      listening = true;
    }
    syncUi();
    (formatBtns.get(format) || closeBtn).focus?.({ preventScroll: true });
  };

  swatchBtn.addEventListener('click', openPopover);

  textInput.addEventListener('input', () => {
    hasPendingColorText = true;
    const parsed = APPEARANCE.neutral(textInput.value);
    if (!parsed) {
      textInput.setAttribute('aria-invalid', 'true');
      resetBtn.disabled = false;
      return;
    }
    textInput.removeAttribute('aria-invalid');
    currentHex = parsed;
    syncUi({ skipTextIfFocused: true });
    onPreview?.(currentHex);
  });

  const commitText = () => {
    const parsed = APPEARANCE.neutral(textInput.value);
    if (!parsed) {
      hasPendingColorText = false;
      currentHex = lastCommittedHex;
      syncUi({ skipTextIfFocused: false });
      onPreview?.(currentHex);
      return;
    }
    if (!hasPendingColorText && (textInput.value===APPEARANCE.formatColor(currentHex,format) || parsed.toLowerCase() === lastCommittedHex)) {
      syncUi({ skipTextIfFocused: false });
      return;
    }
    applyHex(parsed, true);
  };
  textInput.addEventListener('change', commitText);
  textInput.addEventListener('blur', commitText);
  textInput.addEventListener('keydown', e => {
    if (!plainKey(e)) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      commitText();
    } else if (e.code === 'Escape') {
      const expected = APPEARANCE.formatColor(currentHex, format);
      if (hasPendingColorText || textInput.value !== expected || textInput.hasAttribute('aria-invalid')) {
        e.preventDefault();
        e.stopPropagation();
        hasPendingColorText = false;
        currentHex=lastCommittedHex;
        onPreview?.(currentHex);
        syncUi({ skipTextIfFocused: false });
        textInput.select?.();
      }
    }
  });

  resetBtn.addEventListener('click', () => {
    const def = APPEARANCE.neutral(getDefault());
    hasPendingColorText = false;
    currentHex = def;
    lastCommittedHex = def.toLowerCase();
    syncUi({ skipTextIfFocused: false });
    if (onReset) onReset(def);
    else onCommit?.(def);
  });

  syncUi({ skipTextIfFocused: false });

  return {
    el: root,
    input: textInput,
    swatch: swatchBtn,
    popover,
    resetButton: resetBtn,
    getValue: () => currentHex,
    setValue: (v, opts) => {
      if (opts?.skipTextIfFocused === false) hasPendingColorText = false;
      currentHex = APPEARANCE.neutral(v) || getDefault();
      if (!hasPendingColorText) lastCommittedHex = currentHex.toLowerCase();
      syncUi(opts);
    },
    closePopover
  };
}
