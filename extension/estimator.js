import {creditSum, creditProduct} from './credit-values.js';
import {cost, centralCredits, money} from './core.js';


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
  const safeCount = typeof count === 'number' || typeof count === 'string' && /^\d+$/.test(count) ? Number(count) : NaN;
  const unknown = reason => ({
    kind:'unknown', count:Number.isSafeInteger(safeCount) && safeCount > 0 ? safeCount : null,
    unitMin:null, unitMax:null, unitCentral:null, min:null, max:null, central:null,
    money:{usd:null,rub:null}, source:null, reason
  });
  if (!Number.isSafeInteger(safeCount) || safeCount < 1) return unknown('Нужно целое положительное количество.');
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
  // The historical resolver already returns supported ranges. A failed
  // match can mean an unsupported mode, a missing operand or tariff collision.
  if (unitCost.kind !== 'estimate') return unknown(unitCost.reason || unitCost.gap || 'Тариф модели не получен');

  const unitMin = unitCost.credits;
  const unitMax = unitCost.maxCredits ?? unitCost.credits;
  const unitCentral = centralCredits(unitCost);
  const min = creditProduct(unitMin,safeCount);
  const max = creditProduct(unitMax,safeCount);
  const central = creditProduct(unitCentral,safeCount);
  if (![min,max,central].every(Number.isFinite)) return unknown('Переполнение расчёта');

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
    if (item?.estimate?.kind === 'estimate' && ['min','max','central'].every(k => Number.isFinite(item.estimate[k]) && item.estimate[k]>=0)
        && item.estimate.min <= item.estimate.central && item.estimate.central <= item.estimate.max) {
      min = creditSum(min,item.estimate.min);
      max = creditSum(max,item.estimate.max);
      central = creditSum(central,item.estimate.central);
      priced++;
    } else {
      unknown++;
    }
  }
  if (!priced || ![min,max,central].every(Number.isFinite)) {
    min = max = central = null;
    priced = 0;
    unknown = items.length;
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

export const BUILTIN_ESTIMATOR_TEMPLATES = Object.freeze([
  {
    id: 'tpl-builtin-storyboard',
    name: 'Раскадровка (12 кадр.)',
    builtin: true,
    items: [
      { model: 'Gemini 3.1 Flash (Nano Banana 2)', count: 8, parameters: {} },
      { model: 'Seedream V5 Edit', count: 4, parameters: {} }
    ]
  },
  {
    id: 'tpl-builtin-i2v',
    name: 'Кадры + видео (6×)',
    builtin: true,
    items: [
      { model: 'Seedream V5 Edit', count: 4, parameters: {} },
      { model: 'Kling 2.1 Standard', count: 4, parameters: {} },
      { model: 'Recraft Crisp Upscale', count: 2, parameters: {} }
    ]
  },
  {
    id: 'tpl-builtin-final',
    name: 'Финал + апскейл (6×)',
    builtin: true,
    items: [
      { model: 'ChatGPT Images 2.0', count: 6, parameters: { quality: 'high' } },
      { model: 'Recraft Crisp Upscale', count: 6, parameters: {} }
    ]
  }
]);

export function buildPlanFromTemplate(template, { rates = [], mappings = {}, moneySettings = {} } = {}) {
  const items = Array.isArray(template?.items) ? template.items : [];
  return items.map((item, idx) => {
    const count = item.count ?? 1;
    const parameters = item.parameters && typeof item.parameters === 'object' ? { ...item.parameters } : {};
    return {
      id: (typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `plan-${Date.now()}-${idx}`),
      model: item.model,
      count,
      parameters,
      estimate: estimateBatch({
        model: item.model,
        count,
        parameters,
        rates,
        mappings,
        moneySettings
      })
    };
  });
}

export function computeBudgetImpact({
  budget,
  spentCredits = 0,
  spentMaxCredits = spentCredits,
  plannedCentral = 0,
  plannedMax = plannedCentral,
  alertPercent = 80,
  moneySettings = {}
}) {
  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget < 0) {
    return { hasBudget: false };
  }
  const safeSpent = Number.isFinite(spentCredits) && spentCredits >= 0 ? spentCredits : 0;
  const safeSpentMax = Number.isFinite(spentMaxCredits) && spentMaxCredits >= safeSpent ? spentMaxCredits : safeSpent;
  const safePlan = Number.isFinite(plannedCentral) && plannedCentral >= 0 ? plannedCentral : 0;
  const safePlanMax = Number.isFinite(plannedMax) && plannedMax >= safePlan ? plannedMax : safePlan;
  const projectedCredits = creditSum(safeSpent,safePlan);
  const projectedMax = creditSum(safeSpentMax,safePlanMax);
  const currentPct = budget > 0 ? Math.round(safeSpent / budget * 100) : (safeSpent > 0 ? 100 : 0);
  const projectedPct = budget > 0 ? Math.round(projectedCredits / budget * 100) : (projectedCredits > 0 ? 100 : 0);
  const remaining = creditSum(budget,-projectedCredits);
  const threshold = Number.isFinite(alertPercent) ? Math.max(1, Math.min(100, alertPercent)) : 80;
  let level = 'ok';
  if (projectedCredits > budget) level = 'over';
  else if (projectedMax > budget || projectedCredits * 100 >= budget * threshold && budget > 0) level = 'warn';
  return {
    hasBudget: true,
    budget,
    spentCredits: safeSpent,
    plannedCredits: safePlan,
    projectedCredits,
    projectedMax,
    currentPct,
    projectedPct,
    remaining,
    level,
    threshold,
    money: money(Math.max(0, remaining), moneySettings)
  };
}
