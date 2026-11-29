import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateBatch, extractEntryParameters, summarizePlanItems} from '../extension/estimator.js';
import {catalogEntry} from '../extension/pricing.js';
import {cleanRate} from '../extension/core.js';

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
