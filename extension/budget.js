import {creditProduct, creditSum} from './credit-values.js';
import {centralCredits, fileKey, key, reportTotal} from './core.js';

// Amounts are credits across the entire saved project history. A zero cap is
// intentional. Compare before formatting, including fractional credit prices.
export function capLevel(cap, spent, high, unknown, threshold = 80) {
  if (!Number.isFinite(cap) || cap < 0) return null;
  if (!Number.isFinite(spent)) return 'warn';
  if (spent >= cap) return 'over';
  if (unknown || high >= cap || creditProduct(spent,100) >= creditProduct(cap,threshold)) return 'warn';
  return 'ok';
}

export function budgetAlert(cap, sum, threshold = 80) {
  const spent = reportTotal(sum);
  const high = creditSum(sum.actual,sum.estimateMax);
  const level = capLevel(cap,spent,high,sum.unknown,threshold);
  if (!level) return null;
  const pct = spent === null || cap === 0 ? null : spent / cap * 100;
  const reason = spent === null ? 'unpriced' : spent === cap ? 'spent'
    : spent > cap ? 'over' : high >= cap ? 'range' : sum.unknown ? 'partial'
    : level === 'warn' ? 'threshold' : 'safe';
  return {
    cap, spent, high, level, threshold, reason, unknown:sum.unknown,
    estimate:sum.estimateCount>0, pct:Number.isFinite(pct)?pct:null,
    fill:spent===null ? null : cap===0 ? 100 : Math.min(100,pct),
    remaining:spent===null ? null : creditSum(cap,-spent)
  };
}

// A saved collection cap never replaces its individual projects' caps. Reuse
// evaluated costs (including per-run overrides), grouping in a single pass.
export function projectAlerts(selected, budgets, rows, threshold) {
  const sums = new Map();
  for (const fk of selected) {
    const cap = budgets[key(fk)];
    if (Number.isFinite(cap) && cap >= 0)
      sums.set(fk,{actual:0,estimateCentral:0,estimateMax:0,actualCount:0,estimateCount:0,unknown:0});
  }
  if (!sums.size) return [];
  for (const row of rows) {
    const sum = sums.get(fileKey(row));
    if (!sum || row.cost?.kind === 'ignored') continue;
    const c = centralCredits(row.cost);
    if (c === null) sum.unknown++;
    else if (row.cost.kind==='actual') {
      sum.actualCount++;
      sum.actual = creditSum(sum.actual,c);
    } else {
      sum.estimateCount++;
      sum.estimateCentral = creditSum(sum.estimateCentral,c);
      sum.estimateMax = creditSum(sum.estimateMax,row.cost.maxCredits??c);
    }
  }
  const urgency = {over:0,warn:1,ok:2};
  return Array.from(sums,([fk,sum])=>({fk,...budgetAlert(budgets[key(fk)],sum,threshold)}))
    .sort((a,b)=>urgency[a.level]-urgency[b.level]);
}
