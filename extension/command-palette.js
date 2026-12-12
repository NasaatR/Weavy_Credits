let paletteSeq = 0;

export function filterPaletteCommands(commands = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return commands;
  const terms = q.split(/\s+/).filter(Boolean);
  return commands.filter(cmd => {
    const hay = [cmd.group, cmd.title, cmd.subtitle, cmd.keywords, cmd.shortcut]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return terms.every(t => hay.includes(t));
  });
}

/**
 * Monochrome in-panel Command Palette (Ctrl/Cmd+K, ?, or topbar button).
 * Follows WAI-ARIA APG combobox + modal dialog focus restoration.
 */
export function openCommandPalette({
  commands = [],
  triggerEl = null,
  initialQuery = ''
} = {}) {
  const existing = document.querySelector('dialog.cmd-dialog[open]');
  if (existing) {
    existing.close();
    return null;
  }

  const returnTarget = triggerEl || document.activeElement;
  const uid = 'cmd-' + (++paletteSeq);

  const dialog = document.createElement('dialog');
  dialog.className = 'cmd-dialog';
  dialog.setAttribute('aria-labelledby', uid + '-title');

  const head = document.createElement('div');
  head.className = 'cmd-head';

  const title = document.createElement('h2');
  title.id = uid + '-title';
  title.className = 'sr-only';
  title.textContent = 'Быстрые команды и горячие клавиши';

  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'cmd-input';
  input.value = initialQuery;
  input.placeholder = 'Команда, файл, модель или пресет…';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', uid + '-list');
  input.setAttribute('aria-label', 'Поиск команд и переходов');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dialog-close';
  closeBtn.setAttribute('aria-label', 'Закрыть');
  closeBtn.textContent = '×';

  head.append(title, input, closeBtn);

  const list = document.createElement('div');
  list.id = uid + '-list';
  list.className = 'cmd-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Доступные команды');

  const status = document.createElement('div');
  status.className = 'cmd-footer';
  status.innerHTML = '';
  const hint = document.createElement('span');
  hint.className = 'small muted';
  hint.textContent = '↑↓ выбор · Enter выполнить · Esc закрыть · 1–4 вкладки · / поиск';
  status.append(hint);

  let filtered = [];
  let optionEls = [];
  let active = -1;
  let closed = false;

  const closePalette = (restore = true) => {
    if (closed) return;
    closed = true;
    dialog.close();
    if (restore) {
      if (returnTarget && typeof returnTarget.focus === 'function' && returnTarget.isConnected) {
        returnTarget.focus({ preventScroll: true });
      } else if (!document.querySelector('dialog[open]') && (!document.activeElement || document.activeElement === document.body)) {
        (document.querySelector('#commandPaletteBtn') || document.querySelector('.topnav button.active'))?.focus?.({ preventScroll: true });
      }
    }
  };

  const activate = (idx, scroll = true) => {
    if (optionEls[active]) {
      optionEls[active].classList.remove('is-active');
      optionEls[active].setAttribute('aria-selected', 'false');
    }
    active = idx;
    const node = optionEls[active];
    if (node) {
      node.classList.add('is-active');
      node.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', node.id);
      if (scroll) node.scrollIntoView?.({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const execute = async cmd => {
    if (!cmd) return;
    closePalette(false);
    try {
      await cmd.run?.();
    } catch {
      // Command handlers surface user errors via toast; avoid unhandled rejection in palette.
    } finally {
      if (!document.querySelector('dialog[open]') && (!document.activeElement || document.activeElement === document.body)) {
        if (returnTarget && typeof returnTarget.focus === 'function' && returnTarget.isConnected) {
          returnTarget.focus({ preventScroll: true });
        } else {
          (document.querySelector('#commandPaletteBtn') || document.querySelector('.topnav button.active'))?.focus?.({ preventScroll: true });
        }
      }
    }
  };

  const draw = () => {
    filtered = filterPaletteCommands(commands, input.value);
    optionEls = [];
    active = -1;
    input.removeAttribute('aria-activedescendant');
    const frag = document.createDocumentFragment();
    let lastGroup = '';

    filtered.slice(0, 60).forEach((cmd, idx) => {
      if (cmd.group && cmd.group !== lastGroup) {
        lastGroup = cmd.group;
        const grp = document.createElement('div');
        grp.className = 'cmd-group-label';
        grp.textContent = cmd.group;
        frag.append(grp);
      }
      const opt = document.createElement('div');
      opt.id = `${uid}-opt-${idx}`;
      opt.className = 'cmd-item';
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', 'false');

      const copy = document.createElement('div');
      copy.className = 'cmd-item-copy';
      const ttl = document.createElement('span');
      ttl.className = 'cmd-item-title';
      ttl.textContent = cmd.title;
      copy.append(ttl);
      if (cmd.subtitle) {
        const sub = document.createElement('small');
        sub.className = 'cmd-item-sub';
        sub.textContent = cmd.subtitle;
        copy.append(sub);
      }
      opt.append(copy);

      if (cmd.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.className = 'cmd-kbd';
        kbd.textContent = cmd.shortcut;
        opt.append(kbd);
      }

      opt.addEventListener('pointermove', () => {
        if (active !== idx) activate(idx, false);
      });
      opt.addEventListener('click', () => execute(cmd));

      frag.append(opt);
      optionEls.push(opt);
    });

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'small muted cmd-empty';
      empty.textContent = 'Ничего не найдено. Попробуйте «отчёт», «тема», «смета» или название файла.';
      frag.append(empty);
    }

    list.replaceChildren(frag);
    if (optionEls.length) activate(0, false);
  };

  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.getModifierState?.('AltGraph')) return;
    const key=e.code || e.key;
    if (key === 'ArrowDown') {
      e.preventDefault();
      if (optionEls.length) activate((active + 1) % optionEls.length);
    } else if (key === 'ArrowUp') {
      e.preventDefault();
      if (optionEls.length) activate((active - 1 + optionEls.length) % optionEls.length);
    } else if (key === 'Home') {
      if (optionEls.length) { e.preventDefault(); activate(0); }
    } else if (key === 'End') {
      if (optionEls.length) { e.preventDefault(); activate(optionEls.length - 1); }
    } else if ((key === 'Enter' || key === 'NumpadEnter') && !e.repeat) {
      e.preventDefault();
      if (active >= 0 && filtered[active]) execute(filtered[active]);
    } else if (key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette(true);
    }
  });

  closeBtn.addEventListener('click', () => closePalette(true));
  dialog.addEventListener('click', e => {
    if (e.target === dialog) closePalette(true);
  });
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    closePalette(true);
  });
  dialog.addEventListener('close', () => {
    closed = true;
    dialog.remove();
  }, { once: true });

  dialog.append(head, list, status);
  document.body.append(dialog);
  draw();
  dialog.showModal();
  input.focus?.();
  return dialog;
}
