// Shared by the content script and options page: one appearance model.
(() => {
  const defaults = Object.freeze({
    accentColor: '#ffffff', bgColor: '#1e1e1e', borderRadius: 11,
    dockButtonSize: 36, dockOpacity: 100, dockBlur: 7, dockShadow: 13, accentMode: 'normal',
    dockShadowSoftness: 13, dockShadowDirection: 90, dockShadowDistance: 3.25,
    dockBorderWidth: 1, dockBorderColor: '#ffffff', dockBorderOpacity: 14,
    settingsBgColor: '#1e1e1e', settingsPanelColor: '#2b2b2b', settingsAccentColor: '#ffffff',
    settingsPatternSpacing: 16, settingsPatternOpacity: 11, settingsPatternEnabled: true
  });
  // Everyday slider rail intervals (UI extends dynamically if user enters valid values outside rails).
  const rails = Object.freeze({
    borderRadius: [0, 24], dockButtonSize: [30, 42], dockOpacity: [0, 100],
    dockBlur: [0, 24], dockShadow: [0, 48], dockShadowSoftness: [0, 80],
    dockShadowDirection: [0, 360], dockShadowDistance: [0, 40], dockBorderWidth: [0, 6],
    dockBorderOpacity: [0, 100], settingsPatternSpacing: [8, 64], settingsPatternOpacity: [0, 30]
  });
  // Genuine physical / mathematical / layout safety bounds.
  const bounds = Object.freeze({
    borderRadius: [0, 1000], dockButtonSize: [16, 128], dockOpacity: [0, 100],
    dockBlur: [0, 200], dockShadow: [0, 64], dockShadowSoftness: [0, 300],
    dockShadowDirection: [-360, 720], dockShadowDistance: [0, 200], dockBorderWidth: [0, 48],
    dockBorderOpacity: [0, 100], settingsPatternSpacing: [2, 256], settingsPatternOpacity: [0, 100]
  });
  const clamp255 = n => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (r, g, b) => '#' + [r, g, b].map(x => clamp255(x).toString(16).padStart(2, '0')).join('');
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const isNeutralGray = hex => {
    const c = parseColor(hex);
    if (!c) return false;
    const [r, g, b] = rgb(c);
    return r === g && g === b;
  };
  function hexToHsl(hex) {
    const parsed = parseColor(hex) || '#ffffff';
    const [r, g, b] = rgb(parsed).map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h: Math.round(h * 360) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  function hslToHex(h, s, l) {
    const hue = ((Number(h) % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(100, Number(s))) / 100;
    const lig = Math.max(0, Math.min(100, Number(l))) / 100;
    const a = sat * Math.min(lig, 1 - lig);
    const f = n => {
      const k = (n + hue / 30) % 12;
      const color = lig - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color);
    };
    return toHex(f(0), f(8), f(4));
  }
  function parseColor(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed;
    const s = trimmed.toLowerCase();
    const short = s.match(/^#([0-9a-f]{3})$/);
    if (short) return '#' + short[1].split('').map(c => c + c).join('');
    const rgbMatch = s.match(/^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/);
    if (rgbMatch) {
      const [, r, g, b] = rgbMatch.map(Number);
      if (r <= 255 && g <= 255 && b <= 255) return toHex(r, g, b);
    }
    const hslMatch = s.match(/^hsla?\(\s*(-?\d+(?:\.\d+)?)\s*(?:deg)?\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/);
    if (hslMatch) {
      const h = Number(hslMatch[1]), sat = Number(hslMatch[2]), lig = Number(hslMatch[3]);
      if (sat <= 100 && lig <= 100) return hslToHex(h, sat, lig);
    }
    return null;
  }
  function formatColor(hex, format = 'hex') {
    const clean = parseColor(hex) || '#ffffff';
    if (format === 'rgb') {
      const [r, g, b] = rgb(clean);
      return `rgb(${r}, ${g}, ${b})`;
    }
    if (format === 'hsl') {
      const { h, s, l } = hexToHsl(clean);
      return `hsl(${h}, ${s}%, ${l}%)`;
    }
    return clean;
  }
  // Strict R=G=B neutral dark foreground (#141414) or pure white (#ffffff).
  const foreground = hex => {
    const clean = parseColor(hex) || '#1e1e1e';
    const [r, g, b] = rgb(clean).map(c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b > .179 ? '#141414' : '#ffffff';
  };
  const themeDefaults = theme => theme === 'light'
    ? Object.freeze({ settingsBgColor: '#f4f4f4', settingsPanelColor: '#ffffff', settingsAccentColor: '#141414' })
    : Object.freeze({ settingsBgColor: '#1e1e1e', settingsPanelColor: '#2b2b2b', settingsAccentColor: '#ffffff' });
  function normalize(raw = {}) {
    const s = { ...defaults, ...raw };
    for (const key of ['accentColor', 'bgColor', 'settingsBgColor', 'settingsPanelColor', 'settingsAccentColor', 'dockBorderColor']) {
      const parsed = parseColor(s[key]);
      s[key] = parsed || defaults[key];
    }
    for (const [key, [min, max]] of Object.entries(bounds)) {
      const value = s[key] == null || s[key] === '' ? NaN : Number(s[key]);
      s[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : defaults[key];
    }
    if (!['minimal', 'normal', 'strong'].includes(s.accentMode)) s.accentMode = defaults.accentMode;
    s.settingsPatternEnabled = s.settingsPatternEnabled !== false;
    return s;
  }
  function apply(target, raw) {
    const s = normalize(raw), color = rgb(s.bgColor), strength = s.dockShadow / 48;
    const radians = s.dockShadowDirection * Math.PI / 180;
    const offsetX = +(Math.cos(radians) * s.dockShadowDistance).toFixed(3);
    const offsetY = +(Math.sin(radians) * s.dockShadowDistance).toFixed(3);
    const shadowAlpha = Math.min(1, .75 * strength);
    const values = {
      '--wcr-accent': s.accentColor, '--wcr-accent-rgb': rgb(s.accentColor).join(', '),
      '--wcr-on-accent': foreground(s.accentColor), '--wcr-on-bg': foreground(s.bgColor),
      '--wcr-bg': s.bgColor, '--wcr-surface': `rgba(${color.join(', ')}, ${s.dockOpacity / 100})`,
      '--wcr-radius': s.borderRadius + 'px', '--wcr-button-radius': Math.max(0, s.borderRadius - 1) + 'px',
      '--wcr-btn-size': s.dockButtonSize + 'px', '--wcr-blur': s.dockBlur ? `blur(${s.dockBlur}px)` : 'none',
      '--wcr-border-width': s.dockBorderWidth + 'px',
      '--wcr-border-color': `rgba(${rgb(s.dockBorderColor).join(', ')}, ${s.dockBorderOpacity / 100})`,
      '--wcr-shadow': s.dockShadow === 0 ? 'none' : `${offsetX}px ${offsetY}px ${s.dockShadowSoftness}px rgba(0,0,0,${shadowAlpha})`
    };
    for (const [key, value] of Object.entries(values)) target.style.setProperty(key, value);
    if (target.classList.contains('dock') || target.id === 'dock-preview-box') target.dataset.accentMode = s.accentMode;
  }
  const keys = Object.freeze(Object.keys(defaults));
  const dockKeys = Object.freeze(keys.filter(k => !k.startsWith('settings')));
  const pageKeys = Object.freeze(keys.filter(k => k.startsWith('settings')));
  const snapshot = raw => { const s = normalize(raw); return Object.fromEntries(keys.map(k => [k, s[k]])); };
  const presets = Object.freeze([
    { id: 'builtin-default', name: 'Default', values: snapshot(defaults) },
    { id: 'builtin-glass', name: 'Glass', values: snapshot({ ...defaults, dockOpacity: 68, dockBlur: 18, dockShadow: 18, dockShadowSoftness: 28, dockShadowDistance: 8, dockBorderOpacity: 22 }) },
    { id: 'builtin-solid', name: 'Solid', values: snapshot({ ...defaults, dockOpacity: 100, dockBlur: 0, dockShadow: 0, dockBorderWidth: 1, dockBorderOpacity: 30 }) },
    { id: 'builtin-compact', name: 'Compact', values: snapshot({ ...defaults, dockButtonSize: 30, borderRadius: 8, dockBlur: 0, dockShadow: 8, dockShadowSoftness: 10, dockShadowDistance: 2 }) }
  ]);
  const equalKeys = (a, b, subset = keys) => {
    const x = normalize(a), y = normalize(b);
    return subset.every(k => x[k] === y[k]);
  };
  const equal = (a, b) => equalKeys(a, b, keys);
  const detectPreset = (raw, customPresets = [], subset = dockKeys) => {
    const all = [...presets, ...sanitizePresets(customPresets)];
    return all.find(p => equalKeys(raw, p.values, subset)) || null;
  };
  const sanitizePresets = value => {
    if (!Array.isArray(value)) return [];
    const ids = new Set();
    return value
      .filter(p => p && typeof p.id === 'string' && p.id.startsWith('custom-') && !ids.has(p.id) && ids.add(p.id) && typeof p.name === 'string' && p.name.trim())
      .map(p => ({ id: p.id, name: p.name.trim().slice(0, 60), values: snapshot(p.values || {}) }));
  };
  globalThis.CreditsAppearance = Object.freeze({
    defaults, keys, dockKeys, pageKeys, rails, bounds, normalize, apply, foreground, rgb,
    snapshot, presets, equal, equalKeys, detectPreset, sanitizePresets,
    themeDefaults, parseColor, formatColor, hexToHsl, hslToHex, isNeutralGray
  });
})();

export const APPEARANCE = globalThis.CreditsAppearance;
