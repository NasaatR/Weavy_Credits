import {centralCredits} from './core.js';

export const PERIOD_FILTERS = Object.freeze([
  { id: 'all', label: 'Всё время', shortLabel: 'Всё время' },
  { id: 'today', label: 'Сегодня', shortLabel: 'Сегодня' },
  { id: '7d', label: 'За 7 дней', shortLabel: '7 дн.' },
  { id: '30d', label: 'За 30 дней', shortLabel: '30 дн.' }
]);

export const STATUS_FILTERS = Object.freeze([
  { id: 'all', label: 'Все' },
  { id: 'unresolved', label: 'Уточнить' },
  { id: 'actual', label: 'Списания' },
  { id: 'estimate', label: 'По тарифу' },
  { id: 'range', label: 'Диапазоны' }
]);

const needsPrecisionCost = c =>
  c?.kind === 'unknown' || (c?.kind === 'estimate' && (c.maxCredits ?? c.credits) !== c.credits);

/**
 * Formats a timestamp into local calendar YYYY-MM-DD, or null if absent/invalid.
 */
export function localDateKey(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Filters runs by a local calendar period without guessing timestamps for undated records.
 */
export function filterRunsByPeriod(runs = [], periodId = 'all', now = new Date()) {
  if (!Array.isArray(runs)) return { runs: [], excludedUndated: 0 };
  if (!periodId || periodId === 'all') return { runs, excludedUndated: 0 };

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = localDateKey(today);
  const daysBack = periodId === 'today' ? 0 : periodId === '7d' ? 6 : periodId === '30d' ? 29 : null;
  if (daysBack === null) return { runs, excludedUndated: 0 };

  const startMs = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysBack).getTime();
  const endMs = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999).getTime();

  const matched = [];
  let excludedUndated = 0;

  for (const r of runs) {
    if (!r?.createdAt) {
      excludedUndated++;
      continue;
    }
    const ts = Date.parse(r.createdAt);
    if (!Number.isFinite(ts)) {
      excludedUndated++;
      continue;
    }
    if (periodId === 'today') {
      if (localDateKey(ts) === todayKey) matched.push(r);
    } else if (ts >= startMs && ts <= endMs) {
      matched.push(r);
    }
  }

  return { runs: matched, excludedUndated };
}

/**
 * Filters summarized rows by cost/evidence status.
 */
export function filterRowsByStatus(rows = [], statusId = 'all') {
  if (!statusId || statusId === 'all') return rows;
  if (statusId === 'unresolved') return rows.filter(r => needsPrecisionCost(r.cost));
  if (statusId === 'actual') return rows.filter(r => r.cost?.kind === 'actual');
  if (statusId === 'estimate') return rows.filter(r => r.cost?.kind === 'estimate');
  if (statusId === 'range') {
    return rows.filter(r => r.cost?.kind === 'estimate' && (r.cost.maxCredits ?? r.cost.credits) !== r.cost.credits);
  }
  return rows;
}

/**
 * Counts how many summarized rows fall into each status bucket.
 */
export function computeStatusCounts(rows = []) {
  const counts = { all: rows.length, unresolved: 0, actual: 0, estimate: 0, range: 0 };
  for (const r of rows) {
    if (needsPrecisionCost(r.cost)) counts.unresolved++;
    if (r.cost?.kind === 'actual') counts.actual++;
    else if (r.cost?.kind === 'estimate') {
      counts.estimate++;
      if ((r.cost.maxCredits ?? r.cost.credits) !== r.cost.credits) counts.range++;
    }
  }
  return counts;
}

/**
 * Computes daily spend breakdown across dated rows without inventing dates for undated runs.
 */
export function computeDailySpend(rows = [], { maxDays = 14 } = {}) {
  const buckets = new Map();
  let undatedCount = 0;

  for (const r of rows) {
    const dk = localDateKey(r.createdAt);
    if (!dk) {
      undatedCount++;
      continue;
    }
    if (!buckets.has(dk)) {
      buckets.set(dk, {
        dateKey: dk,
        totalCredits: 0,
        actualCredits: 0,
        estimateCentral: 0,
        runsCount: 0,
        actualCount: 0,
        estimateCount: 0,
        unknownCount: 0,
        hasRange: false
      });
    }
    const b = buckets.get(dk);
    b.runsCount++;
    const c = r.cost;
    if (c?.kind === 'actual') {
      b.actualCount++;
      b.actualCredits += c.credits || 0;
      b.totalCredits += c.credits || 0;
    } else if (c?.kind === 'estimate') {
      b.estimateCount++;
      const mid = centralCredits(c) ?? 0;
      b.estimateCentral += mid;
      b.totalCredits += mid;
      if ((c.maxCredits ?? c.credits) !== c.credits) b.hasRange = true;
    } else {
      b.unknownCount++;
    }
  }

  const allDays = [...buckets.values()].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const days = allDays.slice(0, maxDays);
  const maxDayCredits = days.reduce((m, d) => Math.max(m, d.totalCredits), 0);

  return {
    days,
    totalDays: allDays.length,
    undatedCount,
    maxDayCredits
  };
}

/**
 * Summarizes today and 7-day activity directly from already-evaluated rows.
 */
export function computePaceMetrics(rows = [], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = localDateKey(today);
  const weekStartMs = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6).getTime();
  const weekEndMs = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999).getTime();

  let todayCredits = 0, todayRuns = 0, todayHasEstimate = false, todayUnknown = 0;
  let weekCredits = 0, weekRuns = 0, weekHasEstimate = false, weekUnknown = 0;
  let datedRuns = 0, undatedRuns = 0;

  for (const r of rows) {
    if (!r?.createdAt) {
      undatedRuns++;
      continue;
    }
    const ts = Date.parse(r.createdAt);
    if (!Number.isFinite(ts)) {
      undatedRuns++;
      continue;
    }
    datedRuns++;
    const dk = localDateKey(ts);
    const val = centralCredits(r.cost);
    const isEst = r.cost?.kind === 'estimate';
    const isUnk = r.cost?.kind === 'unknown';

    if (dk === todayKey) {
      todayRuns++;
      if (val !== null) todayCredits += val;
      if (isEst) todayHasEstimate = true;
      if (isUnk) todayUnknown++;
    }
    if (ts >= weekStartMs && ts <= weekEndMs) {
      weekRuns++;
      if (val !== null) weekCredits += val;
      if (isEst) weekHasEstimate = true;
      if (isUnk) weekUnknown++;
    }
  }

  return {
    datedRuns,
    undatedRuns,
    today: { credits: todayCredits, runs: todayRuns, hasEstimate: todayHasEstimate, unknown: todayUnknown },
    week: { credits: weekCredits, runs: weekRuns, hasEstimate: weekHasEstimate, unknown: weekUnknown }
  };
}
