import {creditSum} from './credit-values.js';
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
  if (value == null || value === '' || typeof value === 'boolean') return null;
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
    if (ts > now.getTime()) continue;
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
    if (centralCredits(c) === null) {
      b.unknownCount++;
    } else if (c?.kind === 'actual') {
      b.actualCount++;
      b.actualCredits = creditSum(b.actualCredits,c.credits);
      b.totalCredits = creditSum(b.totalCredits,c.credits);
    } else if (c?.kind === 'estimate') {
      b.estimateCount++;
      const mid = centralCredits(c) ?? 0;
      b.estimateCentral = creditSum(b.estimateCentral,mid);
      b.totalCredits = creditSum(b.totalCredits,mid);
      if ((c.maxCredits ?? c.credits) !== c.credits) b.hasRange = true;
    } else {
      b.unknownCount++;
    }
  }

  const allDays = [...buckets.values()].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const days = allDays.slice(0, maxDays).map(d => d.actualCount || d.estimateCount ? d : {...d, totalCredits:null});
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
  return burnRate(rows, null, now);
}

// Bucket by local calendar, including the partially elapsed current day.
// Never subtract 24h to step through a DST transition.
export function burnRate(rows, budget, now = new Date()) {
  const bucket = () => ({credits:null, runs:0, priced:0, hasEstimate:false, unknown:0, high:0});
  const dates = Array.from({length:60}, (_,i) => ({
    ...bucket(), date: localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 59 + i))
  }));
  const index = new Map(dates.map((item, i) => [item.date, i]));
  const all = bucket(), earlier = bucket();
  let undatedRuns = 0, datedRuns = 0, future = 0;
  function add(b, credit, kind, high) {
    b.runs++;
    if (credit === null) { b.unknown++; return; }
    b.priced++;
    b.credits = creditSum(b.credits ?? 0,credit);
    b.high = creditSum(b.high, high ?? credit);
    b.hasEstimate ||= kind === 'estimate';
  }
  for (const r of rows) {
    if (r.cost?.kind === 'ignored') continue;
    const c = centralCredits(r.cost), kind = r.cost?.kind;
    add(all,c,kind,r.cost?.maxCredits);
    const ts = r.createdAt ? Date.parse(r.createdAt) : NaN;
    if (!Number.isFinite(ts)) { undatedRuns++; continue; }
    if (ts > now.getTime()) { future++; continue; }
    datedRuns++;
    const idx = index.get(localDateKey(ts));
    add(idx === undefined ? earlier : dates[idx],c,kind,r.cost?.maxCredits);
  }
  // Distinguish lifetime spend at each boundary from that day's amount. The
  // latter determines chart height. Only the former can trigger cap colors.
  const combine = (out,d) => {
    out.runs += d.runs;
    out.priced += d.priced;
    out.unknown += d.unknown;
    out.hasEstimate ||= d.hasEstimate;
    out.high = creditSum(out.high,d.high);
    if (d.priced) out.credits = creditSum(out.credits??0,d.credits);
    return out;
  };
  if (Number.isFinite(budget) && budget>=0 && !undatedRuns && !future) {
    for (const d of dates) {
      combine(earlier,d);
      d.cumulative={credits:earlier.credits,high:earlier.high,unknown:earlier.unknown};
    }
  }
  const high = all.high;
  const days = dates.slice(-7), priorDays = dates.slice(-14,-7);
  const week = days.reduce(combine,bucket()), previous = priorDays.reduce(combine,bucket());
  const month = dates.slice(-30).reduce(combine,bucket()), priorMonth = dates.slice(0,30).reduce(combine,bucket());
  const intervals = Array.from({length:12},(_,i)=>{
    const segment = dates.slice(i*5,i*5+5);
    const first = segment[0], last = segment.at(-1);
    return {...segment.reduce(combine,bucket()),date:first.date,endDate:last.date,cumulative:last.cumulative};
  });
  const measuredDays = days.filter(d => d.priced).length;
  const daily = Number.isFinite(week.credits) ? week.credits / 7 : null;
  const perRun = daily !== null ? week.credits / week.priced : null;
  const partial = !!(undatedRuns || future || all.unknown);
  const validBudget = Number.isFinite(budget) && budget >= 0;
  const remaining = validBudget && Number.isFinite(all.credits) ? creditSum(budget,-all.credits) : null;
  const risk = remaining===null ? null : remaining < 0 ? 'over' : high>budget ? 'range' : remaining===0 ? 'spent' : 'ok';
  const runway = !partial && daily>0 && measuredDays>=2 && remaining!==null && risk!=='range'
    ? Math.max(0,remaining)/daily : null;
  const change = !partial && previous.credits>0 && daily!==null ? (week.credits/previous.credits-1)*100 : null;
  const monthChange = !partial && priorMonth.credits>0 && month.priced ? (month.credits/priorMonth.credits-1)*100 : null;
  return {week,previous,days,priorDays,today:days.at(-1),all,daily,perRun,measuredDays,partial,
    cap:validBudget?budget:null,month,priorMonth,monthDays:intervals.slice(6),priorMonthDays:intervals.slice(0,6),
    monthChange:Number.isFinite(monthChange)?monthChange:null,
    datedRuns,undatedRuns,future,remaining,risk,high,
    change:Number.isFinite(change)?change:null, runway:Number.isFinite(runway)?runway:null};
}
