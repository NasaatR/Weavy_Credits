import {cost, centralCredits, money} from './core.js';
import {catalogEntry} from './pricing.js';

const PARAM_LABELS = Object.freeze({
  resolution: 'Разрешение',
  quality: 'Качество',
  duration: 'Длительность, с',
  seconds: 'Длительность, с',
  mode: 'Режим',
  audio: 'Аудио'
});

/**
 * Extracts selectable parameter options from a catalog entry's documented rules.
 */
export function extractEntryParameters(entry) {
  if (!entry || typeof entry !== 'object') return [];
  const optionsList = entry.parameterRules?.options || entry.options || [];
  if (!Array.isArray(optionsList) || !optionsList.length) return [];

  const buckets = new Map();
  for (const opt of optionsList) {
    for (const [k, v] of Object.entries(opt?.when || {})) {
      if (!buckets.has(k)) buckets.set(k, new Set());
      buckets.get(k).add(v);
    }
  }

  return [...buckets.entries()].map(([key, values]) => ({
    key,
    label: PARAM_LABELS[key] || key,
    values: [...values].sort((a, b) => {
      const na = Number(a), nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return String(a).localeCompare(String(b), 'ru', { numeric: true });
    })
  }));
}

/**
 * Computes a non-persistent pre-flight cost estimate for planning batches before running Weavy.
 */
export function estimateBatch({
  model,
  count = 1,
  parameters = {},
  rates = [],
  mappings = {},
  moneySettings = {},
  customRate = null
}) {
  const safeCount = Number.isFinite(Number(count)) && Number(count) >= 1 ? Math.round(Number(count)) : 1;
  const cleanParams = {};
  for (const [k, v] of Object.entries(parameters || {})) {
    if (v !== '' && v !== null && v !== undefined) cleanParams[k] = v;
  }

  // Build synthetic isolated run strictly for pure calculation; never stored in history.
  const synthetic = {
    workspaceId: '__plan__',
    fileId: '__plan__',
    runId: '__plan__',
    nodeId: null,
    model,
    status: 'completed',
    createdAt: new Date().toISOString(),
    resultCount: 1,
    parameters: cleanParams,
    events: []
  };

  const activeRates = customRate ? [customRate, ...rates.filter(r => r.id !== customRate.id)] : rates;
  const unitCost = cost(synthetic, activeRates, mappings, {});
  const entry = catalogEntry(model);

  if (unitCost.kind === 'unknown') {
    if (entry && entry.min != null && entry.max != null) {
      const unitCentral = entry.min + (entry.max - entry.min) / 2;
      const min = entry.min * safeCount;
      const max = entry.max * safeCount;
      const central = unitCentral * safeCount;
      return {
        kind: 'estimate',
        count: safeCount,
        unitMin: entry.min,
        unitMax: entry.max,
        unitCentral,
        min,
        max,
        central,
        money: money(central, moneySettings),
        source: entry.source || 'Каталог',
        reason: unitCost.reason || unitCost.gap || 'Диапазон по каталогу'
      };
    }
    return {
      kind: 'unknown',
      count: safeCount,
      unitMin: null,
      unitMax: null,
      unitCentral: null,
      min: null,
      max: null,
      central: null,
      money: { usd: null, rub: null },
      source: null,
      reason: unitCost.reason || unitCost.gap || 'Тариф модели не получен'
    };
  }

  const unitMin = unitCost.credits;
  const unitMax = unitCost.maxCredits ?? unitCost.credits;
  const unitCentral = centralCredits(unitCost);
  const min = unitMin * safeCount;
  const max = unitMax * safeCount;
  const central = unitCentral * safeCount;

  return {
    kind: 'estimate',
    count: safeCount,
    unitMin,
    unitMax,
    unitCentral,
    min,
    max,
    central,
    money: money(central, moneySettings),
    source: unitCost.source,
    reason: unitCost.gap || unitCost.reason || null
  };
}

export function summarizePlanItems(items, moneySettings = {}) {
  let min = 0, max = 0, central = 0, priced = 0, unknown = 0;
  for (const item of items) {
    if (item.estimate?.kind === 'estimate') {
      min += item.estimate.min;
      max += item.estimate.max;
      central += item.estimate.central;
      priced++;
    } else {
      unknown++;
    }
  }
  return {
    count: items.length,
    priced,
    unknown,
    min,
    max,
    central,
    money: priced ? money(central, moneySettings) : { usd: null, rub: null }
  };
}
