import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  localDateKey,
  filterRunsByPeriod,
  filterRowsByStatus,
  computeStatusCounts,
  computeDailySpend,
  computePaceMetrics
} from '../extension/report-analytics.js';

const fixedNow = new Date(2026, 10, 30, 14, 30, 0); // 2026-11-30 local
const localIso = (daysAgo, hour = 12) => {
  const d = new Date(2026, 10, 30 - daysAgo, hour, 0, 0);
  return d.toISOString();
};

test('localDateKey formats valid dates and returns null for missing or invalid dates', () => {
  assert.equal(localDateKey(new Date(2026, 10, 30, 9, 5)), '2026-11-30');
  assert.equal(localDateKey(null), null);
  assert.equal(localDateKey(''), null);
  assert.equal(localDateKey('not-a-date'), null);
});

test('filterRunsByPeriod filters today, 7d, 30d and counts undated runs honestly', () => {
  const runs = [
    { runId: 'today', createdAt: localIso(0) },
    { runId: 'd3', createdAt: localIso(3) },
    { runId: 'd6', createdAt: localIso(6) },
    { runId: 'd8', createdAt: localIso(8) },
    { runId: 'd29', createdAt: localIso(29) },
    { runId: 'd35', createdAt: localIso(35) },
    { runId: 'undated', createdAt: null }
  ];

  assert.equal(filterRunsByPeriod(runs, 'all', fixedNow).runs.length, 7);
  assert.equal(filterRunsByPeriod(runs, 'all', fixedNow).excludedUndated, 0);

  const today = filterRunsByPeriod(runs, 'today', fixedNow);
  assert.deepEqual(today.runs.map(r => r.runId), ['today']);
  assert.equal(today.excludedUndated, 1);

  const week = filterRunsByPeriod(runs, '7d', fixedNow);
  assert.deepEqual(week.runs.map(r => r.runId), ['today', 'd3', 'd6']);
  assert.equal(week.excludedUndated, 1);

  const month = filterRunsByPeriod(runs, '30d', fixedNow);
  assert.deepEqual(month.runs.map(r => r.runId), ['today', 'd3', 'd6', 'd8', 'd29']);
  assert.equal(month.excludedUndated, 1);
});

test('filterRowsByStatus and computeStatusCounts partition actual, estimate, range, and unresolved runs', () => {
  const rows = [
    { runId: 'a', cost: { kind: 'actual', credits: 100 } },
    { runId: 's', cost: { kind: 'estimate', credits: 8, maxCredits: 8 } },
    { runId: 'r', cost: { kind: 'estimate', credits: 4, maxCredits: 18 } },
    { runId: 'u', cost: { kind: 'unknown', credits: null } }
  ];

  assert.deepEqual(computeStatusCounts(rows), {
    all: 4,
    unresolved: 2,
    actual: 1,
    estimate: 2,
    range: 1
  });

  assert.deepEqual(filterRowsByStatus(rows, 'all').map(x => x.runId), ['a', 's', 'r', 'u']);
  assert.deepEqual(filterRowsByStatus(rows, 'unresolved').map(x => x.runId), ['r', 'u']);
  assert.deepEqual(filterRowsByStatus(rows, 'actual').map(x => x.runId), ['a']);
  assert.deepEqual(filterRowsByStatus(rows, 'estimate').map(x => x.runId), ['s', 'r']);
  assert.deepEqual(filterRowsByStatus(rows, 'range').map(x => x.runId), ['r']);
});

test('computeDailySpend and computePaceMetrics compute daily bars and today/7d pace without guessing undated items', () => {
  const rows = [
    { runId: 't1', createdAt: localIso(0, 10), cost: { kind: 'actual', credits: 40 } },
    { runId: 't2', createdAt: localIso(0, 11), cost: { kind: 'estimate', credits: 4, maxCredits: 18 } }, // mid 11
    { runId: 'w1', createdAt: localIso(4, 15), cost: { kind: 'unknown', credits: null } },
    { runId: 'old', createdAt: localIso(20, 12), cost: { kind: 'estimate', credits: 25, maxCredits: 25 } },
    { runId: 'nodate', createdAt: null, cost: { kind: 'actual', credits: 90 } }
  ];

  const daily = computeDailySpend(rows, { maxDays: 7 });
  assert.equal(daily.undatedCount, 1);
  assert.equal(daily.days.length, 3);
  assert.equal(daily.days[0].dateKey, localDateKey(localIso(0, 10)));
  assert.equal(daily.days[0].totalCredits, 51);
  assert.equal(daily.days[0].runsCount, 2);
  assert.equal(daily.days[1].unknownCount, 1);
  assert.equal(daily.maxDayCredits, 51);

  const pace = computePaceMetrics(rows, fixedNow);
  assert.equal(pace.datedRuns, 4);
  assert.equal(pace.undatedRuns, 1);
  assert.equal(pace.today.credits, 51);
  assert.equal(pace.today.runs, 2);
  assert.equal(pace.today.hasEstimate, true);
  assert.equal(pace.week.credits, 51);
  assert.equal(pace.week.runs, 3);
  assert.equal(pace.week.unknown, 1);
});
