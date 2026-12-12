import {fileKey, runKey, safeUrl, centralCredits} from './core.js';
import {creditSum} from './credit-values.js';

// This is a browser-session index, never a second ledger. Resolve prices and
// corrections against the latest deduplicated runs on each report.
export const SESSION_KEY = 'weavy.session.v1';
export const SCOPES = Object.freeze({history:'История', session:'Сессия', tab:'Вкладка'});
export const scopeOf = value => typeof value === 'string' && Object.hasOwn(SCOPES,value) ? value : 'history';
export const newSession = now => ({since:now, next:1, tabs:{}, owners:{}, partial:false});

export function observeTab(index, tabId, now) {
  if (!Number.isInteger(tabId) || tabId < 0 || index.tabs[tabId]) return false;
  index.tabs[tabId] = {ordinal:index.next++, since:now};
  return true;
}

export function sessionView(index, tabId) {
  const tab = index?.tabs[tabId];
  return {since:index?.since ?? null, tabSince:tab?.since ?? null, current:tab?.ordinal ?? null,
    open:Object.values(index?.tabs || {}).map(t=>t.ordinal), partial:!!index?.partial,
    owners:index?.owners || {}};
}

export function inScope(run, view, scope) {
  if (scope === 'history') return true;
  const owner = view?.owners?.[runKey(run)];
  return !!owner && (scope === 'session' || (scope === 'tab' && owner === view.current));
}

export function sourceProject(files, context, url) {
  const path = safeUrl(context?.url || url);
  if (!path) return null;
  if (context?.fileKey && files[context.fileKey]?.url === path) return context.fileKey;
  const matches = Object.keys(files).filter(k=>files[k].url === path);
  if (matches.length) return matches.length === 1 ? matches[0] : null;
  // Early native results may arrive before the full recipe or route binding.
  let segments;
  try { segments = new URL(path).pathname.split('/').map(decodeURIComponent); }
  catch { return null; }
  const exact = Object.keys(files).filter(k=>segments.includes(files[k].fileId));
  return exact.length === 1 ? exact[0] : null;
}

export const startedAt = r => Date.parse(r.createdAt || r.native?.startedAt || '');

// Capture only new runs for the source project, never a ledger delta. A
// historical replay, import, changing a tariff or a later refund cannot create
// a second charge. Carry ownership through native slot → asset → run promotion.
export function attributeCapture(index, {tabId, fk, before, runs, moves = [], now}) {
  const tab = index.tabs[tabId];
  let dirty = false;
  for (const [from,to] of moves) {
    before.add(to);
    const owner = index.owners[from];
    if (!owner || from === to) continue;
    if (!index.owners[to]) index.owners[to] = owner;
    else if (index.owners[to] !== owner) index.partial = true;
    delete index.owners[from];
    dirty = true;
  }
  if (!fk || !tab) return dirty;
  for (const [k,r] of Object.entries(runs)) {
    if (before.has(k) || index.owners[k] || fileKey(r) !== fk) continue;
    const at = startedAt(r);
    if (!Number.isFinite(at) || at < tab.since || at > now) continue;
    index.owners[k] = tab.ordinal;
    dirty = true;
  }
  return dirty;
}

// Anonymous tab numbers are session-local. A closed tab still contributes to
// the project total. A new tab never inherits a released browser tab ID.
export function attributionGroups(rows, view) {
  const files = new Map();
  for (const row of rows) {
    const ordinal = view?.owners?.[runKey(row)];
    if (!ordinal || row.cost.kind === 'ignored') continue;
    const fk = fileKey(row);
    if (!files.has(fk)) files.set(fk,new Map());
    const tabs = files.get(fk);
    if (!tabs.has(ordinal)) tabs.set(ordinal,{ordinal, runs:0, credits:null, unknown:0, hasEstimate:false});
    const group = tabs.get(ordinal), c = centralCredits(row.cost);
    group.runs++;
    if (c === null) group.unknown++;
    else {
      group.credits = creditSum(group.credits ?? 0,c);
      group.hasEstimate ||= row.cost.kind === 'estimate';
    }
  }
  return [...files].map(([fk,byTab])=>{
    const tabs=[...byTab.values()].sort((a,b)=>a.ordinal-b.ordinal);
    const total={runs:0,credits:null,unknown:0,hasEstimate:false};
    for (const t of tabs) {
      total.runs+=t.runs;
      total.unknown+=t.unknown;
      total.hasEstimate ||= t.hasEstimate;
      if (t.credits!==null) total.credits=creditSum(total.credits??0,t.credits);
    }
    return {fk,tabs,total};
  });
}

// Seven equal time buckets, ending now. Missing data stays distinct from a
// run with a confirmed zero balance. No clock or run IDs leave this UI model.
export function sessionTrend(rows, since, now=Date.now()) {
  const size=Math.max(1,Math.ceil((now-(since ?? now)+1)/(7*60000)));
  const step=size*60000, start=now+1-7*step;
  const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',...(size>=1440?{day:'2-digit',month:'2-digit'}:{})});
  const days=Array.from({length:7},(_,i)=>({
    label:time.format(start+i*step),end:time.format(start+(i+1)*step-1),
    credits:null,runs:0,priced:0,unknown:0,hasEstimate:false
  }));
  for (const r of rows) {
    const b=days[Math.floor((startedAt(r)-start)/step)];
    if (!b || r.cost.kind==='ignored') continue;
    b.runs++;
    const value=centralCredits(r.cost);
    if (value===null) { b.unknown++; continue; }
    b.priced++;
    b.credits=creditSum(b.credits??0,value);
    b.hasEstimate ||= r.cost.kind==='estimate';
  }
  return {days,minutes:size};
}
