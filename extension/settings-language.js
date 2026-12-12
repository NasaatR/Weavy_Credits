// Device-only preference on extension pages. Never put it in a project or a snapshot.
const key = 'weavy-credits.settings-language.v1';
let language = 'ru';
try {
  if (globalThis.localStorage?.getItem(key) === 'en') language = 'en';
} catch { /* Restricted contexts still support an in-memory preference. */ }

export const settingsLanguage = () => language;
export const tr = (ru, en) => language === 'en' ? en : ru;
export function setSettingsLanguage(value) {
  if (value !== 'ru' && value !== 'en') return false;
  language = value;
  try { globalThis.localStorage?.setItem(key, value); } catch { /* Session only. */ }
  return true;
}

export function languagePicker(onSwitch) {
  const selector = document.createElement('select');
  selector.className = 'settings-language';
  selector.setAttribute('aria-label', tr('Язык настроек', 'Settings language'));
  for (const [value, name] of [['ru', 'Русский'], ['en', 'English']]) {
    const option = document.createElement('option');
    option.value = value;
    option.lang = value;
    option.textContent = name;
    option.selected = value === language;
    selector.append(option);
  }
  selector.onchange = () => {
    if (selector.value === language) return;
    if (!onSwitch(selector.value)) {
      for (const option of selector.options) option.selected = option.value === language;
    }
  };
  return selector;
}
