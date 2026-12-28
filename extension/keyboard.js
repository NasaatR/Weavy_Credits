// Only physical keys are shortcuts. An IME may still send 229 at the
// composition boundary, when isComposing has already changed to false.
export function ignoredKey(e) {
  return !e.code || e.defaultPrevented || e.repeat || e.isComposing ||
    e.keyCode === 229 || e.getModifierState?.('AltGraph');
}

export function plainKey(e) {
  return !ignoredKey(e) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
}

export function blocksShortcut(e) {
  if (ignoredKey(e)) return true;
  const target = e.target;
  if (target?.isContentEditable || target?.closest?.(
    'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox],[role=searchbox],[role=spinbutton]'
  )) return true;
  if (document.querySelector('dialog[open],.color-popover:not([hidden]),.model-options:not([hidden]),[role=combobox][aria-expanded=true]')) return true;
  return globalThis.CSS?.supports?.('selector(:popover-open)') && !!document.querySelector(':popover-open') ||
    globalThis.CSS?.supports?.('selector(select:open)') && !!document.querySelector('select:open');
}
