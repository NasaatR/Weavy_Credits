import {fileKey, summarize, money, reportTotal, key} from './core.js';
import {effectiveMoneySettings} from './currency.js';
import {burnRate} from './report-analytics.js';

// Pass aggregate data to the toolbar and isolated world. No run/receipt lists,
// backups or diagnostic samples have to cross the bridge for a widget refresh.
export function fileSummary(s, fk, now = new Date(), trend = null) {
  const runs = fk ? Object.values(s.runs).filter(r => fileKey(r) === fk) : [];
  const {rows, ...sum} = summarize(runs, s.rates, s.mappings, s.modelAssignments);
  const total = reportTotal(sum);
  const budget = fk ? s.budgets?.[key(fk)] ?? null : null;
  const settings = effectiveMoneySettings(s.settings, [...new Set(runs.map(r=>r.workspaceId))],
    s.native?.accountPrices ?? s.accountPrices ?? {});
  return {...(trend ? {trend:trend(rows)} : {}),sum,total,budget,pace:burnRate(rows,budget,now),money:money(total,settings)};
}
