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
  // The range is for scrubbing. Store exact finite geometry, including
  // values beyond the visible rail. Only opacity/alpha have a hard ceiling.
  const bounds = Object.freeze({
    borderRadius:[0,Infinity],dockButtonSize:[16,Infinity],dockOpacity:[0,100],
    dockBlur:[0,Infinity],dockShadow:[0,Infinity],dockShadowSoftness:[0,Infinity],
    dockShadowDirection:[-Infinity,Infinity],dockShadowDistance:[0,Infinity],
    dockBorderWidth:[0,Infinity],dockBorderOpacity:[0,100],
    settingsPatternSpacing:[1,Infinity],settingsPatternOpacity:[0,100]
  });
  const clamp255 = n => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (r, g, b) => '#' + [r, g, b].map(x => clamp255(x).toString(16).padStart(2, '0')).join('');
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const COLOR_KEYS = new Set(['accentColor', 'bgColor', 'settingsBgColor', 'settingsPanelColor', 'settingsAccentColor', 'dockBorderColor']);
  const toLinear = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const fromLinear = c => {
    const v = Math.max(0, Math.min(1, c));
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * (v ** (1 / 2.4)) - 0.055));
  };
  const relativeLuminance = hex => {
    const clean = parseColor(hex) || '#1e1e1e';
    const [r, g, b] = rgb(clean).map(toLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastRatio = (hexA, hexB) => {
    const l1 = relativeLuminance(hexA), l2 = relativeLuminance(hexB);
    const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
    return (hi + 0.05) / (lo + 0.05);
  };
  const isNeutralGray = hex => {
    const c = parseColor(hex);
    if (!c) return false;
    const [r, g, b] = rgb(c);
    return r === g && g === b;
  };
  function hexToOklch(hex) {
    const parsed = parseColor(hex) || '#ffffff';
    const [r, g, b] = rgb(parsed).map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const bv = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    const C = Math.hypot(a, bv);
    const H = C < 0.0005 ? 0 : ((Math.atan2(bv, a) * 180 / Math.PI) + 360) % 360;
    return {
      l: +Math.max(0, Math.min(1, L)).toFixed(3),
      c: C < 0.0005 ? 0 : +C.toFixed(3),
      h: C < 0.0005 ? 0 : +H.toFixed(1)
    };
  }
  function oklchToHex(L, C, H) {
    const lVal = Math.max(0, Math.min(1, Number(L)));
    const cVal = Math.max(0, Number(C));
    const hRad = ((((Number(H) || 0) % 360) + 360) % 360) * Math.PI / 180;
    const a = cVal * Math.cos(hRad);
    const bv = cVal * Math.sin(hRad);
    const l_ = lVal + 0.3963377774 * a + 0.2158037573 * bv;
    const m_ = lVal - 0.1055613458 * a - 0.0638541728 * bv;
    const s_ = lVal - 0.0894841775 * a - 1.2914855480 * bv;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const b = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    return toHex(fromLinear(r), fromLinear(g), fromLinear(b));
  }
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
    const oklchMatch = s.match(/^oklch\(\s*(-?\d+(?:\.\d+)?%?)\s+(-?\d+(?:\.\d+)?%?)\s+(-?\d+(?:\.\d+)?(?:deg|turn|rad)?|none)(?:\s*\/\s*[\d.]+%?)?\s*\)$/);
    if (oklchMatch) {
      const rawL = oklchMatch[1];
      const L = rawL.endsWith('%') ? Number(rawL.slice(0, -1)) / 100 : Number(rawL);
      const rawC = oklchMatch[2];
      const C = rawC.endsWith('%') ? Number(rawC.slice(0, -1)) * 0.004 : Number(rawC);
      const rawH = oklchMatch[3];
      let H = 0;
      if (rawH !== 'none') {
        if (rawH.endsWith('turn')) H = Number(rawH.slice(0, -4)) * 360;
        else if (rawH.endsWith('rad')) H = Number(rawH.slice(0, -3)) * 180 / Math.PI;
        else if (rawH.endsWith('deg')) H = Number(rawH.slice(0, -3));
        else H = Number(rawH);
      }
      if (Number.isFinite(L) && Number.isFinite(C) && Number.isFinite(H) && L >= 0 && L <= 1 && C >= 0 && C <= 0.5) {
        return oklchToHex(L, C, H);
      }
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
    if (format === 'oklch') {
      const { l, c, h } = hexToOklch(clean);
      return `oklch(${l} ${c} ${h})`;
    }
    return clean;
  }
  // Strict R=G=B neutral dark foreground (#141414) or pure white (#ffffff).
  const foreground = hex => relativeLuminance(hex) > .179 ? '#141414' : '#ffffff';
  const themeDefaults = theme => theme === 'light'
    ? Object.freeze({ settingsBgColor: '#f4f4f4', settingsPanelColor: '#ffffff', settingsAccentColor: '#141414' })
    : Object.freeze({ settingsBgColor: '#1e1e1e', settingsPanelColor: '#2b2b2b', settingsAccentColor: '#ffffff' });
  function neutral(raw) {
    const hex = parseColor(raw);
    if (!hex || isNeutralGray(hex)) return hex;
    const channel = fromLinear(relativeLuminance(hex));
    return toHex(channel,channel,channel);
  }
  const systemLight = () => !!globalThis.matchMedia?.('(prefers-color-scheme: light)').matches;
  const resolveTheme = (choice, light = systemLight()) =>
    choice === 'system' ? light ? 'light' : 'dark' : choice === 'light' ? 'light' : 'dark';
  function effective(settings, light = systemLight()) {
    const a=normalize(settings.appearance);
    const theme=resolveTheme(settings.theme,light);
    // System is a live presentation preference. Changing the OS color scheme
    // must not write new overrides or fill undo history.
    if(settings.theme==='system') Object.assign(a, themeDefaults(theme));
    if(theme==='light'){
      if(a.bgColor===defaults.bgColor) a.bgColor='#ffffff';
      if(a.accentColor===defaults.accentColor) a.accentColor='#141414';
      if(a.dockBorderColor===defaults.dockBorderColor) a.dockBorderColor='#141414';
    }
    return a;
  }
  function normalize(raw = {}) {
    const s = { ...defaults, ...raw };
    for (const key of ['accentColor', 'bgColor', 'settingsBgColor', 'settingsPanelColor', 'settingsAccentColor', 'dockBorderColor']) {
      const parsed = neutral(s[key]);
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
    const radians = (s.dockShadowDirection % 360) * Math.PI / 180;
    const offsetX = +(Math.cos(radians) * s.dockShadowDistance).toFixed(3);
    const offsetY = +(Math.sin(radians) * s.dockShadowDistance).toFixed(3);
    const shadowAlpha = Math.min(1, .75 * strength);
    const values = {
      '--wcr-accent': s.accentColor, '--wcr-accent-rgb': rgb(s.accentColor).join(', '),
      '--wcr-on-accent': foreground(s.accentColor), '--wcr-on-bg': foreground(s.bgColor),
      '--wcr-bg': s.bgColor, '--wcr-surface': `rgba(${color.join(', ')}, ${s.dockOpacity / 100})`,
      '--wcr-radius': s.borderRadius + 'px', '--wcr-button-radius': Math.max(0, s.borderRadius - 1) + 'px',
      '--wcr-btn-size': s.dockButtonSize + 'px', '--wcr-blur': `blur(${s.dockBlur}px)`,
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
    return subset.every(k => COLOR_KEYS.has(k)
      ? String(x[k]).toLowerCase() === String(y[k]).toLowerCase()
      : x[k] === y[k]);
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
    defaults, keys, dockKeys, pageKeys, COLOR_KEYS, rails, bounds, normalize, apply, foreground, rgb,
    snapshot, presets, equal, equalKeys, detectPreset, sanitizePresets,
    themeDefaults, resolveTheme, effective, neutral, parseColor, formatColor, hexToHsl, hslToHex, hexToOklch, oklchToHex, contrastRatio, isNeutralGray
  });
})();

export const APPEARANCE = globalThis.CreditsAppearance;
