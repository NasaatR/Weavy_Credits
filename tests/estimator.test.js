import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateBatch,
  extractEntryParameters,
  summarizePlanItems,
  BUILTIN_ESTIMATOR_TEMPLATES,
  buildPlanFromTemplate,
  computeBudgetImpact
} from '../extension/estimator.js';
import {catalogEntry} from '../extension/pricing.js';
import {cleanRate, cleanSettings, sanitizeEstimatorTemplates} from '../extension/core.js';

test('extractEntryParameters reads parameter rules cleanly', () => {
  const gpt2 = catalogEntry('ChatGPT Images 2.0');
  const dims = extractEntryParameters(gpt2);
  assert.ok(dims.some(d => d.key === 'quality' && d.values.includes('high')));
});

test('estimateBatch calculates pre-flight batch credits and money without modifying history', () => {
  const est = estimateBatch({
    model: 'ChatGPT Images 2.0',
    count: 10,
    parameters: {quality: 'high'},
    moneySettings: {usdPer10k: 100, rubPerUsd: 90}
  });
  assert.equal(est.kind, 'estimate');
  assert.equal(est.count, 10);
  assert.equal(est.unitMin, 37);
  assert.equal(est.central, 370);
  assert.equal(est.money.usd, 3.7);
  assert.equal(est.money.rub, 333);
});

test('estimateBatch honors custom manual tariffs and summarizePlanItems aggregates workflow totals', () => {
  const custom = cleanRate({
    id: 'r1',
    model: 'Custom Video Model',
    unit: 'second',
    rate: 12,
    validFrom: '2026-01-01T00:00:00Z',
    checkedAt: '2026-09-22T00:00:00Z',
    source: 'Test tariff'
  });
  const step1 = estimateBatch({
    model: 'Custom Video Model',
    count: 3,
    parameters: {duration: 5},
    rates: [custom],
    moneySettings: {usdPer10k: 100, rubPerUsd: 100}
  });
  assert.equal(step1.central, 180);

  const step2 = estimateBatch({
    model: 'Recraft V3',
    count: 4,
    moneySettings: {usdPer10k: 100, rubPerUsd: 100}
  });
  assert.equal(step2.central, 20);

  const total = summarizePlanItems([
    {model: 'Custom Video Model', count: 3, estimate: step1},
    {model: 'Recraft V3', count: 4, estimate: step2}
  ], {usdPer10k: 100, rubPerUsd: 100});
  assert.equal(total.central, 200);
  assert.equal(total.money.usd, 2);
  assert.equal(total.money.rub, 200);
});

test('builtin estimator workflow templates resolve completely with zero unknown entries', () => {
  assert.ok(BUILTIN_ESTIMATOR_TEMPLATES.length >= 3);
  for (const tpl of BUILTIN_ESTIMATOR_TEMPLATES) {
    const items = buildPlanFromTemplate(tpl, { moneySettings: { usdPer10k: 100, rubPerUsd: 90 } });
    assert.equal(items.length, tpl.items.length);
    const total = summarizePlanItems(items, { usdPer10k: 100, rubPerUsd: 90 });
    assert.equal(total.unknown, 0, `${tpl.name} should have zero unknown costs`);
    assert.ok(total.central > 0);
  }
});

test('computeBudgetImpact tracks ok, warn, and over-budget pre-flight guardrails', () => {
  const ok = computeBudgetImpact({ budget: 1000, spentCredits: 200, plannedCentral: 300, alertPercent: 80 });
  assert.equal(ok.hasBudget, true);
  assert.equal(ok.currentPct, 20);
  assert.equal(ok.projectedPct, 50);
  assert.equal(ok.remaining, 500);
  assert.equal(ok.level, 'ok');

  const warn = computeBudgetImpact({ budget: 1000, spentCredits: 500, plannedCentral: 350, alertPercent: 80 });
  assert.equal(warn.projectedPct, 85);
  assert.equal(warn.level, 'warn');

  const over = computeBudgetImpact({ budget: 1000, spentCredits: 700, plannedCentral: 400, alertPercent: 80 });
  assert.equal(over.projectedPct, 110);
  assert.equal(over.remaining, -100);
  assert.equal(over.level, 'over');

  assert.equal(computeBudgetImpact({ budget: undefined, spentCredits: 100 }).hasBudget, false);
});

test('sanitizeEstimatorTemplates preserves valid custom templates and stays backward compatible', () => {
  const legacy = cleanSettings({ title: 'Legacy' });
  assert.deepEqual(legacy.estimatorTemplates, []);

  const cleaned = sanitizeEstimatorTemplates([
    { id: '__proto__', name: 'Bad', items: [{ model: 'Recraft V3', count: 2 }] },
    { id: 'tpl-1', name: 'My Flow', items: [{ model: 'Recraft V3', count: 50000 }, { model: '   ', count: 2 }] }
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, 'tpl-1');
  assert.equal(cleaned[0].items.length, 1);
  assert.equal(cleaned[0].items[0].count, 50000);
});
