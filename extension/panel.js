import {tr, settingsLanguage, setSettingsLanguage, languagePicker} from './settings-language.js';
import {creditSum, affordableUnits} from './credit-values.js';
import {appearanceSections, appendAppearancePreset, applyPageAppearance} from './appearance-ui.js';
import {
  sliderWithInput,
  segmentedControl,
  switchControl,
  middleTruncate,
  closeActiveColorPicker,
  copyTextWithFallback
} from './controls.js';
import {
  copySettingsControl,
  openSettingsSnapshotDialog,
  promoteToUserDefaults
} from './settings-snapshot.js';
import {
  estimateBatch,
  extractEntryParameters,
  summarizePlanItems,
  BUILTIN_ESTIMATOR_TEMPLATES,
  buildPlanFromTemplate,
  computeBudgetImpact
} from './estimator.js';
import {APPEARANCE} from './appearance.js';
import {openCommandPalette} from './command-palette.js';
import {blocksShortcut, plainKey} from './keyboard.js';
import {modelPicker, closeActivePicker} from './model-picker.js';
import {availableModels, modelValue} from './model-list.js';
import {VERSION} from './version.js';
import {diagnosticsCopy} from './diagnostics-copy.js';
import {modelIdentity, compareModelNames} from './model-matching.js';
import {catalogEntries, catalogEntry, historicalModel, canonicalModelName, CATALOG_VERSION} from './pricing.js';
import {CREDIT_PLANS, effectiveMoneySettings, moneyPlan, planName, PLAN_REFERENCE} from './currency.js';
import {
  DEFAULTS,
  cleanSettings,
  sanitizeEstimatorTemplates,
  summarize,
  centralCredits,
  reportTotal,
  modelSuggestionHints,
  pricingAudit,
  executionCheck,
  fileKey,
  runKey,
  money,
  key,
  csv,
  cleanRate,
  cleanProfile,
  modelAssignmentKey,
  modelAssignment,
  resolvedModel,
  sourceModelName
} from './core.js';
import {
  PERIOD_FILTERS,
  STATUS_FILTERS,
  filterRunsByPeriod,
  filterRowsByStatus,
  computeStatusCounts,
  computeDailySpend,
  burnRate
} from './report-analytics.js';

import {SCOPES, scopeOf, inScope, sessionTrend} from './session.js';
import {scopeBar, pitchBar, tabBreakdown, sessionNote, reportKey} from './report-actions.js';
import {buildPitch, buildPlanPitch, downloadPitch} from './pitch.js';
import {paceView, spendLabel, budgetLabel} from './pace-view.js';
import {budgetAlert, projectAlerts} from './budget.js';
import {readAmount} from './credit-values.js';
const $ = s => document.querySelector(s), main = $('#main'), navButtons = [...document.querySelectorAll('[data-view]')];
let state, context, tabId = Number(new URLSearchParams(location.search).get('tab')) || null;
let view = new URLSearchParams(location.search).get('view') || 'report';
let selected = new Set(), lastActive = null, group = 'nodes', filter = '', onlyUnknown = false;
let session, reportScope = scopeOf(new URLSearchParams(location.search).get('scope'));
let periodFilter = 'all', statusFilter = 'all';
let fileSearch = '', nodeModel = '', unknownIndex = -1, busy = 0, rowsSort = 'unresolved';
let catalogSearch = '', catalogSort = 'name', catalogFilter = 'all', deferredRefresh = false;
const recentlyAssigned = new Set();
let fixesSearch = '';
let filesExpanded = null, loadSequence = 0, assignmentSequence = 0;
let rowPageKey = '', rowPageLimit = 150, catalogPageKey = '', catalogPageLimit = 150;
let displayState, displayModels = new WeakMap(), summaryState, summarySelection, summaryValue;
let pendingFlushes = [], lastTopbarH = -1, lastStickyH = -1, stickyControlsObserver = null;
const flushPendingSettings = (keep=false) => {
  const list = pendingFlushes;
  if(!keep) pendingFlushes = [];
  return Promise.all(list.map(fn => fn()));
};
async function saveBeforeChange() {
  const saved = await flushPendingSettings(true);
  if (saved.includes(false)) throw Error(tr('Не удалось сохранить настройки.', 'Could not save settings.'));
}
const updateStickyMetrics = () => {
  const topbar = document.querySelector('.topbar');
  const topH = topbar ? Math.round(topbar.getBoundingClientRect().height) : 0;
  if (topH !== lastTopbarH && topH >= 0) {
    lastTopbarH = topH;
    document.documentElement.style.setProperty('--topbar-height', topH + 'px');
  }
  const controls = document.querySelector('.report-controls');
  let ctrlH = 0;
  if (controls) {
    const measuredCtrl = Math.round(controls.getBoundingClientRect().height);
    const vpH = globalThis.window?.innerHeight || document.documentElement.clientHeight || 600;
    const tooTall = topH + measuredCtrl > Math.round(vpH * 0.5);
    controls.classList.toggle('is-unpinned', tooTall);
    const isSticky = !tooTall && (typeof globalThis.getComputedStyle === 'function'
      ? globalThis.getComputedStyle(controls).position === 'sticky'
      : true);
    ctrlH = isSticky ? measuredCtrl : 0;
  }
  const stickyH = topH + ctrlH;
  if (stickyH !== lastStickyH && stickyH >= 0) {
    lastStickyH = stickyH;
    document.documentElement.style.setProperty('--sticky-offset', stickyH + 'px');
  }
};

// Ephemeral pre-flight batch estimator state (strictly separate from historical runs).
let estimatorOpen = false, estimatorModel = '', estimatorSearch = '', estimatorCount = 1, estimatorParams = {}, planItems = [];
const persistEstimatorPlan = () => {
  try {
    chrome.storage?.session?.set?.({ estimatorPlan: planItems.map(({id,model,count,parameters})=>({id,model,count,parameters})) })?.catch?.(() => {});
  } catch {}
};

const numberFormats = new Map();
const fmt = (v, max = 2) => {
  if (!Number.isFinite(v)) return '—';
  if(v>0&&v<10**(-max))return '<'+String(10**(-max)).replace('.',',');
  if (!numberFormats.has(max)) numberFormats.set(max, new Intl.NumberFormat('ru-RU', { maximumFractionDigits: max }));
  return numberFormats.get(max).format(v);
};
const range = (a, b) => fmt(a) + (b != null && b !== a ? '–' + fmt(b) : '');
const modelOf = r => {
  if (displayState !== state) { displayState = state; displayModels = new WeakMap(); }
  if (!displayModels.has(r)) displayModels.set(r, canonicalModelName(resolvedModel(r, state.mappings, state.modelAssignments)) || 'Модель неизвестна');
  return displayModels.get(r);
};
const groupScope = r => r.cost?.code === 'model-conflict' || modelAssignment(r, state.modelAssignments)?.scope === 'run'
  ? 'run'
  : modelAssignmentKey(r, 'name') ? 'name' : r.nodeId ? 'node' : 'run';
const fixKey = r => modelAssignmentKey(r, groupScope(r));

let nameStatsState, nameStats;
function sharedNameStats() {
  if (nameStatsState === state) return nameStats;
  nameStatsState = state;
  nameStats = new Map();
  for (const r of Object.values(state.runs)) {
    const k = modelAssignmentKey(r, 'name');
    if (!k) continue;
    if (!nameStats.has(k)) nameStats.set(k, { nodes: new Set(), generations: 0 });
    const g = nameStats.get(k);
    g.nodes.add(key(r.workspaceId, r.fileId, r.nodeId || r.runId));
    g.generations++;
  }
  return nameStats;
}

const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const date = v => v && Number.isFinite(new Date(v).getTime()) ? dateFormat.format(new Date(v)) : 'Неизвестно';

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'checked') n.checked = v;
    else if (k === 'value') n.value = v;
    else if (k === 'disabled') n.disabled = v;
    else if (k === 'hidden') n.hidden = !!v;
    else n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) n.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return n;
}
const btn = (label, fn, cls = '') => el('button', {
  type: 'button',
  class: cls,
  onClick: async e => { try { await fn(e); } catch (err) { toast(err.message, 'error'); } }
}, label);
const note = t => el('div', { class: 'notice' }, t);
const field = (label, ctrl) => el('label', { class: 'field' }, el('span', {}, label), ctrl);
const input = (name, value, type = 'text', props = {}) => {
  const n = el('input', { name, type, value: value ?? '', ...props });
  if (type === 'number') {
    n.addEventListener('wheel', e => {
      if (document.activeElement === n) e.preventDefault();
    }, { passive: false });
  }
  return n;
};
const actions = (...nodes) => el('div', { class: 'actions' }, ...nodes);

function toast(t, tone = 'info') {
  const box = $('#message');
  box.textContent = t;
  box.dataset.tone = tone;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.hidden = true, tone === 'error' ? 12000 : 4000);
}
$('#message').onclick = () => { clearTimeout(toast.timer); $('#message').hidden = true; };

async function rpc(m) {
  const r = await chrome.runtime.sendMessage(m);
  if (!r || r.error) throw Error(r?.error || 'Нет ответа от расширения. Повторите действие.');
  return r;
}
function bindDialogReturnFocus(d, opener) {
  d.addEventListener('close', () => {
    if (document.querySelector('dialog[open]')) return;
    if (opener && opener.isConnected) {
      opener.focus?.({ preventScroll: true });
    } else if (!document.activeElement || document.activeElement === document.body) {
      (document.querySelector('.topnav button.active') || main)?.focus?.({ preventScroll: true });
    }
  }, { once: true });
}
function ask(title, description) {
  return new Promise(resolve => {
    const d = $('#confirmDialog'), opener = document.activeElement;
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = description;
    let settled = false;
    const finish = v => { if (settled) return; settled = true; resolve(v); };
    const done = v => { d.close(); finish(v); };
    $('#confirmCancel').onclick = () => done(false);
    $('#confirmYes').onclick = () => done(true);
    d.oncancel = () => finish(false);
    d.addEventListener('close', () => finish(false), { once: true });
    bindDialogReturnFocus(d, opener);
    if (!d.open) d.showModal();
  });
}
async function mutate(m) {
  if (m.type === 'undo' || m.type === 'redo' || m.type === 'restore' && m.replaceSettings) await saveBeforeChange();
  await rpc(m);
  await load();
}

function download(name, body, type = name.endsWith('.txt') ? 'text/plain;charset=utf-8' : 'application/json') {
  const b = new Blob([typeof body === 'string' ? body : JSON.stringify(body, null, 2)], { type });
  const url = URL.createObjectURL(b), a = el('a', { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function chooseJSON() {
  return new Promise((resolve, reject) => {
    const i = el('input', { type: 'file', accept: '.json,application/json' });
    const cleanup = () => { i.onchange = i.oncancel = null; };
    i.oncancel = () => { cleanup(); resolve(null); };
    i.onchange = async () => {
      try {
        const f = i.files[0];
        cleanup();
        if (!f) return resolve(null);
        if (f.size > 40 * 1024 * 1024) throw Error('Файл больше 40 МБ');
        resolve(JSON.parse(await f.text()));
      } catch (e) { cleanup(); reject(e); }
    };
    i.click();
  });
}

function setTheme() {
  applyPageAppearance(state.settings);
  const light = document.body.classList.contains('light'), themeBtn = $('#theme');
  if (themeBtn) {
    themeBtn.setAttribute('aria-pressed', String(light));
    themeBtn.title = light ? 'Переключить на тёмную тему' : 'Переключить на светлую тему';
  }
  $('#brand').textContent = state.settings.title;
  document.title = state.settings.title;
}

const workspaceIds = () => {
  const ids = [...new Set([...selected].map(k => state.files[k]?.workspaceId).filter(Boolean))];
  const known = Object.keys(state.native?.accountPrices || {});
  return ids.length ? ids : known.length === 1 ? known : [];
};

async function load({renderNow = true, background = false} = {}) {
  const request = ++loadSequence, data = await rpc({ type: 'get', tabId });
  if (request !== loadSequence) return;
  // The user may have opened a picker or left the report while the worker was reading.
  if (background && deferWhileEditing()) return;
  state = data.state;
  context = data.context;
  session = data.session;
  state.bytes = data.bytes;
  displayState = null;
  displayModels = new WeakMap();
  summaryState = null;
  summaryValue = null;
  nameStatsState = null;
  nameStats = null;
  const activeFile = context?.fileKey ?? null;
  if (state.settings.autoFollow && lastActive !== activeFile) {
    lastActive = activeFile;
    selected = new Set(lastActive ? [lastActive] : []);
  }
  selected = new Set([...selected].filter(k => state.files[k]));
  setTheme();
  if (renderNow && (!background || view === 'report')) render();
}

function render() {
  if (!state) return;
  flushPendingSettings();
  closeActivePicker();
  closeActiveColorPicker();
  stickyControlsObserver?.disconnect?.();
  stickyControlsObserver = null;
  main.removeAttribute('aria-busy');
  for (const b of navButtons) {
    b.classList.toggle('active', b.dataset.view === view);
    b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false');
  }
  const preserve = view === 'report' && main.dataset.viewName === view;
  const focus = preserve ? document.activeElement : null;
  const action = focus?.dataset?.reportAction;
  const editing = focus?.name === 'filter' && main.contains(focus);
  const expanded = preserve ? [...main.querySelectorAll('.pace-info[open],.session-detail[open],.cap-editor[open]')].map(n=>n.className) : [];
  main.dataset.viewName = view;
  main.lang = view === 'settings' ? settingsLanguage() : 'ru';
  const settingsTab = navButtons.find(b => b.dataset.view === 'settings');
  settingsTab.lang = settingsLanguage();
  settingsTab.textContent = tr('Настройки', 'Settings');
  main.replaceChildren();
  if (view === 'settings') renderSettings();
  else if (view === 'catalog') renderCatalog();
  else if (view === 'data') { renderData(); appendNativeData(); }
  else renderReport();
  for (const name of expanded) {
    const node=main.querySelector('.'+name);
    if(node)node.open=true;
  }
  if(action)main.querySelector('[data-report-action="'+action+'"]')?.focus?.({preventScroll:true});
  if(focus?.name==='budget' && focus.dataset.scope===main.querySelector('[name=budget]')?.dataset.scope){
    const target=main.querySelector('[name=budget]');
    target.focus?.({preventScroll:true});
    target.setSelectionRange?.(focus.selectionStart,focus.selectionEnd);
  }
  if(editing){
    const search=main.querySelector('[name=filter]');
    search?.focus?.({preventScroll:true});
    search?.setSelectionRange?.(focus.selectionStart,focus.selectionEnd);
  }
  const controls = document.querySelector('.report-controls');
  if (controls && typeof ResizeObserver !== 'undefined') {
    stickyControlsObserver = new ResizeObserver(updateStickyMetrics);
    stickyControlsObserver.observe(controls);
  }
  updateStickyMetrics();
}

const selectedRuns = () => Object.values(state.runs).filter(r => selected.has(fileKey(r)));
const summary = () => {
  const selection = JSON.stringify([...selected].sort());
  if (summaryState !== state || summarySelection !== selection) {
    summaryState = state;
    summarySelection = selection;
    summaryValue = summarize(selectedRuns(), state.rates, state.mappings, state.modelAssignments);
  }
  return summaryValue;
};
const periodSummary = () => {
  const allSum = summary();
  if (reportScope === 'history' && periodFilter === 'all') return {sum:allSum,allSum,excludedUndated:0};
  const source = selectedRuns().filter(r=>inScope(r,session,reportScope));
  const {runs,excludedUndated} = filterRunsByPeriod(source,periodFilter);
  return {sum:summarize(runs,state.rates,state.mappings,state.modelAssignments), allSum, excludedUndated};
};
function chooseScope(scope) {
  if(scope==='tab' && !session?.current) return;
  if(scope!==reportScope) {
    reportScope=scope;
    periodFilter='all';
    filter=''; statusFilter='all'; onlyUnknown=false; nodeModel='';
  }
  view='report';
  render();
  main.querySelector('[data-report-action="'+scope+'"]')?.focus?.({preventScroll:true});
}
function exportPitch(format) {
  try {
    const {sum}=periodSummary();
    const pitch=buildPitch(sum.rows,moneySettings(),{scope:reportScope,period:periodFilter,mappings:state.mappings});
    downloadPitch(pitch,format);
    toast('Смета '+(format==='md'?'Markdown':format.toUpperCase())+' · '+pitch.models.length+' мод. · без имён и ID');
  } catch(e) { toast(e.message,'error'); }
}
const moneySettings = () => effectiveMoneySettings(state.settings, workspaceIds(), state.native?.accountPrices || {});

function moneyBlock(value, maxValue = null, ms = moneySettings()) {
  const m = value === null ? { usd: null, rub: null } : money(value, ms);
  const hi = maxValue === null ? m : money(maxValue, ms);
  return el(
    'div',
    { class: 'money' },
    el('div', {}, el('strong', {}, range(m.usd, hi.usd)), el('span', { class: 'label' }, ' USD')),
    el('div', {}, el('strong', {}, range(m.rub, hi.rub)), el('span', { class: 'label' }, ' ₽'))
  );
}

function renderBudgetMeter(alert, titlePrefix, ms) {
  const {cap, spent, fill, level, estimate, unknown, reason, remaining}=alert;
  const equivalent = ms && reason==='safe' ? money(remaining,ms).usd : null;
  const status = budgetLabel(alert) + (equivalent!=null ? ' · ≈ '+fmt(equivalent)+' USD' : '') +
    (unknown && reason!=='partial'?' · без цены '+unknown:'');
  const label = (estimate?'≈ ':'')+fmt(spent)+' / '+fmt(cap)+' кр.';
  return el('div', {class:'budget small is-'+level,'data-level':level,role:'status'},
    el('div',{class:'budget-head'},
      el('strong',{title:titlePrefix},middleTruncate(titlePrefix,52)),
      el('span',{class:'budget-pct'},spent===null?'Лимит '+fmt(cap)+' кр.':label)
    ),
    fill===null?null:el('div',{class:'budget-bar',role:'progressbar','aria-label':titlePrefix,
      'aria-valuenow':String(fill),'aria-valuemin':'0','aria-valuemax':'100','aria-valuetext':label},
      el('i',{style:'width:'+fill+'%'})),
    el('p',{class:'budget-status'},status));
}

function dailySpendBreakdown(sum, ms) {
  const daily = computeDailySpend(sum.rows, { maxDays: 7 });
  if (!daily.days.length) return null;
  const peak = daily.maxDayCredits || 1;
  return el(
    'div',
    { class: 'daily-spend' },
    el('p', { class: 'small muted' }, `Расход по дням (последние ${daily.days.length} дн. активности):`),
    ...daily.days.map(d => {
      const share = d.totalCredits > 0 ? Math.max(4, Math.round(d.totalCredits / peak * 100)) : 0;
      const m = money(d.totalCredits, ms);
      const [yy, mm, dd] = d.dateKey.split('-');
      const prefix = d.estimateCount > 0 ? '≈ ' : '';
      return el(
        'div',
        { class: 'daily-row' },
        el('div', { class: 'daily-head' },
          el('span', {}, `${dd}.${mm}.${yy} · ${d.runsCount} зап.` + (d.unknownCount ? ` (${d.unknownCount} ?)` : '')),
          el('strong', {}, d.totalCredits==null?'Без цены':`${prefix}${fmt(d.totalCredits)} кр.` + (m.rub != null ? ` · ${fmt(m.rub)} ₽` : ''))
        ),
        el('div', { class: 'top-model-bar' }, el('i', { style: `width:${share}%` }))
      );
    }),
    daily.undatedCount ? el('p', { class: 'small muted' }, `Записей без даты запуска: ${daily.undatedCount}.`) : null
  );
}

function topModelBreakdown(sum, ms) {
  const byModel = new Map();
  for (const r of sum.rows) {
    const val = centralCredits(r.cost);
    if (val == null || val <= 0) continue;
    const m = modelOf(r);
    byModel.set(m, (byModel.get(m) || 0) + val);
  }
  const top = [...byModel.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (!top.length) return null;
  const totalKnown = [...byModel.values()].reduce((a, b) => a + b, 0) || 1;
  return el(
    'div',
    { class: 'top-models' },
    el('p', { class: 'small muted' }, 'Крупнейшие статьи расхода (по оценке / факту):'),
    ...top.map(([name, cr]) => {
      const share = Math.round(cr / totalKnown * 100);
      const m = money(cr, ms);
      return el(
        'div',
        { class: 'top-model-row' },
        el('div', { class: 'top-model-head' },
          el('span', { title: name }, middleTruncate(name, 34)),
          el('strong', {}, `${fmt(cr)} кр. (${share}%` + (m.rub != null ? ` · ${fmt(m.rub)} ₽` : '') + ')')
        ),
        el('div', { class: 'top-model-bar' }, el('i', { style: `width:${share}%` }))
      );
    })
  );
}

function renderReport() {
  const { sum, allSum, excludedUndated } = periodSummary();
  const total = reportTotal(sum), ms = moneySettings();
  const activePeriodMeta = PERIOD_FILTERS.find(p => p.id === periodFilter) || PERIOD_FILTERS[0];
  const history = reportScope === 'history';
  const periodSuffix = history
    ? periodFilter === 'all' ? 'сохранённая история' : activePeriodMeta.label.toLowerCase()
    : SCOPES[reportScope].toLowerCase()+(periodFilter!=='all'?' · '+activePeriodMeta.label.toLowerCase():'');

  const hero = el(
    'section',
    { class: 'hero' },
    scopeBar(reportScope,session,chooseScope),
    el('div', { class: 'hero-head' },
      el('div', { class: 'hero-amount' },
        el('div', { class: 'total' }, total === null ? '—' : (sum.estimateCount ? '≈ ' : '') + fmt(total), el('small', {}, 'кредитов')),
        el('div', { class: 'label' }, sum.estimateCount ? `Оценка расхода · ${periodSuffix}` : sum.actualCount ? `Фактические списания · ${periodSuffix}` : `Расход · ${periodFilter === 'all' ? 'данных недостаточно' : periodSuffix}`)
      ),
      moneyBlock(total, null, ms)
    )
  );
  if (!history) {
    hero.append(el('div',{class:'session-note'},sessionNote(reportScope,session)));
    if (sum.total) {
      hero.append(paceView(null,sessionTrend(sum.rows,reportScope==='tab'?session.tabSince:session.since)));
      const breakdown=tabBreakdown(sum.rows,session,state.files);
      if (breakdown) hero.append(breakdown);
    } else hero.append(el('p',{class:'small muted'},'Откройте проект в Weavy. Здесь появятся новые запуски с датой. Импорт и старая история не учитываются.'));
  }
  if (history && allSum.total > 0) {
    const pace = burnRate(allSum.rows, state.budgets[key(...[...selected].sort())]);
    if (pace.datedRuns > 0) {
      const mkPaceBtn = (pid, label, data) => {
        const active = periodFilter === pid;
        const valText = spendLabel(data);
        const b = el('button', {
          type: 'button',
          class: 'pace-chip' + (active ? ' is-active' : ''),
          'data-pace-id': pid,
          'aria-pressed': String(active),
          onClick: () => {
            const hadFocus = document.activeElement === b;
            periodFilter = active ? 'all' : pid;
            render();
            if (hadFocus) document.querySelector(`.pace-chip[data-pace-id="${pid}"]`)?.focus?.({ preventScroll: true });
          }
        }, `${label}: ${valText} (${data.runs})`);
        return b;
      };
      hero.append(el('div', { class: 'pace-strip', role: 'group', 'aria-label': 'Быстрый срез расхода по окнам времени' },
        mkPaceBtn('today', 'Сегодня', pace.today),
        mkPaceBtn('7d', '7 дн.', pace.week),
        ...(periodFilter !== 'all' ? [el('button', {
          type: 'button',
          class: 'pace-chip',
          onClick: e => {
            const hadFocus = document.activeElement === e.currentTarget;
            periodFilter = 'all';
            render();
            if (hadFocus) (document.querySelector('.pace-chip') || document.querySelector('.filter-chip[data-period-id="all"]'))?.focus?.({ preventScroll: true });
          }
        }, '× Сбросить период')] : [])
      ));
      if (pace.month.runs || pace.priorMonth.runs) hero.append(paceView(pace,null,state.settings.budgetAlertPercent));
    } else if (periodFilter !== 'all') {
      hero.append(el('div', { class: 'pace-strip' },
        el('button', {
          type: 'button',
          class: 'pace-chip',
          onClick: e => {
            const hadFocus = document.activeElement === e.currentTarget;
            periodFilter = 'all';
            render();
            if (hadFocus) document.querySelector('.filter-chip[data-period-id="all"]')?.focus?.({ preventScroll: true });
          }
        }, '× Сбросить период')
      ));
    }
  }
  if (sum.total) hero.append(pitchBar(exportPitch));
  if (sum.estimateCount) hero.append(el('p', { class: 'small muted' }, 'Средняя оценка по доступным тарифам. Источники и границы расчёта — в подробностях.'));
  if (sum.estimateCount && !sum.actualCount) hero.append(el('p', { class: 'small muted' }, 'Фактические списания и полнота истории не подтверждены.'));
  if (sum.excluded) hero.append(el('p', { class: 'small muted' }, 'Технических запусков вне расходов: ' + sum.excluded + '.'));
  if (excludedUndated) hero.append(el('p', { class: 'small muted' }, `Без даты запуска вне периода: ${excludedUndated}.`));
  if (sum.unknown) hero.append(el('p', { class: 'warn small' }, sum.unknown + ' записей без оценки. Итог может быть выше.'));
  if (history && !sum.total) hero.append(el('p', { class: 'muted small' }, periodFilter === 'all' ? 'Нет данных о запусках. Это не означает нулевой расход.' : 'За выбранный период запусков не найдено.'));

  if (selected.size) {
    const {budgetAlertPercent:threshold}=state.settings;
    const cap=state.budgets[key(...[...selected].sort())];
    const current=budgetAlert(cap,allSum,threshold);
    const group=selected.size>1;
    if(current)hero.append(renderBudgetMeter(current,(group?'Бюджет набора':'Бюджет проекта')+
      (history && periodFilter==='all'?'':' · всего'),ms));
    if(group)for(const alert of projectAlerts(selected,state.budgets,allSum.rows,threshold)){
      const f=state.files[alert.fk];
      hero.append(renderBudgetMeter(alert,(f?.name||'Проект')+' · '+f?.workspaceId));
    }
    hero.append(budgetEditor());
  }

  hero.append(el('p', { class: 'small muted' }, (ms.creditSource || CREDIT_PLANS.find(p => p.id === state.settings.creditPlan)?.name || 'Своя цена кредита') + ' · курс ' + (state.settings.fxMode === 'auto' ? 'ЦБ на ' + state.settings.fxDate : 'задан вручную')));
  main.append(hero);

  if (sum.unknown || sum.rows.some(r => recentlyAssigned.has(fixKey(r)))) main.append(unknownPanel(sum));
  if (sum.estimateCount) main.append(precisionPanel(sum));
  if (!allSum.total && !state.native?.lastSeen) main.append(note('Ожидаю данные Weavy. После обновления расширения перезагрузите страницу проекта. Встроенный адаптер распознаёт файлы, записи запусков и текущие цены.'));
  main.append(filePicker());

  const details = el(
    'details',
    { class: 'calculation-details' },
    el('summary', {}, 'Подробнее о расчёте'),
    el('div', { class: 'metrics' }, ...[
      [sum.actualCount, 'подтверждено списанием'],
      [sum.singleCount, 'рассчитано одной суммой'],
      [sum.rangeCount, 'только диапазон'],
      [sum.unknown, 'без оценки']
    ].map(([v, l]) => el('div', { class: 'metric' }, el('strong', {}, String(v)), l))),
    el('div', { class: 'progress' }, el('i', { style: 'width:' + (sum.total ? (sum.actualCount + sum.singleCount) / sum.total * 100 : 0) + '%' })),
    topModelBreakdown(sum, ms),
    dailySpendBreakdown(sum, ms),
    el('p', { class: 'small muted' }, 'Записей: ' + sum.total + ' · нод: ' + sum.nodes + '. Шкала не включает диапазоны. История: частичная, полнота не подтверждена. Последнее обновление: ' + date(state.updatedAt)),
    el('p', { class: 'small muted' }, '10 000 кр. = ' + fmt(ms.usdPer10k) + ' USD · 1 USD = ' + fmt(state.settings.rubPerUsd, 4) + ' ₽. Округление только при отображении.'),
    el('p', { class: 'small muted' }, 'Деньги — эквивалент по выбранной цене кредита и текущему курсу, не история платежей. Списания учитываются только по операциям debit со стабильным ID; предварительная цена в итог не входит.')
  );
  if (state.native?.lastSeen) details.append(el('p', { class: 'small muted' }, 'Weavy: распознано ' + Object.keys(state.files).length + ' файлов и ' + Object.keys(state.runs).length + ' записей генераций. Доступные старые результаты оцениваются автоматически; неизвестные параметры цены дают диапазон.'));
  if (selected.size === 1 && context) {
    details.append(btn('Связать с текущей страницей', async () => {
      if (await ask('Связать файл с открытой страницей?', `Подтвердите, что ${state.files[[...selected][0]].name} сейчас открыт в Weavy. Это сохранит ссылку для кнопки «Показать в Weavy».`)) {
        await mutate({ type: 'bind', tabId, fileKey: [...selected][0] });
      }
    }));
  }
  main.append(details);

  const controls = el('section', { class: 'report-controls', 'aria-label': 'Вид и поиск генераций' });
  const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Группировка генераций' });
  for (const [id, label] of [['models', 'По моделям'], ['nodes', 'По нодам'], ['runs', 'По запускам']]) {
    const b = btn(label, e => {
      const hadFocus = document.activeElement === e.currentTarget;
      group = id;
      render();
      if (hadFocus) document.querySelector(`.tabs [data-group-id="${id}"]`)?.focus?.({ preventScroll: true });
    }, group === id ? 'active' : '');
    b.dataset.groupId = id;
    b.setAttribute('aria-pressed', String(group === id));
    tabs.append(b);
  }
  controls.append(tabs);
  main.append(controls);

  const search = input('filter', filter, 'search', { placeholder: 'Модель, нода или ID запуска (/)', 'aria-label': 'Поиск запусков' });
  search.oninput = () => { filter = search.value; drawRows(sum); };
  const sorting = sortControl(rowsSort, v => { rowsSort = v; drawRows(sum); });

  const statusCounts = computeStatusCounts(sum.rows);
  const periodBar = el('div', { class: 'chip-group', role: 'group', 'aria-label': 'Фильтр по периоду' });
  for (const pf of PERIOD_FILTERS) {
    const active = periodFilter === pf.id;
    const chip = el('button', {
      type: 'button',
      class: 'filter-chip' + (active ? ' is-active' : ''),
      'data-period-id': pf.id,
      'aria-pressed': String(active),
      onClick: () => {
        const hadFocus = document.activeElement === chip;
        periodFilter = pf.id;
        render();
        if (hadFocus) document.querySelector(`.filter-chip[data-period-id="${pf.id}"]`)?.focus?.({ preventScroll: true });
      }
    }, pf.shortLabel);
    periodBar.append(chip);
  }

  const statusBar = el('div', { class: 'chip-group', role: 'group', 'aria-label': 'Фильтр по статусу расчёта' });
  const statusChips = new Map();
  for (const sf of STATUS_FILTERS) {
    const active = statusFilter === sf.id;
    const cnt = statusCounts[sf.id] ?? 0;
    const chip = el('button', {
      type: 'button',
      class: 'filter-chip' + (active ? ' is-active' : ''),
      'data-status-id': sf.id,
      'aria-pressed': String(active),
      onClick: () => {
        statusFilter = sf.id;
        onlyUnknown = sf.id === 'unresolved';
        for (const [k, b] of statusChips) {
          const isAct = k === statusFilter;
          b.classList.toggle('is-active', isAct);
          b.setAttribute('aria-pressed', String(isAct));
        }
        drawRows(sum);
      }
    }, `${sf.label} (${cnt})`);
    statusChips.set(sf.id, chip);
    statusBar.append(chip);
  }

  controls.append(
    el('div', { class: 'toolbar' }, search, sorting),
    el('div', { class: 'quick-filters' }, periodBar, statusBar)
  );

  if (nodeModel) main.append(actions(el('span', { class: 'pill' }, nodeModel), btn('Сбросить модель', () => { nodeModel = ''; render(); })));
  if (sum.unknown) main.append(actions(btn('← Предыдущая без оценки', () => nextUnknown(-1)), btn('Следующая без оценки →', () => nextUnknown(1))));
  main.append(el('div', { id: 'rows' }));
  drawRows(sum);

  main.append(el(
    'details',
    {},
    el('summary', {}, 'Экспорт и снимок'),
    el('p',{class:'small muted'},'Файлы для внутренней работы могут содержать ID и названия. Для клиента используйте «Смета по моделям» под итогом.'),
    actions(
      btn('Скачать проверку расчёта', exportPricingAudit),
      btn('Копировать сводку', copySummary),
      btn('CSV с ID', () => download('weavy-credits-report.csv', csv(sum.rows), 'text/csv;charset=utf-8')),
      btn('JSON', () => download('weavy-credits-runs.json', { schema: 1, runs: selectedRuns() })),
      btn('Снимок расчёта', () => download('weavy-credits-snapshot.json', {
        schema: 1, type: 'report-snapshot', scope:reportScope, period:periodFilter, createdAt: new Date().toISOString(),
        files: [...selected].map(k => state.files[k]), settings: state.settings,
        effectiveMoney: moneySettings(), catalogVersion: CATALOG_VERSION, rates: state.rates,
        mappings: state.mappings, modelAssignments: state.modelAssignments, summary: sum, coverage: 'partial'
      }))
    )
  ));
}

function unknownPanel(sum) {
  const groups = new Map();
  for (const r of sum.rows) {
    const k = fixKey(r);
    if (!needsModel(r) && !recentlyAssigned.has(k)) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const unknown = sum.rows.filter(r => r.cost.kind === 'unknown'), missing = unknown.filter(needsModel).length;
  const box = el('section', { class: 'card model-fixes' }, el('h3', {}, groups.size ? missing ? 'Уточните модель · ' + missing + ' без тарифа' : 'Модели уточнены' : 'Без оценки · ' + unknown.length));
  if (groups.size) box.append(el('p', { class: 'small muted' }, 'Выбор сохраняется сразу. Под полем указано, к каким генерациям он применяется.'));
  const list = el('div', { class: 'model-fix-list' }), count = el('p', { class: 'small muted' });
  const draw = () => {
    list.replaceChildren();
    const fq = fixesSearch.trim().toLowerCase();
    const matches = [...groups]
      .filter(([k, rr]) => !fq || [k, ...rr.flatMap(r => [r.nodeName, sourceModelName(r), modelOf(r), state.files[fileKey(r)]?.name])].join(' ').toLowerCase().includes(fq))
      .sort((a, b) => (sourceModelName(a[1][0]) || a[0]).localeCompare(sourceModelName(b[1][0]) || b[0], 'ru', { numeric: true, sensitivity: 'base' }));

    for (const [k, rr] of matches.slice(0, 6)) {
      const r = rr[0], scope = groupScope(r), picked = modelAssignment(r, state.modelAssignments);
      const pending = rr.filter(x => x.cost.kind === 'unknown').length;
      const nodes = new Set(rr.map(x => key(x.workspaceId, x.fileId, x.nodeId || x.runId))).size;
      const card = el(
        'div',
        { class: 'model-fix', 'data-model-target': k },
        el('div', { class: 'rowtop' }, el('strong', { class: 'rowtitle' }, sourceModelName(r) || r.nodeId || 'Генерация'), el('span', { class: 'badge ' + (pending ? 'warn' : '') }, pending ? 'Без оценки: ' + pending : 'Пересчитано')),
        el('p', { class: 'small muted' }, 'Нод: ' + nodes + ' · генераций: ' + rr.length)
      );
      if (!picked) card.append(el('p', { class: 'small muted' }, 'Распознано: ' + (r.model || r.native?.estimateModel || r.native?.modelHint || 'модель не определена')));
      const hint = r.native?.estimateModel || r.native?.modelHint;
      if (hint && hint !== sourceModelName(r)) card.append(el('p', { class: 'small muted' }, 'Модель ноды: ' + hint));
      card.append(inlineModel(r, scope, 'fixes'));
      if (picked) {
        const estimated = rr.filter(x => x.cost.kind === 'estimate'), actual = rr.filter(x => x.cost.kind === 'actual');
        card.append(el('p', { class: 'small ' + (pending ? 'warn' : 'muted') },
          pending ? 'Модель сохранена. ' + (rr.find(x => x.cost.kind === 'unknown').cost.reason || 'Для расчёта ещё нужны данные запуска')
            : estimated.length ? 'Оценка: ' + fmt(estimated.reduce((n, x) => n + centralCredits(x.cost), 0)) + ' кр.'
              : 'Сумма подтверждена списанием'
        ));
        if (actual.length) card.append(el('p', { class: 'small muted' }, 'Подтверждено списанием: ' + fmt(actual.reduce((n, x) => n + x.cost.credits, 0)) + ' кр.'));
      }
      list.append(card);
    }
    count.textContent = matches.length > 6 ? 'Показано 6 из ' + matches.length + ' названий. Найдите нужное через поиск.' : !matches.length && groups.size ? 'Совпадений нет. Измените запрос.' : '';
  };
  if (groups.size > 6 || fixesSearch) {
    const search = input('fixesSearch', fixesSearch, 'search', { placeholder: 'Найти модель, ноду или файл', 'aria-label': 'Поиск неподсчитанных моделей' });
    search.oninput = () => { fixesSearch = search.value; draw(); };
    box.append(search);
  }
  draw();
  box.append(list, count);
  const other = unknown.filter(r => !needsModel(r));
  if (other.length) {
    box.append(el('details', {}, el('summary', {}, other.length + ' без оценки по другим причинам'), ...[...new Set(other.map(r => r.cost.reason || 'Недостаточно данных'))].map(why => el('p', { class: 'small muted' }, why))));
  }
  return box;
}

function needsModel(r) {
  if (r.cost.kind !== 'unknown' || r.eventConflict || r.snapshotConflict || r.parameters.pricingConflict || r.events?.some(e => e.kind === 'refund') || r.native?.refundedAt || !['completed', 'succeeded', 'success'].includes(r.status.toLowerCase())) return false;
  const model = canonicalModelName(modelOf(r));
  return r.cost.code === 'model-conflict' || (!catalogEntry(model) || catalogEntry(model).kind === 'unknown') && !state.rates.some(t => modelIdentity(canonicalModelName(t.model)) === modelIdentity(model));
}

let modelChoicesState = null, modelChoicesCache = [];
function modelChoices() {
  if (modelChoicesState === state) return modelChoicesCache;
  const choices = new Map(availableModels(state).map(e => [modelValue(e), {
    name: e.name, model: modelValue(e), category: e.category,
    searchTerms: e.category === 'llm' ? ['Any LLM', 'AnyLLM', 'Large Language Model', 'Текстовая модель'] : [],
    hasTariff: e.kind !== 'unknown', aliases: [...(e.aliases || [])],
    hint: e.kind === 'formula' ? 'Цена по параметрам'
      : e.min == null ? (e.category === 'llm' ? 'LLM · ' : '') + 'Тариф Weavy не получен' + (e.quoteMin != null ? ' · текущий ориентир ' + range(e.quoteMin, e.quoteMax) + ' кр.' : '')
        : range(e.min, e.max) + ' кр. / результат'
  }]));
  for (const t of state.rates) {
    const model = canonicalModelName(t.model), old = choices.get(model);
    if (old) { old.aliases.push(t.model, t.label); old.hint = 'Мой тариф / каталог'; }
    else choices.set(model, { name: t.label === t.model ? model : t.label + ' · ' + model, model, aliases: [t.model, t.label], hint: 'Мой тариф: ' + fmt(t.rate) + ' кр. / ' + unitLabel(t.unit) });
  }
  modelChoicesState = state;
  modelChoicesCache = [...choices.values()].sort((a, b) => compareModelNames(a.name, b.name));
  return modelChoicesCache;
}

function inlineModel(r, scope = 'run', area = 'rows') {
  const k = modelAssignmentKey(r, scope), picked = modelAssignment(r, state.modelAssignments);
  const value = state.modelAssignments?.[k] || (picked?.scope === scope ? picked.model : '');
  const detected = canonicalModelName(modelOf(r));
  const picker = modelPicker({
    entries: modelChoices(),
    value,
    fallbackValue: !needsModel(r) ? detected : '',
    suggestionHints: modelSuggestionHints(r),
    suggestedFor: !r.model ? r.native?.outputs?.find(o => o.model)?.model || sourceModelName(r) : sourceModelName(r),
    label: scope === 'name' ? 'Модель для всех «' + sourceModelName(r) + '»' : scope === 'node' ? 'Модель для этих генераций ноды' : 'Модель этой генерации',
    onSelect: async target => {
      const sequence = ++assignmentSequence, top = picker.getBoundingClientRect?.().top;
      busy++;
      try {
        await rpc({ type: 'assignModel', key: runKey(r), scope, target });
        recentlyAssigned.add(k);
        deferredRefresh = false;
        await load({renderNow:false});
        if (sequence !== assignmentSequence) return;
        render();
        const next = [...document.querySelectorAll('.model-picker')].find(n => n.dataset.assignmentKey === k && n.dataset.pickerArea === area);
        next?.focusField?.();
        if (next && Number.isFinite(top) && typeof window.scrollBy === 'function') {
          const current = next.getBoundingClientRect().top;
          window.scrollBy({ top: current - top, behavior: 'instant' });
        }
      } finally { busy--; resumeRefresh(); }
    },
    onClose: resumeRefresh
  });
  picker.dataset.assignmentKey = k;
  picker.dataset.pickerArea = area;
  const shared = scope === 'name' ? sharedNameStats().get(k) : null;
  const control = picker.querySelector('input'), scopeId = control.id + '-scope';
  control.setAttribute('aria-describedby', control.id + '-status ' + scopeId);
  picker.append(el('p', { id: scopeId, class: 'small muted model-scope' }, scope === 'name' ? 'Во всех сохранённых файлах · нод: ' + (shared?.nodes.size || 0) + ' · включая новые генерации' : scope === 'node' ? 'Эта нода и исходная модель в данном файле' : 'Только эта генерация'));
  if (picked && (!value || picked.scope !== scope)) picker.append(el('p', { class: 'small muted' }, 'Для этой генерации: ' + modelOf(r) + ' · ' + ({ name: 'общее уточнение названия', node: 'уточнение ноды', run: 'отдельное уточнение генерации' }[picked.scope])));
  return picker;
}

function executionDetails(r) {
  const c = executionCheck(r, state.rates, state.mappings, state.modelAssignments);
  return el(
    'details',
    {},
    el('summary', {}, 'Проверка расчёта · ' + ({ Confirmed: 'подтверждено', Calculated: 'расчёт по тарифу', Estimated: 'оценка', Unknown: 'неизвестно' }[c.status] || c.status)),
    ...[
      'Запуск: ' + (c.executionFound ? 'найден' : 'не найден'),
      'Нода: ' + (c.nodeFound ? 'найдена' : 'не загружена'),
      'Модель в истории: ' + (c.historicalModel || 'не указана'),
      'Модель ноды для оценки: ' + (c.nodeModel || 'не определена'),
      ...(c.assignedModel ? ['Выбрано вами: ' + c.assignedModel + ' · ' + ({ name: 'для всех с этим названием', node: 'для этой ноды', run: 'для этой генерации' }[c.assignmentScope])] : []),
      'Тариф: ' + (c.tariffFound ? 'найден' : 'не найден'),
      'Результатов: ' + (c.resultCount ?? 'неизвестно'),
      ...(r.cost?.kind === 'estimate' && r.cost.maxCredits > r.cost.credits ? ['Границы оценки: ' + range(r.cost.credits, r.cost.maxCredits) + ' кр. · на экране показана середина'] : [])
    ].map(t => el('p', { class: 'small muted' }, t))
  );
}

const needsPrecision = c => c.kind === 'unknown' || c.kind === 'estimate' && (c.maxCredits ?? c.credits) !== c.credits;
function precisionPanel(sum) {
  const box = el('details', { class: 'card precision' }, el('summary', {}, 'Из чего складывается сумма'));
  if (sum.actualCount) box.append(el('p', { class: 'small' }, 'Подтверждено списаниями: ' + fmt(sum.actual) + ' кр.'));
  box.append(el('p', { class: 'small muted' }, 'Для диапазонов показана середина. Это ориентир, а не статистически наиболее вероятное значение.'));
  box.append(el('div', { class: 'rowtop' }, el('span', {}, 'Расчёт одной суммой · ' + sum.singleCount + ' записей'), el('strong', {}, '≈ ' + fmt(sum.singleEstimate) + ' кр.')));
  if (sum.rangeCount) box.append(el('div', { class: 'rowtop warn' }, el('span', {}, 'Требуют уточнения · ' + sum.rangeCount + ' записей'), el('strong', {}, range(sum.rangeMin, sum.rangeMax) + ' кр.')));
  box.append(el('p', { class: 'small muted' }, 'Одна сумма по тарифу — ещё не подтверждённое списание. Источник и сохранённые параметры доступны в каждой записи.'));
  if (sum.rangeCount) {
    const groups = new Map();
    for (const r of sum.rows.filter(r => needsPrecision(r.cost))) {
      const model = modelOf(r);
      if (!groups.has(model)) groups.set(model, { n: 0, spread: 0, reasons: new Set() });
      const g = groups.get(model);
      g.n++;
      g.spread += (r.cost.maxCredits ?? 0) - (r.cost.credits ?? 0);
      g.reasons.add(r.cost.gap || r.cost.reason || 'Не хватает данных');
    }
    for (const [model, g] of [...groups].sort((a, b) => b[1].spread - a[1].spread).slice(0, 10)) {
      box.append(el('div', { class: 'precision-row' }, el('strong', {}, model), el('p', { class: 'small' }, g.n + ' записей · разброс ' + fmt(g.spread) + ' кр.'), el('p', { class: 'small muted' }, [...g.reasons].join('; '))));
    }
    box.append(actions(btn('Показать, что уточнить', e => {
      const hadFocus = document.activeElement === e?.currentTarget;
      onlyUnknown = true;
      statusFilter = 'unresolved';
      nodeModel = '';
      filter = '';
      group = 'runs';
      render();
      if (hadFocus) document.querySelector('.filter-chip[data-status-id="unresolved"]')?.focus?.({ preventScroll: true });
    }), btn('Скачать проверку расчёта', exportPricingAudit)));
  }
  return box;
}

function exportPricingAudit() {
  const runs = selected.size ? selectedRuns() : Object.values(state.runs);
  download('weavy-credits-pricing-audit.json', pricingAudit(runs, state.rates, state.mappings, moneySettings(), state.modelAssignments));
  toast('Сохранены модели, параметры и расчёт. Идентификаторы заменены; названия проектов, промпты и медиа не включены.');
}

function filePicker() {
  const expanded = filesExpanded ?? !selected.size;
  const box = el('details', { class: 'section file-picker', ...(expanded ? { open: '' } : {}) }, el('summary', {}, 'Файлы', el('span', { class: 'file-selection-count' }, selected.size + ' из ' + Object.keys(state.files).length)));
  box.addEventListener('toggle', () => filesExpanded = box.open);
  const search = input('fileSearch', fileSearch, 'search', { placeholder: 'Найти файл', 'aria-label': 'Поиск файлов' });
  const list = el('div', { class: 'files' });
  const draw = () => {
    list.replaceChildren();
    const q = fileSearch.trim().toLowerCase();
    const files = Object.entries(state.files).filter(([k, f]) => !q || (f.name + ' ' + f.fileId).toLowerCase().includes(q));
    for (const [k, f] of files) {
      const fullName = f.name || f.fileId;
      const c = el('input', { type: 'checkbox', checked: selected.has(k) });
      c.onchange = () => { if (c.checked) selected.add(k); else selected.delete(k); render(); };
      list.append(el('label', { class: 'file', title: fullName }, c, el('span', {}, middleTruncate(fullName, 44), el('small', {}, (context?.fileKey === k ? 'Открыт сейчас · ' : '') + f.workspaceId))));
    }
    if (!files.length) list.append(el('p', { class: 'muted small' }, 'Файлы появятся после получения истории запусков.'));
  };
  search.oninput = () => { fileSearch = search.value; draw(); };
  draw();
  box.append(search, list, actions(
    btn('Только этот файл', () => {
      selected = new Set(context?.fileKey ? [context.fileKey] : []);
      if (!context?.fileKey) toast('Открытый файл пока не определён. Дождитесь подключения или свяжите импортированный файл с текущей страницей.');
      render();
    }),
    btn('Сбросить выбор', () => { selected.clear(); render(); }),
    btn('Сохранить набор', () => saveSet())
  ));
  if (state.sets.length) {
    const select = el('select', { 'aria-label': 'Сохранённые наборы' }, el('option', { value: '' }, 'Сохранённые наборы…'), ...state.sets.map(s => el('option', { value: s.id }, s.name)));
    select.onchange = () => {
      const s = state.sets.find(s => s.id === select.value);
      if (s) { selected = new Set(s.files); render(); }
    };
    box.append(select);
  }
  return box;
}

function saveSet() {
  if (!selected.size) return toast('Сначала выберите файлы.');
  const d = $('#rateDialog'), opener = document.activeElement;
  $('#dialog-title').textContent = 'Сохранить набор';
  $('#rateBody').replaceChildren();
  const name = input('setname', 'Набор файлов');
  $('#rateBody').append(field('Название набора', name), el('div', { class: 'dialog-footer' }, btn('Отмена', () => d.close()), btn('Сохранить', async () => { await mutate({ type: 'set', name: name.value, files: [...selected] }); d.close(); }, 'primary')));
  bindDialogReturnFocus(d, opener);
  d.showModal();
  name.focus?.();
}

const capDrafts=new Map();
let capTarget;
function budgetEditor() {
  const files=[...selected].sort();
  const groupKey=key(...files);
  const editor=el('details',{class:'cap-editor'},
    el('summary',{},files.length>1?'Лимиты проектов и набора':'Лимит проекта'),
    el('p',{class:'small muted'},'По всей сохранённой истории. Предупреждение от '+fmt(state.settings.budgetAlertPercent)+'%, красный индикатор от 100%. Лимит не блокирует генерацию.'));
  const targets=new Map([[groupKey,files]]);
  if(files.length>1){
    const pick=el('select',{'aria-label':'Применить лимит к'},
      el('option',{value:groupKey},'Весь набор · '+files.length));
    for(const fk of files){
      const f=state.files[fk];
      targets.set(key(fk),[fk]);
      pick.append(el('option',{value:key(fk)},(f.name||'Проект')+' · '+f.workspaceId));
    }
    if(!targets.has(capTarget))capTarget=groupKey;
    pick.value=capTarget;
    pick.addEventListener('change',()=>{capTarget=pick.value;paint();});
    editor.append(field('Лимит для',pick));
  } else capTarget=groupKey;
  const form=el('div');
  editor.append(form);
  function paint(){
    const scope=capTarget;
    const saved=state.budgets[scope]??null;
    const draft=capDrafts.get(scope);
    const expected=draft?draft.expected:saved;
    const amount=input('budget',draft?.value??saved,'text',{inputmode:'decimal',maxlength:80,placeholder:'Не задан','data-scope':scope});
    amount.addEventListener('input',()=>{
      capDrafts.set(scope,{expected,value:amount.value});
      amount.removeAttribute('aria-invalid');
    });
    let pending=false;
    const commit=async value=>{
      if(pending)return;
      if(expected!==saved)throw Error('Сначала сверьте изменённый лимит и сбросьте черновик.');
      pending=true;
      amount.disabled=true;
      const revision=capDrafts.get(scope);
      try {
        await rpc({type:'budget',files:targets.get(scope),amount:value,expected});
        if(capDrafts.get(scope)===revision)capDrafts.delete(scope);
        await load();
        toast(value===null?'Бюджет снят':'Бюджет сохранён');
      } finally {
        pending=false;
        amount.disabled=false;
      }
    };
    const save=btn('Сохранить бюджет',()=>{
      const n=readAmount(amount.value);
      if(n===null){
        amount.setAttribute('aria-invalid','true');
        toast('Введите сумму от нуля. Для снятия лимита нажмите «Убрать бюджет».','error');
        return;
      }
      return commit(n);
    },'primary');
    amount.addEventListener('keydown',e=>{
      if(plainKey(e) && ['Enter','NumpadEnter'].includes(e.code)){e.preventDefault();save.click();}
    });
    const children=[field('Бюджет, кредиты',amount)];
    if(expected!==saved)children.push(el('p',{class:'small',role:'status'},
      'Лимит изменён в другом окне. Сейчас '+(saved===null?'не задан':fmt(saved)+' кр.')+'. Черновик сохранён.'));
    children.push(actions(save,saved!==null?btn('Убрать бюджет',()=>commit(null)):null,
      btn('Сбросить ввод',()=>{capDrafts.delete(scope);paint();form.querySelector('input').focus();})));
    form.replaceChildren(...children);
  }
  paint();
  return editor;
}

function sortControl(value, change, options = [['unresolved', 'Сначала без тарифа'], ['name', 'Название · А–Я'], ['name-desc', 'Название · Я–А'], ['amount', 'Сначала дороже'], ['date', 'Сначала новые']]) {
  const s = el('select', { 'aria-label': 'Сортировка' }, ...options.map(([v, t]) => el('option', { value: v }, t)));
  s.value = value;
  s.onchange = () => change(s.value);
  return s;
}

function compareRows(a, b) {
  if (rowsSort === 'unresolved') return Number(needsModel(b) || recentlyAssigned.has(fixKey(b))) - Number(needsModel(a) || recentlyAssigned.has(fixKey(a))) || Number(needsPrecision(b.cost)) - Number(needsPrecision(a.cost));
  if (rowsSort === 'amount') return (centralCredits(b.cost) ?? -1) - (centralCredits(a.cost) ?? -1);
  if (rowsSort === 'date') return (b.createdAt || '').localeCompare(a.createdAt || '');
  return (rowsSort === 'name-desc' ? -1 : 1) * modelOf(a).localeCompare(modelOf(b), 'ru', { numeric: true, sensitivity: 'base' });
}

function estimatorSection(allModels, ms) {
  // Re-evaluate the session draft with the active tariffs, mappings and currency.
  planItems = planItems.map(item=>({...item,estimate:estimateBatch({
    model:item.model, count:item.count, parameters:item.parameters, rates:state.rates,
    mappings:state.mappings, moneySettings:ms
  })}));
  const pricedModels = allModels.filter(e => e.kind !== 'unknown' || state.rates.some(t => canonicalModelName(t.model) === modelValue(e)));
  if (!estimatorModel && pricedModels.length) estimatorModel = modelValue(pricedModels[0]);

  const badgeCount = el('span', { class: 'file-selection-count' }, planItems.length ? `${planItems.length} поз.` : 'план');
  const card = el('details', { class: 'card estimator-card', ...(estimatorOpen ? { open: '' } : {}) },
    el('summary', {}, 'Калькулятор сметы до запуска', badgeCount)
  );
  card.addEventListener('toggle', () => estimatorOpen = card.open);

  const modelSearch = input('estimatorSearch', estimatorSearch, 'search', {
    placeholder: 'Быстрый фильтр модели для сметы…',
    'aria-label': 'Фильтр моделей для сметы'
  });

  const select = el('select', { name: 'estimatorModel', 'aria-label': 'Модель для сметы' });
  const fillModelOptions = () => {
    const q = estimatorSearch.trim().toLowerCase(), qId = modelIdentity(q);
    const filtered = pricedModels.filter(e => {
      if (!q) return true;
      const hay = (e.name + ' ' + modelValue(e) + ' ' + (e.aliases || []).join(' ')).toLowerCase();
      return hay.includes(q) || (qId && modelIdentity(hay).includes(qId));
    });
    const list = filtered.slice(0, 300);
    if (estimatorModel && !list.some(e => modelValue(e) === estimatorModel)) {
      const currentEntry = pricedModels.find(e => modelValue(e) === estimatorModel);
      if (currentEntry && !q) list.unshift(currentEntry);
      else if (list.length) estimatorModel = modelValue(list[0]);
    }
    if(!list.length)estimatorModel='';
    else if(!estimatorModel)estimatorModel=modelValue(list[0]);
    select.disabled=!list.length;
    select.replaceChildren(...list.map(e => el('option', { value: modelValue(e) }, e.name)));
    if (estimatorModel && list.some(e => modelValue(e) === estimatorModel)) select.value = estimatorModel;
  };
  fillModelOptions();

  // Up to 4 priced models actively used in the currently selected Weavy files.
  const pricedModelSet = new Set(pricedModels.map(modelValue));
  const projectModelNames = [];
  const seenProj = new Set();
  for (const r of selectedRuns()) {
    const m = modelOf(r);
    if (!m || m === 'Модель неизвестна' || seenProj.has(m)) continue;
    if (pricedModelSet.has(m)) {
      seenProj.add(m);
      projectModelNames.push(m);
      if (projectModelNames.length >= 4) break;
    }
  }

  const projectChips = projectModelNames.length
    ? el(
        'div',
        { class: 'estimator-quick-row' },
        el('span', { class: 'small muted' }, 'Из проекта:'),
        el('div', { class: 'preset-pills' }, ...projectModelNames.map(m => {
          const chip = el('button', {
            type: 'button',
            class: 'preset-pill' + (estimatorModel === m ? ' is-active' : ''),
            title: m
          }, middleTruncate(m, 26));
          chip.onclick = () => {
            estimatorModel = m;
            estimatorSearch = '';
            modelSearch.value = '';
            fillModelOptions();
            estimatorParams = {};
            buildParams();
            paintResult();
            for (const c of chip.parentElement.children) {
              c.classList.toggle('is-active', c === chip);
            }
          };
          return chip;
        }))
      )
    : null;

  const templateRow = el('div', { class: 'estimator-templates' });
  const paintTemplates = () => {
    templateRow.replaceChildren();
    const customTpls = state.settings.estimatorTemplates || [];
    const pills = el('div', { class: 'preset-pills', role: 'group', 'aria-label': 'Шаблоны сметы' });
    for (const tpl of BUILTIN_ESTIMATOR_TEMPLATES) {
      const b = el('button', { type: 'button', class: 'preset-pill' }, tpl.name);
      b.onclick = () => {
        planItems = buildPlanFromTemplate(tpl, { rates: state.rates, mappings: state.mappings, moneySettings: ms });
        persistEstimatorPlan();
        paintPlan();
      };
      pills.append(b);
    }
    for (const tpl of customTpls) {
      const chip = el('span', { class: 'custom-preset-chip' });
      const b = el('button', { type: 'button', class: 'preset-pill' }, tpl.name);
      b.onclick = () => {
        planItems = buildPlanFromTemplate(tpl, { rates: state.rates, mappings: state.mappings, moneySettings: ms });
        persistEstimatorPlan();
        paintPlan();
      };
      const del = el('button', {
        type: 'button',
        class: 'preset-del-btn',
        title: `Удалить шаблон «${tpl.name}»`,
        'aria-label': `Удалить шаблон ${tpl.name}`
      }, '×');
      del.onclick = async () => {
        if (del.disabled) return;
        del.disabled = true;
        const next = customTpls.filter(x => x.id !== tpl.id);
        try {
          await rpc({ type: 'settings', settings: { estimatorTemplates: next }, expected: { estimatorTemplates: customTpls } });
          state.settings.estimatorTemplates = next;
          paintTemplates();
        } catch (error) {
          toast(error.message, 'error');
        } finally {
          del.disabled = false;
        }
      };
      chip.append(b, del);
      pills.append(chip);
    }
    templateRow.append(el('span', { class: 'small muted' }, 'Шаблоны сметы:'), pills);
  };
  paintTemplates();

  const paramHost = el('div', { class: 'estimator-params' });
  const resultBox = el('div', { class: 'money-result', 'aria-live': 'polite' });
  const budgetImpactBox = el('div', { class: 'estimator-budget-wrap' });
  const planList = el('div', { class: 'estimator-plan-list' });
  const copyStatus = el('span', { class: 'small muted snapshot-copy-status', role: 'status', 'aria-live': 'polite' });

  const countCtrl = sliderWithInput({
    name: 'estimatorCount',
    label: 'Количество генераций / выходов',
    value: estimatorCount,
    defaultValue: 1,
    railMin: 1,
    railMax: 50,
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
    integer: true,
    step: 1,
    unit: 'шт.',
    formatPrecision: 0,
    onPreview: v => { estimatorCount = Math.max(1, Math.round(v)); paintResult(); },
    onCommit: v => { estimatorCount = Math.max(1, Math.round(v)); paintResult(); },
    onReset: () => { estimatorCount = 1; paintResult(); }
  });

  const activeEntry = () => allModels.find(e => modelValue(e) === estimatorModel) || catalogEntry(estimatorModel);

  const buildParams = () => {
    paramHost.replaceChildren();
    const entry = activeEntry();
    const dims = extractEntryParameters(entry);
    const nextParams = {};
    for (const dim of dims) {
      const cur = estimatorParams[dim.key] !== undefined && dim.values.includes(estimatorParams[dim.key])
        ? estimatorParams[dim.key]
        : dim.values[0];
      nextParams[dim.key] = cur;
      if (dim.values.length <= 4) {
        const seg = segmentedControl({
          name: 'est_' + dim.key,
          label: dim.label,
          value: String(cur),
          options: dim.values.map(v => ({ value: String(v), label: String(v) })),
          onChange: val => {
            const orig = dim.values.find(x => String(x) === String(val));
            estimatorParams[dim.key] = orig !== undefined ? orig : val;
            paintResult();
          }
        });
        paramHost.append(seg.el);
      } else {
        const sel = el('select', { name: 'est_' + dim.key }, ...dim.values.map(v => el('option', { value: String(v) }, String(v))));
        sel.value = String(cur);
        sel.onchange = () => {
          const orig = dim.values.find(x => String(x) === sel.value);
          estimatorParams[dim.key] = orig !== undefined ? orig : sel.value;
          paintResult();
        };
        paramHost.append(field(dim.label, sel));
      }
    }
    estimatorParams = nextParams;
  };

  let latestEst = null;

  const paintBudgetImpact = () => {
    budgetImpactBox.replaceChildren();
    const budgetKey = key(...[...selected].sort()), budget = state.budgets?.[budgetKey];
    if (budget === undefined) return;
    const sum = summary();
    const planTotal = planItems.length ? summarizePlanItems(planItems, ms) : null;
    if ((planTotal ? planTotal.unknown > 0 : latestEst?.kind !== 'estimate') || sum.unknown || (sum.total && reportTotal(sum)===null)) {
      budgetImpactBox.append(note('Прогноз недоступен. Уточните стоимость всех позиций и запусков.'));
      return;
    }
    const plannedCentral = planTotal ? planTotal.central : (latestEst?.kind === 'estimate' ? latestEst.central : 0);
    const plannedMax = planTotal ? planTotal.max : (latestEst?.kind === 'estimate' ? latestEst.max : 0);
    const impact = computeBudgetImpact({
      budget,
      spentCredits: creditSum(sum.actual,sum.estimateCentral),
      spentMaxCredits: creditSum(sum.actual,sum.estimateMax),
      plannedCentral,
      plannedMax,
      alertPercent: state.settings.budgetAlertPercent ?? 80,
      moneySettings: ms
    });
    if (!impact.hasBudget) return;
    const fillPct = Math.min(100, Math.max(0, impact.projectedPct));
    const currentFill = Math.min(100, Math.max(0, impact.currentPct));
    const msg = impact.level !== 'over' && impact.projectedMax > budget
      ? 'Верхняя граница сметы превышает бюджет на '+fmt(impact.projectedMax-budget)+' кр.'
      : impact.level === 'over'
      ? `Превысит бюджет на ${fmt(Math.abs(impact.remaining))} кр.`
      : impact.level === 'warn'
        ? `Достигнет ${impact.projectedPct}% бюджета (порог ${impact.threshold}%)`
        : `✓ После сметы останется ≈ ${fmt(impact.remaining)} кр.`;
    budgetImpactBox.append(el(
      'div',
      { class: `budget small is-${impact.level}` },
      el('div', { class: 'budget-head' },
        el('strong', {}, `Прогноз бюджета: ${fmt(impact.projectedCredits)} / ${fmt(impact.budget)} кр.`),
        el('span', { class: 'budget-pct' }, `${impact.currentPct}% → ${impact.projectedPct}%`)
      ),
      el('div', { class: 'budget-bar', role: 'progressbar', 'aria-valuenow': String(fillPct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
        el('i', { style: `width:${fillPct}%`, 'data-base-pct': String(currentFill) })
      ),
      el('p', { class: 'budget-status' }, msg)
    ));
  };

  const paintResult = () => {
    const est = estimateBatch({
      model: estimatorModel,
      count: estimatorCount,
      parameters: estimatorParams,
      rates: state.rates,
      mappings: state.mappings,
      moneySettings: ms
    });
    latestEst = est;
    addBtn.disabled=!estimatorModel;
    if(!estimatorModel)est.reason='По вашему запросу моделей нет. Измените поиск.';
    resultBox.replaceChildren();
    if (est.kind === 'unknown') {
      resultBox.append(el('strong', {}, 'Тариф не определён'), el('p', { class: 'small muted' }, est.reason));
      paintBudgetImpact();
      return est;
    }
    const isRange = est.min !== est.max;
    resultBox.append(
      el('strong', {}, `${isRange ? '≈ ' : ''}${fmt(est.central)} кр.` + (isRange ? ` (диапазон ${range(est.min, est.max)})` : '')),
      el('p', { class: 'small muted' },
        `${est.count} × ${isRange ? '≈ ' : ''}${fmt(est.unitCentral)} кр.` +
        (est.money.usd != null ? ` · ${fmt(est.money.usd)} USD / ${fmt(est.money.rub)} ₽` : '') +
        ' · предварительная смета по каталогу'
      )
    );
    const budget = state.budgets?.[key(...[...selected].sort())];
    const sum=summary();
    if(Number.isFinite(budget)&&!sum.unknown&&est.unitMax>0){
      const available=creditSum(budget,-creditSum(sum.actual,sum.estimateMax));
      const units=affordableUnits(available,est.unitMax);
      if(Number.isSafeInteger(units))resultBox.append(el('p',{class:'small'},'По верхней цене в остаток бюджета помещается до '+fmt(units)+' шт. без других позиций сметы.'));
    }
    paintBudgetImpact();
    return est;
  };

  const recalcItem = (item, nextCount) => {
    const count = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.round(nextCount)));
    item.count = count;
    item.estimate = estimateBatch({
      model: item.model,
      count,
      parameters: item.parameters,
      rates: state.rates,
      mappings: state.mappings,
      moneySettings: ms
    });
    persistEstimatorPlan();
    paintPlan();
  };

  const paintPlan = () => {
    badgeCount.textContent = planItems.length ? `${planItems.length} поз.` : 'план';
    planList.replaceChildren();
    if (!planItems.length) {
      paintBudgetImpact();
      return;
    }
    const total = summarizePlanItems(planItems, ms);
    for (const item of planItems) {
      const paramStr = Object.entries(item.parameters || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      const minus = btn('−', () => recalcItem(item, item.count - 1), 'reset-icon-btn');
      minus.title = 'Уменьшить количество на 1';
      minus.setAttribute('aria-label', `Уменьшить ${item.model}`);
      minus.disabled = item.count <= 1;
      const plus = btn('+', () => recalcItem(item, item.count + 1), 'reset-icon-btn');
      plus.title = 'Увеличить количество на 1';
      plus.setAttribute('aria-label', `Увеличить ${item.model}`);
      const del = btn('×', () => {
        planItems = planItems.filter(x => x.id !== item.id);
        persistEstimatorPlan();
        paintPlan();
      }, 'reset-icon-btn');
      del.title = `Удалить ${item.model} из сметы`;
      del.setAttribute('aria-label', `Удалить ${item.model} из сметы`);

      planList.append(el(
        'div',
        { class: 'plan-item' },
        el('div', { class: 'plan-item-info' },
          el('strong', {}, `${item.count}× ${item.model}`),
          el('span', { class: 'small muted' }, (paramStr ? paramStr + ' · ' : '') + (item.estimate.kind === 'estimate' ? `${fmt(item.estimate.central)} кр.` : 'нет цены'))
        ),
        el('div', { class: 'plan-item-controls' }, minus, plus, del)
      ));
    }
    planList.append(el(
      'div',
      { class: 'money-result' },
      el('strong', {}, `Итого по смете: ${total.min !== total.max ? '≈ ' : ''}${fmt(total.central)} кр.`),
      el('p', { class: 'small muted' },
        (total.money.usd != null ? `${fmt(total.money.usd)} USD / ${fmt(total.money.rub)} ₽ · ` : '') +
        `позиций: ${total.count}` + (total.unknown ? ` · без цены: ${total.unknown}` : '')
      )
    ));
    const tplName = input('estimatorTplName', '', 'text', { placeholder: 'Название шаблона…', maxlength: 60, 'aria-label': 'Название шаблона сметы' });
    const saveTplBtn = btn('+ Шаблон', async () => {
      if (state.settings.estimatorTemplates.length >= 20) throw Error('Сохранено 20 шаблонов. Удалите один, чтобы добавить новый.');
      if (planItems.length > 25) throw Error('В шаблон помещается до 25 позиций. Сократите смету перед сохранением.');
      const name = tplName.value.trim() || ('Смета ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
      const nextTpl = {
        id: 'tpl-' + (typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : Date.now()),
        name,
        items: planItems.map(i => ({ model: i.model, count: i.count, parameters: i.parameters || {} }))
      };
      const estimatorTemplates = sanitizeEstimatorTemplates([...state.settings.estimatorTemplates, nextTpl]);
      await rpc({ type: 'settings', settings: { estimatorTemplates }, expected: { estimatorTemplates: state.settings.estimatorTemplates } });
      state.settings.estimatorTemplates = estimatorTemplates;
      tplName.value = '';
      paintTemplates();
      delete copyStatus.dataset.copyFeedback;
      copyStatus.dataset.state = 'ok';
      copyStatus.textContent = `✓ Шаблон «${name}» сохранён`;
    });
    const copyPlanBtn = el('button', { type: 'button' }, 'Копировать смету');
    copyPlanBtn.onclick = copyTextWithFallback({
      getText: async () => {
        const lines = planItems.map(i => `- ${i.count}x ${i.model}${Object.keys(i.parameters || {}).length ? ' (' + Object.entries(i.parameters).map(([k, v]) => `${k}=${v}`).join(', ') + ')' : ''}: ${i.estimate.kind === 'estimate' ? fmt(i.estimate.central) + ' кр.' : 'нет цены'}`);
        return `Смета Weavy Credits (план до запуска)\n${lines.join('\n')}\nИтого: ${fmt(total.central)} кр.${total.money.usd != null ? ` (${fmt(total.money.usd)} USD / ${fmt(total.money.rub)} ₽)` : ''}`;
      },
      filename: 'weavy-credits-plan.txt',
      download,
      triggerBtn: copyPlanBtn,
      statusEl: copyStatus,
      dialogTitle: 'Смета расхода',
      okMessage: '✓ Смета скопирована'
    });
    planList.append(
      pitchBar(format=>{
        try {
          downloadPitch(buildPlanPitch(planItems,ms,state.mappings),format);
          delete copyStatus.dataset.copyFeedback;
          copyStatus.textContent='Предварительная смета · '+(format==='md'?'Markdown':format.toUpperCase());
        } catch(e) { toast(e.message,'error'); }
      }),
      el('div', { class: 'preset-save-row' }, tplName, saveTplBtn),
      actions(copyPlanBtn, btn('Очистить смету', () => { planItems = []; persistEstimatorPlan(); paintPlan(); })),
      copyStatus
    );
    paintBudgetImpact();
  };

  modelSearch.oninput = () => {
    const prev = estimatorModel;
    estimatorSearch = modelSearch.value;
    fillModelOptions();
    if (estimatorModel !== prev) {
      estimatorParams = {};
      buildParams();
      paintResult();
    }
  };
  select.onchange = () => { estimatorModel = select.value; estimatorParams = {}; buildParams(); paintResult(); };

  const addBtn = btn('+ В смету', () => {
    const est = paintResult();
    if(!estimatorModel)return;
    planItems.push({
      id: typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : 'plan-' + Date.now() + '-' + planItems.length,
      model: estimatorModel,
      count: estimatorCount,
      parameters: { ...estimatorParams },
      estimate: est
    });
    persistEstimatorPlan();
    paintPlan();
  }, 'primary');

  buildParams();
  paintResult();
  paintPlan();

  card.append(
    el('p', { class: 'small muted' }, 'Предварительный расчёт стоимости планируемой серии до запуска. Не смешивается с историей списаний.'),
    templateRow,
    ...(projectChips ? [projectChips] : []),
    field('Поиск модели для сметы', modelSearch),
    field('Модель', select),
    paramHost,
    countCtrl.el,
    resultBox,
    actions(addBtn),
    planList,
    budgetImpactBox
  );
  return card;
}

function renderCatalog() {
  const allModels = availableModels(state), ms = moneySettings();
  main.append(
    el('h2', {}, 'Тарифы моделей'),
    el('p', { class: 'small muted catalog-help' }, 'Цены генераций в кредитах. Уточнить модель неподсчитанной ноды можно прямо в отчёте.'),
    actions(btn('Добавить тариф', () => openCustom(''), 'primary'), btn('Импорт каталога', importCatalog)),
    estimatorSection(allModels, ms)
  );
  const search = input('catalogBrowse', catalogSearch, 'search', { placeholder: 'Название модели или алиас: GPT, Nano Banana, Kling… (/)', 'aria-label': 'Поиск тарифов' });
  const filters = el('select', { 'aria-label': 'Источник тарифа' }, ...[
    ['all', 'Все источники'], ['official-help', 'Справка Weavy'], ['reference-only', 'Предоставленный каталог'],
    ['llm', 'Текстовые модели (LLM)'], ['weavy-observed', 'Из Weavy'], ['custom', 'Мои тарифы']
  ].map(([v, t]) => el('option', { value: v }, t)));
  filters.value = catalogFilter;
  const sorting = sortControl(catalogSort, v => { catalogSort = v; draw(); }, [
    ['name', 'Название · А–Я'], ['name-desc', 'Название · Я–А'], ['price', 'Цена · дешевле'], ['price-desc', 'Цена · дороже']
  ]);
  const count = el('p', { class: 'catalog-count' }), list = el('div', { class: 'catalog-list' });
  const catalogItems = [
    ...allModels.map(e => ({ ...e, custom: false })),
    ...state.rates.map(r => ({ name: r.label || r.model, model: r.model, min: r.rate, max: r.rate, priceText: fmt(r.rate) + ' / ' + unitLabel(r.unit), custom: true, rate: r, provenance: 'custom', aliases: [r.model] }))
  ].map(e => {
    const raw = e.name + ' ' + (e.aliases || []).join(' ') + (e.category === 'llm' ? ' Any LLM AnyLLM Large Language Model Текстовая модель' : '');
    return { ...e, _hay: raw.toLowerCase(), _hayId: modelIdentity(raw) };
  });

  const draw = (keepScroll = false) => {
    catalogSearch = search.value;
    catalogFilter = filters.value;
    const q = catalogSearch.trim().toLowerCase(), qId = modelIdentity(q);
    const pageKey = JSON.stringify([q, catalogFilter, catalogSort]), top = keepScroll === true ? list.scrollTop : 0;
    if (pageKey !== catalogPageKey) { catalogPageKey = pageKey; catalogPageLimit = 150; }
    const entries = catalogItems
      .filter(e => (catalogFilter === 'all' || catalogFilter === 'llm' && e.category === 'llm' || e.provenance === catalogFilter || catalogFilter === 'official-help' && e.provenance?.startsWith('official-help')) && (!q || e._hay.includes(q) || qId && e._hayId.includes(qId)))
      .sort((a, b) => {
        if (catalogSort === 'price' || catalogSort === 'price-desc') {
          const ap = a.min != null && Number.isFinite(a.min), bp = b.min != null && Number.isFinite(b.min);
          if (ap !== bp) return ap ? -1 : 1;
          if (ap && a.min !== b.min) return (catalogSort === 'price-desc' ? -1 : 1) * (a.min - b.min);
          return compareModelNames(a.name, b.name);
        }
        return (catalogSort === 'name-desc' ? -1 : 1) * compareModelNames(a.name, b.name);
      });
    count.textContent = 'Найдено ' + entries.length + ' · доступно ' + allModels.length + ' моделей и вариантов';
    const frag = document.createDocumentFragment();
    for (const e of entries.slice(0, catalogPageLimit)) {
      const mVal = modelValue(e);
      frag.append(el(
        'article',
        { class: 'row catalog-item' },
        el('div', {}, el('h3', {}, e.name), el('div', { class: 'catalog-meta' }, el('span', { class: 'badge' }, e.custom ? 'Мой тариф' : e.provenance?.startsWith('official-help') ? 'Справка Weavy' : e.category === 'llm' ? 'LLM' : e.provenance === 'weavy-observed' ? 'Из Weavy' : 'Каталог'), e.custom ? unitLabel(e.rate.unit) : e.kind === 'unknown' ? 'Нужен тариф Weavy' : e.kind === 'formula' ? 'Формула по параметрам' : e.min !== e.max ? 'Зависит от параметров' : 'За результат')),
        el('div', {},
          el('div', { class: 'catalog-price' }, e.custom ? e.priceText + ' кр.' : e.kind === 'unknown' ? 'Цена не получена' : e.min == null ? 'По формуле' : range(e.min, e.max) + ' кр.'),
          actions(
            btn('Изменить', () => openCustom(e.model || e.name, e.custom ? e.rate : null)),
            ...(!e.custom ? [btn('Правила', () => openRate(mVal))] : []),
            ...(e.custom || e.min != null ? [btn('В смету', () => { estimatorModel = mVal; estimatorSearch = ''; estimatorOpen = true; estimatorParams = {}; renderCatalogFromItem(); })] : [])
          )
        )
      ));
    }
    if (entries.length > catalogPageLimit) frag.append(btn('Показать ещё ' + Math.min(150, entries.length - catalogPageLimit), () => { catalogPageLimit += 150; draw(true); }, 'load-more'));
    if (!entries.length) frag.append(note('Ничего не найдено. Измените запрос или источник.'));
    list.replaceChildren(frag);
    list.scrollTop = top;
  };
  const renderCatalogFromItem = () => { main.replaceChildren(); renderCatalog(); };
  search.oninput = draw;
  filters.onchange = draw;
  main.append(
    el('div', { class: 'toolbar' }, search, sorting),
    filters,
    count,
    list,
    el('details', {}, el('summary', {}, 'Импорт и экспорт'), actions(btn('Экспорт своих тарифов', () => download('weavy-credits-rates.json', { schema: 1, rates: state.rates })), btn('Скачать встроенный каталог', () => download('weavy-credits-catalog.json', { version: CATALOG_VERSION, entries: catalogEntries() })))),
    el('p', { class: 'small muted' }, 'Цена в Weavy может зависеть от разрешения, длительности и других параметров. Каталог — источник расчёта, не подтверждение списания.')
  );
  draw();
}

function costLabel(c) { return c.kind === 'actual' ? fmt(c.credits) + ' кр.' : c.kind === 'estimate' ? '≈ ' + fmt(centralCredits(c)) + ' кр.' : 'Без оценки'; }
const recordForms = new Intl.PluralRules('ru');
const recordCount = n => n + ' ' + ({one:'запись',few:'записи'}[recordForms.select(n)] || 'записей');

function drawRows(sum) {
  const out = $('#rows');
  if (!out) return;
  out.replaceChildren();
  const activeStatus = onlyUnknown && statusFilter === 'all' ? 'unresolved' : statusFilter;
  const pageKey = JSON.stringify([group, filter, activeStatus, periodFilter, nodeModel, rowsSort, [...selected].sort()]), pageSize = group === 'runs' ? 250 : 150;
  if (pageKey !== rowPageKey) { rowPageKey = pageKey; rowPageLimit = pageSize; }
  const more = count => btn('Показать ещё ' + Math.min(pageSize, count - rowPageLimit), () => { const top = window.scrollY; rowPageLimit += pageSize; drawRows(sum); if (Number.isFinite(top)) window.scrollTo?.({ top, behavior: 'instant' }); }, 'load-more');
  const q = filter.trim().toLowerCase();
  const rows = filterRowsByStatus(sum.rows, activeStatus).filter(r => (!nodeModel || modelOf(r) === nodeModel) && (!q || [modelOf(r), r.model, r.nodeName, r.nodeId, r.runId].join(' ').toLowerCase().includes(q))).sort(compareRows);
  if (!rows.length) {
    out.append(el('div', { class: 'empty' }, el('strong', {}, 'Запусков пока нет'), selected.size ? 'Измените фильтр или загрузите историю.' : 'Выберите файлы для отчёта.'));
    return;
  }
  if (group === 'runs') {
    const frag = document.createDocumentFragment();
    for (const r of rows.slice(0, rowPageLimit)) {
      const box = el('article', { class: 'row' + (needsModel(r) ? ' needs-model' : '') }, el('div', { class: 'rowtop' }, el('span', { class: 'rowtitle' }, r.nodeName || r.nodeId || 'Нода неизвестна'), el('span', { class: 'amount' }, costLabel(r.cost))),
        el('p', { class: 'small muted' }, modelOf(r) + ' · ' + date(r.createdAt)), el('span', { class: 'badge' }, r.native?.savedHistory ? 'Сохранённый результат · ' + r.status : r.status),
        el('p', { class: 'small ' + (r.cost.kind === 'unknown' ? 'warn' : 'muted') }, r.cost.gap || r.cost.reason || ((r.cost.kind === 'actual' ? 'Источник списания: ' : 'Источник тарифа: ') + r.cost.source)));
      if (r.cost.kind !== 'actual') box.append(inlineModel(r, 'run'));
      const rawDetails = el('details', {}, el('summary', {}, 'Параметры запуска'));
      rawDetails.addEventListener('toggle', () => {
        if (!rawDetails.open || rawDetails.dataset.loaded) return;
        rawDetails.dataset.loaded = '1';
        rawDetails.append(el('pre', {}, JSON.stringify({ runId: r.runId, nodeId: r.nodeId, model: r.model, modelAssignment: r.modelAssignment, provider: r.provider, version: r.version, parameters: r.parameters, results: r.resultCount, previewCredits: r.previewCredits, events: r.events, native: r.native }, null, 2)));
      });
      box.append(actions(btn('Показать в Weavy', () => showRun(r))), rawDetails, executionDetails(r));
      frag.append(box);
    }
    if (rows.length > rowPageLimit) frag.append(more(rows.length));
    out.append(frag);
    return;
  }
  const groups = new Map();
  for (const r of rows) {
    const k = group === 'models' ? modelOf(r) : key(r.workspaceId, r.fileId, r.nodeId || r.runId);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const title = ([, rr]) => group === 'models' ? modelOf(rr[0]) : rr[0].nodeName || rr[0].nodeId || 'Нода неизвестна';
  const stats = new Map();
  for (const [k, rr] of groups) {
    const a = [], e = [], u = [];
    let amount = 0, latest = '', priority = 0, estimateMax = 0, estimateCentral = 0;
    for (const r of rr) {
      amount += centralCredits(r.cost) ?? 0;
      if (r.createdAt > latest) latest = r.createdAt;
      if (needsModel(r) || recentlyAssigned.has(fixKey(r))) priority = 2;
      else if (needsPrecision(r.cost)) priority = Math.max(priority, 1);
      if (r.cost.kind === 'actual') a.push(r);
      else if (r.cost.kind === 'estimate') { e.push(r); estimateMax += r.cost.maxCredits ?? r.cost.credits; estimateCentral += centralCredits(r.cost); }
      else u.push(r);
    }
    stats.set(k, { a, e, u, amount, latest, priority, estimateMax, estimateCentral });
  }
  const sorted = [...groups].sort((a, b) => {
    const aa = stats.get(a[0]), bb = stats.get(b[0]);
    return rowsSort === 'unresolved' ? bb.priority - aa.priority || compareModelNames(title(a), title(b))
      : rowsSort === 'amount' ? bb.amount - aa.amount
        : rowsSort === 'date' ? bb.latest.localeCompare(aa.latest)
          : (rowsSort === 'name-desc' ? -1 : 1) * compareModelNames(title(a), title(b));
  });
  const frag = document.createDocumentFragment();
  for (const item of sorted.slice(0, rowPageLimit)) {
    const [k, rr] = item, { a, e, u, estimateCentral } = stats.get(k);
    const meta = el('div', { class: 'row-meta small muted' },
      el('div', {}, recordCount(rr.length) + (u.length ? ' · ' + u.length + ' без оценки' : '') + (a.length && e.length ? ' · включает факт и оценку' : '')));
    if (group === 'nodes') meta.append(el('div', {}, [...new Set(rr.map(modelOf))].join(' · ')));
    const box = el('article', { class: 'row' + (rr.some(needsModel) ? ' needs-model' : '') },
      el('div', { class: 'rowtop' }, el('span', { class: 'rowtitle' }, title(item)), el('span', { class: 'amount' }, a.length || e.length ? (e.length ? '≈ ' : '') + fmt(a.reduce((n, r) => n + r.cost.credits, 0) + estimateCentral) + ' кр.' : 'Без оценки')),
      el('div', { class: 'row-overview' }, meta, group === 'models'
        ? btn('Показать ноды', () => { nodeModel = modelOf(rr[0]); group = 'nodes'; render(); })
        : btn('Показать в Weavy', () => showRun(u[0] || rr[0]))));
    const edits = new Map();
    for (const r of rr) if (r.cost.kind !== 'actual' && (needsModel(r) || modelAssignment(r, state.modelAssignments))) edits.set(fixKey(r), r);
    for (const r of edits.values()) { if (group === 'models') box.append(el('p', { class: 'small' }, sourceModelName(r))); box.append(inlineModel(r, groupScope(r))); }
    for (const why of [...new Set(u.map(r => r.cost.reason))].filter(Boolean).slice(0, 3)) box.append(el('p', { class: 'small warn' }, why));
    frag.append(box);
  }
  if (sorted.length > rowPageLimit) frag.append(more(sorted.length));
  out.append(frag);
}

async function showRun(r) { const result = await rpc({ type: 'find', key: runKey(r) }); toast(result.message); }
async function nextUnknown(delta) {
  const rows = periodSummary().sum.rows.filter(r => r.cost.kind === 'unknown');
  if (!rows.length) return;
  unknownIndex = (unknownIndex + delta + rows.length) % rows.length;
  await showRun(rows[unknownIndex]);
}

async function copySummary(e) {
  const { sum: s } = periodSummary(), total = reportTotal(s), names = [...selected].map(k => state.files[k]?.name || k).join(', ');
  const periodLabel = PERIOD_FILTERS.find(p => p.id === periodFilter)?.label || 'Всё время';
  const m = total === null ? { usd: null, rub: null } : money(total, moneySettings());
  const text = `${state.settings.title} · ${SCOPES[reportScope]}\nФайлы: ${names || 'не выбраны'}${periodFilter !== 'all' ? `\nПериод: ${periodLabel}` : ''}\n${s.estimateCount ? 'Средняя оценка' : 'Подтверждённый расход'}: ${total === null ? 'нет данных' : fmt(total)} кр. (${fmt(m.usd)} USD / ${fmt(m.rub)} ₽)\nПодтверждено списанием: ${s.actualCount}; по тарифам: ${s.estimateCount}; из них с диапазоном: ${s.rangeCount}.\nПокрытие: ${s.actualCount + s.estimateCount}/${s.total}, без оценки: ${s.unknown}. История частичная.\nДля диапазонов взята середина; точное списание не подтверждено.\n10 000 кр. = ${fmt(moneySettings().usdPer10k)} USD. 1 USD = ${fmt(state.settings.rubPerUsd, 4)} RUB.\nОбновлено: ${date(state.updatedAt)}`;
  const triggerBtn = e?.currentTarget;
  await copyTextWithFallback({
    getText: () => text,
    filename: 'weavy-credits-summary.txt',
    download,
    triggerBtn,
    dialogTitle: 'Сводка расхода',
    onSuccess: () => toast('Сводка скопирована.')
  })();
}

function renderSettings() {
  const s = state.settings;
  let draft = {}, appearanceDraft = s.appearance;
  let saveTimer = null;
  let saveSeq = 0;

  main.append(el(
    'nav',
    { class: 'settings-links', 'aria-label': tr('Разделы настроек', 'Settings sections') },
    ...[
      ['general-settings', tr('Основное', 'General')],
      ['settings-budget', tr('Бюджет', 'Budget')],
      ['settings-money', tr('Валюта', 'Currency')],
      ['dock-appearance', tr('Виджет', 'Widget')],
      ['page-appearance', tr('Страница', 'Page')],
      ['backup-settings', tr('Копия', 'Backup')],
      ['rates-settings', tr('Мои тарифы', 'My rates')]
    ].map(([id, label]) => el('a', { href: '#' + id }, label))
  ));

  const generalStatus = el('p', { class: 'appearance-status', role: 'status', 'aria-live': 'polite' }, tr('Изменения основных настроек сохраняются автоматически.', 'Changes save automatically.'));

  let scheduled = {};
  const commitPatch = async patch => {
    clearTimeout(saveTimer);
    saveTimer=null;
    const toSend={...scheduled,...patch};
    scheduled={};
    Object.assign(draft,toSend);
    const seq=++saveSeq;
    generalStatus.dataset.state='saving';
    generalStatus.textContent=tr('Сохранение…', 'Saving…');
    try {
      // Dispatch immediately, including pagehide. The worker serializes writes.
      await rpc({type:'settings',settings:toSend});
      const applied={};
      for(const [k,v] of Object.entries(toSend)) {
        if(draft[k]===v){applied[k]=v;delete draft[k];}
      }
      Object.assign(state.settings,cleanSettings({...state.settings,...applied}));
      if(seq===saveSeq&&!saveTimer&&!Object.keys(scheduled).length){
        generalStatus.dataset.state='ok';
        generalStatus.textContent=tr('✓ Сохранено', '✓ Saved');
      }
      return true;
    } catch(e) {
      for(const [k,v] of Object.entries(toSend))if(draft[k]===v)scheduled[k]=v;
      generalStatus.dataset.state='error';
      generalStatus.textContent=tr('Ошибка сохранения — ', 'Could not save — ')+e.message;
      return false;
    }
  };

  const schedulePatch = patch => {
    Object.assign(scheduled,patch);
    Object.assign(draft,patch);
    generalStatus.dataset.state='dirty';
    generalStatus.textContent=tr('Есть несохранённые изменения…', 'Unsaved changes…');
    clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>commitPatch({}),280);
  };
  pendingFlushes.push(() => {
    if(saveTimer!==null || Object.keys(scheduled).length) return commitPatch({});
  });

  const form = el('form', { class: 'settings-form section', id: 'general-settings' });
  const getGeneralDefault = key => s.userDefaults?.general?.[key] ?? DEFAULTS[key];

  const copyAll = copySettingsControl({
    label: tr('Копировать настройки', 'Copy settings'),
    scope: 'all',
    getSettings: () => ({ ...state.settings, ...draft, appearance: appearanceDraft }),
    getStatus: () => (Object.keys(draft).length || document.querySelector('.appearance-status:is([data-state=saving],[data-state=dirty],[data-state=error])') ? 'pending' : 'saved'),
    download
  });

  copyAll.button.dataset.snapshotAction='copy';
  copyAll.button.setAttribute('aria-keyshortcuts','P');
  copyAll.button.title=tr('Копировать снимок (P)', 'Copy snapshot (P)');
  let snapshotBaseline;
  const applySettings = async patch => {
    const expected=Object.fromEntries(Object.keys(patch).map(k=>[k,snapshotBaseline[k]]));
    await mutate({ type:'settings',settings:patch,expected });
  };
  const applyParsedSnapshot = async parsed => {
    const patch = {
      ...(parsed.general || {}),
      ...(parsed.appearance ? { appearance: parsed.appearance } : {})
    };
    await applySettings(patch);
    toast(tr('Снимок настроек применён.', 'Snapshot applied.'));
  };

  const openSnapshot = triggerBtn => {
    snapshotBaseline = {...state.settings,...draft,appearance:appearanceDraft};
    flushPendingSettings(true);
    openSettingsSnapshotDialog({
      currentSettings: snapshotBaseline,
      getStatus: () => (Object.keys(draft).length || document.querySelector('.appearance-status:is([data-state=saving],[data-state=dirty],[data-state=error])') ? 'pending' : 'saved'),
      download,
      triggerBtn,
      onApply: applyParsedSnapshot,
      onPromoteDefaults: async parsed => {
        const userDefaults = promoteToUserDefaults(snapshotBaseline, parsed);
        await applySettings({...(parsed.general||{}),...(parsed.appearance?{appearance:parsed.appearance}:{}),userDefaults});
        toast(tr('Снимок применён и сохранён как ваши настройки по умолчанию.', 'Applied and saved as your defaults.'));
      },
      onSavePreset: async (name, app) => {
        const customPresets = appendAppearancePreset(snapshotBaseline.customPresets, name, app);
        await applySettings({customPresets,appearance:app});
        toast(tr(`Пресет «${name}» сохранён.`, `Saved preset “${name}”.`));
      }
    });
  };
  const pasteBtn = btn(tr('Вставить / импорт', 'Paste / import'), () => openSnapshot(pasteBtn));
  pasteBtn.dataset.snapshotAction='import';
  pasteBtn.setAttribute('aria-keyshortcuts','I');
  pasteBtn.title=tr('Импорт снимка с просмотром изменений (I)', 'Review and import a snapshot (I)');
  const promoteCurrentBtn = btn(tr('Сделать моими по умолчанию', 'Save as defaults'), async () => {
    const snapshotSource = { ...state.settings, ...draft, appearance: appearanceDraft };
    await saveBeforeChange();
    const userDefaults = promoteToUserDefaults(snapshotSource);
    await mutate({ type: 'settings', settings: { userDefaults } });
    toast(tr('Текущие настройки и оформление сохранены как «Мои по умолчанию».', 'Current settings and appearance saved as your defaults.'));
  });

  const resetGeneralBtn = btn(tr('Сбросить основные', 'Reset general'), async () => {
    await saveBeforeChange();
    const base = s.userDefaults?.general || {};
    const patch = {
      title: base.title ?? DEFAULTS.title,
      theme:base.theme ?? DEFAULTS.theme,
      appearance:{...appearanceDraft,...APPEARANCE.themeDefaults(base.theme ?? DEFAULTS.theme)},
      fontSize: base.fontSize ?? DEFAULTS.fontSize,
      panelScale: base.panelScale ?? DEFAULTS.panelScale,
      budgetAlertPercent: base.budgetAlertPercent ?? DEFAULTS.budgetAlertPercent,
      dock: base.dock ?? DEFAULTS.dock,
      showCredits: base.showCredits ?? DEFAULTS.showCredits,
      showUsd: base.showUsd ?? DEFAULTS.showUsd,
      showRub: base.showRub ?? DEFAULTS.showRub,
      autoFollow: base.autoFollow ?? DEFAULTS.autoFollow,
      showPreview: base.showPreview ?? DEFAULTS.showPreview
    };
    await mutate({ type: 'settings', settings: patch });
    toast(s.userDefaults?.general ? tr('Восстановлены ваши настройки по умолчанию.', 'Your defaults restored.') : tr('Восстановлены заводские настройки.', 'Factory settings restored.'));
  });

  const titleInput = input('title', s.title, 'text', { maxlength: 48 });
  titleInput.addEventListener('input', () => {
    const val = titleInput.value.trim() || DEFAULTS.title;
    $('#brand').textContent = val;
    document.title = val;
    schedulePatch({ title: val });
  });
  titleInput.addEventListener('change', () => commitPatch({ title: titleInput.value.trim() || DEFAULTS.title }));

  const fontSizeCtrl = sliderWithInput({
    name: 'fontSize',
    label: tr('Размер текста', 'Text size'),
    value: s.fontSize,
    getDefault: () => getGeneralDefault('fontSize'),
    railMin: 12,
    railMax: 22,
    min: 8,
    step: 1,
    unit: 'px',
    formatPrecision: 0,
    onPreview: v => {
      draft.fontSize = v;
      const prevTop = fontSizeCtrl.range?.getBoundingClientRect?.().top;
      document.documentElement.style.setProperty('--font', v + 'px');
      const nextTop = fontSizeCtrl.range?.getBoundingClientRect?.().top;
      if (Number.isFinite(prevTop) && Number.isFinite(nextTop) && Math.abs(nextTop - prevTop) > 0.5) {
        window.scrollBy?.({ top: nextTop - prevTop, behavior: 'instant' });
      }
    },
    onCommit: v => commitPatch({ fontSize: v }),
    onReset: def => {
      document.documentElement.style.setProperty('--font', def + 'px');
      commitPatch({ fontSize: def });
    }
  });

  const panelScaleCtrl = sliderWithInput({
    name: 'panelScale',
    label: tr('Масштаб панели', 'Widget scale'),
    value: s.panelScale,
    getDefault: () => getGeneralDefault('panelScale'),
    railMin: 0.6,
    railMax: 1.5,
    min: 0.25,
    step: 0.05,
    unit: '×',
    formatPrecision: 2,
    onPreview: v => { draft.panelScale = v; },
    onCommit: v => commitPatch({ panelScale: v }),
    onReset: def => commitPatch({ panelScale: def })
  });

  const budgetAlertCtrl = sliderWithInput({
    name: 'budgetAlertPercent',
    label: tr('Порог предупреждения бюджета', 'Budget warning threshold'),
    value: s.budgetAlertPercent ?? 80,
    getDefault: () => getGeneralDefault('budgetAlertPercent'),
    railMin: 50,
    railMax: 100,
    min: 1,
    max: 100,
    step: 1,
    unit: '%',
    formatPrecision: 0,
    onPreview: v => { draft.budgetAlertPercent = v; },
    onCommit: v => commitPatch({ budgetAlertPercent: v }),
    onReset: def => commitPatch({ budgetAlertPercent: def })
  });

  const moneyUi = moneyControls(s, {
    onChange: patch => commitPatch(patch)
  });

  const switchControls = [
    ['dock', tr('Показывать панель в Weavy', 'Show widget in Weavy'), tr('Плавающий виджет поверх app.weavy.ai', 'Floating widget on app.weavy.ai')],
    ['showCredits', tr('Показывать кредиты на панели', 'Show credits in widget'), ''],
    ['showUsd', tr('Показывать сумму в USD', 'Show USD'), ''],
    ['showRub', tr('Показывать сумму в RUB', 'Show RUB'), ''],
    ['autoFollow', tr('Следовать за открытым файлом', 'Follow active file'), tr('Автоматически переключать отчёт на активный проект', 'Switch the report to the active project')],
    ['showPreview', tr('Показывать предварительную цену на кнопке', 'Show a price preview on the button'), tr('Только если Weavy явно выводит её в подписи кнопки', 'Only when Weavy includes a price in the button label')]
  ].map(([k, label, hint]) => switchControl({
    name: k,
    label,
    checked: s[k],
    hint,
    onChange: checked => commitPatch({ [k]: checked })
  }));

  const language = languagePicker(next => {
    // Changing the labels must never discard an invalid or unacknowledged edit.
    if (main.querySelector('[aria-invalid=true]') || copyAll.button.disabled ||
        Object.keys(draft).length || main.querySelector('.appearance-status:is([data-state=saving],[data-state=dirty],[data-state=error])')) {
      toast(tr('Сначала завершите изменения и дождитесь сохранения.', 'Finish your edits and wait for them to save.'));
      return false;
    }
    const pack = [...form.querySelectorAll('[name=packagePrice],[name=packageCredits]')].map(n => [n.name, n.value]);
    const opened = [...main.querySelectorAll('details')].map(d => d.open);
    setSettingsLanguage(next);
    render();
    for (const [name, value] of pack) main.querySelector('[name=' + name + ']').value = value;
    main.querySelectorAll('details').forEach((d,i) => { d.open = opened[i] || false; });
    main.querySelector('.settings-language')?.focus?.({preventScroll:true});
    return true;
  });
  form.append(
    el('div', { class:'settings-heading' }, el('h2', {}, tr('Основные настройки', 'Settings')), language),
    el('div', { class: 'snapshot-bar' },
      actions(copyAll.button, pasteBtn),
      copyAll.status,
      el('p', {class:'small muted'}, tr('В снимке только настройки и оформление. Проекты, лимиты и названия остаются здесь.',
        'Snapshots include settings and appearance only. Projects, caps and names stay local.'))
    ),
    el('details', {class:'settings-defaults'},
      el('summary', {}, tr('Значения по умолчанию и сброс', 'Defaults and reset')),
      actions(
        promoteCurrentBtn,
        resetGeneralBtn,
        ...(s.userDefaults ? [btn(tr('Сбросить в заводские', 'Factory reset'), async () => {
          await saveBeforeChange();
          await mutate({ type: 'settings', settings: { ...DEFAULTS, customPresets: state.settings.customPresets } });
          toast(tr('Восстановлены заводские настройки.', 'Factory settings restored.'));
        })] : [])
      )
    ),
    segmentedControl({
      name:'theme',label:tr('Тема', 'Theme'),value:s.theme,
      options:[{value:'light',label:tr('Светлая', 'Light')},{value:'dark',label:tr('Тёмная', 'Dark')},{value:'system',label:tr('Системная', 'System')}],
      onChange:theme=>changeTheme(theme)
    }).el,
    field(tr('Название расширения', 'Extension title'), titleInput),
    el('div', { class: 'appearance-grid' }, fontSizeCtrl.el, panelScaleCtrl.el),
    el('section', {id:'settings-budget'},
      el('h3', {}, tr('Бюджет проекта', 'Project budget')),
      budgetAlertCtrl.el,
      el('p', {class:'small muted'}, tr('Лимит в кредитах задаётся в отчёте каждого проекта. Жёлтый сигнал появляется при достижении порога, красный — при достижении лимита.',
        'Set a credit cap in each project report. Amber marks the warning threshold, red marks the cap.'))),
    moneyUi.el,
    el('h3', { class: 'section' }, tr('Переключатели интерфейса', 'Widget and report')),
    el('div', { class: 'switches-list' }, ...switchControls.map(sw => sw.el)),
    generalStatus,
    actions(el('button', { type: 'submit', class: 'primary' }, tr('Сохранить настройки', 'Save settings')))
  );

  form.onsubmit = async e => {
    e.preventDefault();
    const checkedPlan = form.querySelector('[name=creditPlan]:checked')?.value || s.creditPlan;
    const checkedFx = form.querySelector('[name=fxMode]:checked')?.value || s.fxMode;
    const rawUsd = moneyUi.usdInput.value.trim(), rawRub = moneyUi.rubInput.value.trim();
    const usdVal = rawUsd === '' ? null : Number(rawUsd.replace(',', '.'));
    const rubVal = rawRub === '' ? null : Number(rawRub.replace(',', '.'));
    if (usdVal !== null && (!Number.isFinite(usdVal) || usdVal < 0)) {
      moneyUi.usdInput.setAttribute('aria-invalid', 'true');
      toast(tr('Цена 10 000 кредитов должна быть неотрицательным числом.', 'The price of 10,000 credits must be zero or more.'), 'error');
      return;
    }
    if (rubVal !== null && (!Number.isFinite(rubVal) || rubVal < 0)) {
      moneyUi.rubInput.setAttribute('aria-invalid', 'true');
      toast(tr('Курс RUB/USD должен быть неотрицательным числом.', 'The RUB/USD exchange rate must be zero or more.'), 'error');
      return;
    }
    moneyUi.usdInput.removeAttribute('aria-invalid');
    moneyUi.rubInput.removeAttribute('aria-invalid');
    const settings = {
      title: titleInput.value.trim() || DEFAULTS.title,
      fontSize: fontSizeCtrl.getValue(),
      panelScale: panelScaleCtrl.getValue(),
      budgetAlertPercent: budgetAlertCtrl.getValue(),
      creditPlan: checkedPlan,
      fxMode: checkedFx,
      usdPer10k: usdVal,
      rubPerUsd: rubVal
    };
    for (const sw of switchControls) settings[sw.input.name] = sw.input.checked;
    try {
      if(await commitPatch(settings))toast(tr('Настройки сохранены.', 'Settings saved.'));
    } catch (err) {
      toast(err.message);
    }
  };

  main.append(
    form,
    ...appearanceSections(s, {
      el, btn, field, input, actions, download,
      openSnapshot,
      registerFlush: fn => pendingFlushes.push(fn),
      onPickerClose: resumeRefresh,
      onDraft: value => { appearanceDraft = value; },
      save: async value => {
        await rpc({ type: 'settings', settings: { appearance: value } });
        state.settings.appearance = value;
      },
      saveSettings: async (patch, expected) => {
        await rpc({ type: 'settings', settings: patch, expected });
        Object.assign(state.settings, cleanSettings({ ...state.settings, ...patch }));
      }
    }),
    actions(btn(tr('Отменить изменение', 'Undo'), () => mutate({ type: 'undo' })), btn(tr('Повторить', 'Redo'), () => mutate({ type: 'redo' }))),
    el('h3', { class: 'section', id: 'backup-settings' }, tr('Резервная копия', 'Backup')),
    el('p',{class:'small muted'},tr('Полная копия включает данные проектов. Для переноса только настроек используйте снимок.',
      'The full backup includes project data. Use a snapshot to transfer settings only.')),
    actions(
      btn(tr('Сохранить резервную копию', 'Save backup'), () => download('weavy-credits-backup.json', state)),
      btn(tr('Восстановить из JSON', 'Restore from JSON'), restore),
      btn(tr('Сбросить положение панели', 'Reset widget position'), () => mutate({ type: 'settings', settings: { position: null, dock: true } }))
    ),
    el('h3', { class: 'section', id: 'rates-settings' }, tr('Каталог тарифов', 'Rate catalog')),
    actions(
      btn(tr('Добавить тариф', 'Add a rate'), () => openRate('')),
      btn(tr('Импорт каталога', 'Import catalog'), importCatalog),
      btn(tr('Экспорт своих тарифов', 'Export my rates'), () => download('weavy-credits-rates.json', { schema: 1, rates: state.rates })),
      btn(tr('Скачать встроенный каталог', 'Download built-in catalog'), () => download('weavy-credits-catalog.json', { version: CATALOG_VERSION, entries: catalogEntries() }))
    )
  );
  for (const r of [...state.rates].sort((a, b) => a.label.localeCompare(b.label, 'ru', { numeric: true }))) {
    main.append(el('div', { class: 'row' }, el('div', { class: 'rowtitle' }, r.label), el('p', { class: 'small muted' }, r.model + ' · ' + fmt(r.rate) + ' кр. / ' + unitLabel(r.unit) + ' · с ' + date(r.validFrom)), actions(btn(tr('Изменить', 'Edit'), () => openCustom(r.model, r)), btn(tr('Удалить', 'Delete'), async () => { await mutate({ type: 'deleteRate', id: r.id }); toast(tr('Тариф удалён. Можно отменить изменение.', 'Rate removed. You can undo this change.')); }))));
  }
  if (!state.rates.length) main.append(note(tr('Встроенный каталог: ', 'Built-in catalog · ') + catalogEntries().length + tr(' моделей. Своих тарифов пока нет.', ' models. No custom rates yet.')));
}

async function restore() {
  const backup = await chooseJSON();
  if (!backup) return;
  if (await ask('Восстановить резервную копию?', 'Запуски будут объединены по ID без дублей. Настройки, каталог тарифов и адаптеры заменятся данными из копии; изменения настроек можно отменить.')) {
    await mutate({ type: 'restore', backup, replaceSettings: true });
    toast('Копия восстановлена. Запуски объединены.');
  }
}
async function importCatalog() {
  const v = await chooseJSON();
  if (v) {
    if (v.entries && !v.rates) throw Error('Встроенный каталог уже установлен. Для импорта своих тарифов нужен экспорт с полем rates.');
    await mutate({ type: 'catalog', rates: Array.isArray(v) ? v : v.rates });
    toast('Каталог добавлен. Существующие тарифы сохранены.');
  }
}
const unitLabel = u => ({ run: 'запуск', result: 'результат', second: 'секунда', inputTokens: 'входные токены', outputTokens: 'выходные токены', inputCount: 'входные материалы' }[u] || u);

function openRate(model) {
  const d = $('#rateDialog'), body = $('#rateBody'), opener = document.activeElement;
  body.replaceChildren(el('h3', {}, 'Взять тариф из каталога'));
  const modelInput = input('model', model || '', 'text', { placeholder: 'Точное название модели' });
  const search = input('catalogSearch', '', 'search', { placeholder: 'Поиск: Seedream, Nano Banana, Kling…' });
  $('#dialog-title').textContent = 'Тариф модели';
  const entries = [...availableModels(state)].sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  const entryByValue = new Map(entries.map(e => [modelValue(e), e]));
  const custom = [...new Set(state.rates.map(r => r.model))].filter(n => !entries.some(e => e.name === n));
  const select = el('select', { name: 'catalogModel', 'aria-label': 'Модель в каталоге' }), info = el('div', { class: 'card small' });
  const label = e => e.kind === 'formula' ? e.name + ' · формула' : e.name + (e.provenance === 'reference-only' ? ' · не перепроверено' : '') + ' · ' + (e.min == null ? 'цена не подтверждена' : range(e.min, e.max) + ' кр.');
  const details = () => {
    info.replaceChildren();
    const e = entryByValue.get(select.value);
    if (!e) { info.append('Ваши ручные тарифы применяются по дате и параметрам.'); return; }
    info.append(
      el('strong', {}, e.name),
      el('p', {}, e.kind === 'unknown' ? 'Модель распознана. Введите подтверждённый тариф Weavy; цены API других сервисов здесь не применяются.' : e.priceText + ' кредитов · условия из источника'),
      el('p', { class: 'muted' }, e.provenance?.startsWith('official-help') ? 'Справка Weavy · опубликовано ' + e.publishedAt + ' · проверено ' + e.checkedAt : e.provenance === 'model-directory' ? 'Справочник названий LLM; наличие и цена в Weavy не подтверждены' : e.provenance === 'weavy-observed' ? 'Модель из наблюдаемых данных Weavy' : 'Предыдущий каталог: цена не перепроверена на Weavy')
    );
    if (e.parameterRules) info.append(el('p', { class: 'muted' }, 'Дополнительные правила по параметрам: ' + e.parameterRules.source + ' · ' + e.parameterRules.sourceDate + '. Это расчётное правило, не подтверждение списания.'), el('div', { class: 'tariff-rules' }, ...e.parameterRules.options.map(o => el('div', {}, Object.entries(o.when).map(([k, v]) => k + ': ' + v).join(' · ') + ' → ' + o.credits + ' кр.'))));
    if (e.options) info.append(el('div', { class: 'tariff-rules' }, ...e.options.map(o => el('div', {}, Object.entries(o.when || {}).map(([k, v]) => k + ': ' + v).join(' · ') + ' → ' + o.credits + ' кр.'))));
    if (e.source?.startsWith('https://')) info.append(el('a', { href: e.source, target: '_blank', rel: 'noreferrer' }, 'Открыть источник'));
    if (e.previousPrice) info.append(el('p', { class: 'warn' }, 'Справка и предоставленные подробные правила различаются. Подробное правило применяется только внутри опубликованного диапазона. Если старые цены противоречат справке, остаётся диапазон и причина расхождения.'));
  };
  const fill = () => {
    const prev = select.value || state.mappings[model] || historicalModel({ model }) || model || '';
    const q = search.value.toLowerCase();
    const filtered = entries.filter(e => (e.name + ' ' + e.aliases.join(' ')).toLowerCase().includes(q));
    select.replaceChildren(el('option', { value: '' }, 'Выберите модель каталога'), ...filtered.map(e => el('option', { value: modelValue(e) }, label(e))), ...custom.filter(n => n.toLowerCase().includes(q)).map(n => el('option', { value: n }, n + ' · свой тариф')));
    select.value = prev;
    details();
  };
  search.oninput = fill;
  select.onchange = details;
  fill();
  body.append(
    field('Модель в вашем отчёте', modelInput),
    field('Поиск в каталоге · ' + entries.length + ' моделей и вариантов', search),
    field('Модель в каталоге', select),
    info,
    el('p', { class: 'small muted' }, 'Выбранное правило используется для оценки. Сохранённые параметры определяют вариант цены; если их не хватает, будет диапазон.'),
    btn('Использовать тарифы этой модели', async () => { if (!modelInput.value || !select.value) throw Error('Выберите модель каталога'); await mutate({ type: 'mapping', model: modelInput.value, target: select.value }); d.close(); }, 'primary'),
    actions(btn('Изменить цену этой модели', () => openCustom(modelInput.value || select.value)), ...(state.mappings[model] ? [btn('Вернуть автоопределение', async () => { await mutate({ type: 'mapping', model, target: null }); d.close(); })] : [])),
    el('hr'),
    btn('Создать свой тариф', () => openCustom(modelInput.value || select.value)),
    actions(btn('Импортировать каталог JSON', async () => { await importCatalog(); openRate(modelInput.value); }))
  );
  bindDialogReturnFocus(d, opener);
  if (!d.open) d.showModal();
  search.focus?.();
}

function moneyControls(s, { onChange } = {}) {
  const box = el('section', {id:'settings-money'}, el('h3', {}, tr('Цена кредита и курс', 'Credit price and exchange rate')));
  const planCtrl = segmentedControl({
    name: 'creditPlan',
    label: tr('Тариф Weavy', 'Weavy plan'),
    value: s.creditPlan || 'custom',
    layout: 'cards',
    options: CREDIT_PLANS.map(p => ({
      value: p.id,
      label: tr(planName(p.id), ({auto:'Automatic',custom:'Custom'})[p.id] || planName(p.id)),
      hint: p.id === 'auto' ? tr('Из аккаунта Weavy', 'From Weavy')
        : p.id === 'custom' ? tr('Свой пакет', 'Custom pack')
          : p.id === 'starter' ? tr('$10 / 1 000 кр.', '$10 / 1,000 cr.')
            : tr('$10 / 1 200 кр.', '$10 / 1,200 cr.')
    })),
    onChange: val => {
      const p = CREDIT_PLANS.find(x => x.id === val);
      if (p?.usdPer10k != null) {
        usd.value = String(p.usdPer10k);
        usd.removeAttribute('aria-invalid');
      }
      packageCredits.value = val === 'starter' ? '1000' : '1200';
      packagePrice.removeAttribute('aria-invalid');
      packageCredits.removeAttribute('aria-invalid');
      info();
      onChange?.({
        creditPlan: val,
        ...(p?.usdPer10k != null ? { usdPer10k: p.usdPer10k } : {})
      });
    }
  });

  const usd = input('usdPer10k', s.usdPer10k, 'number', { min: 0, step: 'any' });
  const rub = input('rubPerUsd', s.rubPerUsd, 'number', { min: 0, step: 'any' });

  const fxCtrl = segmentedControl({
    name: 'fxMode',
    label: tr('Курс USD/RUB', 'USD/RUB rate'),
    value: s.fxMode || 'manual',
    layout: 'segmented',
    options: [
      { value: 'auto', label: tr('Курс ЦБ (авто)', 'Central bank (auto)') },
      { value: 'manual', label: tr('Мой курс', 'Manual') }
    ],
    onChange: val => {
      info();
      onChange?.({ fxMode: val });
    }
  });

  const packagePrice = input('packagePrice', 10, 'number', { min: 0, step: 'any' });
  const packageCredits = input('packageCredits', s.creditPlan === 'starter' ? 1000 : 1200, 'number', { min: 1, step: 1 });
  const noteBox = el('p', { class: 'small muted' }), preview = el('div', { class: 'money-result', 'aria-live': 'polite' });

  const parseNumField = elInput => {
    const raw = elInput.value.trim().replace(',', '.');
    return raw === '' ? null : Number(raw);
  };
  const validNonNeg = n => (n !== null && Number.isFinite(n) && n >= 0 ? n : null);

  const info = () => {
    const planVal = planCtrl.getValue(), fxVal = fxCtrl.getValue();
    const draft = { ...s, creditPlan: planVal, fxMode: fxVal, usdPer10k: validNonNeg(parseNumField(usd)), rubPerUsd: validNonNeg(parseNumField(rub)) };
    const effective = effectiveMoneySettings(draft, workspaceIds(), state.native?.accountPrices || {});
    const detected = moneyPlan(draft, workspaceIds(), state.native?.accountPrices || {});
    const price = effective.usdPer10k;
    noteBox.textContent = planVal === 'auto'
      ? tr(detected.source, detected.observedRate ? 'Weavy price' : detected.detected==='free' ? 'Top-ups unavailable' : 'Fallback Team price') + (detected.detected ? ' · ' + planName(detected.detected) : tr(' · название плана не подтверждено', ' · unconfirmed plan'))
      : planVal === 'custom'
        ? tr('Укажите цену пакета и число кредитов — пересчёт выполнится автоматически.', 'Enter the package price and its credit count for automatic conversion.')
        : tr('Цена пополнения ', 'Top-up price for ') + planName(planVal) + tr('. Кредиты подписки могут иметь другую стоимость.', '. Subscription credits may have a different price.');
    packagePrice.disabled = packageCredits.disabled = planVal !== 'custom';
    preview.replaceChildren(
      el('strong', {}, price == null ? tr('Денежная цена не определена', 'No money value available') : tr('1 000 кр. = ', '1,000 cr. = ') + fmt(price / 10) + ' USD' + (draft.rubPerUsd != null ? ' / ' + fmt(price / 10 * draft.rubPerUsd) + tr(' ₽', ' RUB') : '')),
      el('p', { class: 'small muted' }, tr('Цена кредита: ', 'Price per credit · ') + (price == null ? '—' : fmt(price / 10000, 6) + ' USD') + tr('. Изменение тарифа не меняет расход в кредитах.', '. Changing the plan keeps credit usage unchanged.'))
    );
  };

  usd.oninput = () => {
    const n = parseNumField(usd);
    if (n !== null && (!Number.isFinite(n) || n < 0)) usd.setAttribute('aria-invalid', 'true');
    else usd.removeAttribute('aria-invalid');
    planCtrl.setValue('custom');
    info();
  };
  usd.onchange = () => {
    const n = parseNumField(usd);
    if (n !== null && (!Number.isFinite(n) || n < 0)) {
      usd.setAttribute('aria-invalid', 'true');
      toast(tr('Цена 10 000 кредитов должна быть неотрицательным числом.', 'The price of 10,000 credits must be zero or more.'), 'error');
      return;
    }
    usd.removeAttribute('aria-invalid');
    onChange?.({ creditPlan: 'custom', usdPer10k: n });
  };
  rub.oninput = () => {
    const n = parseNumField(rub);
    if (n !== null && (!Number.isFinite(n) || n < 0)) rub.setAttribute('aria-invalid', 'true');
    else rub.removeAttribute('aria-invalid');
    fxCtrl.setValue('manual');
    info();
  };
  rub.onchange = () => {
    const n = parseNumField(rub);
    if (n !== null && (!Number.isFinite(n) || n < 0)) {
      rub.setAttribute('aria-invalid', 'true');
      toast(tr('Курс RUB/USD должен быть неотрицательным числом.', 'The RUB/USD exchange rate must be zero or more.'), 'error');
      return;
    }
    rub.removeAttribute('aria-invalid');
    onChange?.({ fxMode: 'manual', rubPerUsd: n });
  };

  const calculate = () => {
    const pVal = parseNumField(packagePrice), cVal = parseNumField(packageCredits);
    if (pVal !== null && (!Number.isFinite(pVal) || pVal < 0)) packagePrice.setAttribute('aria-invalid', 'true');
    else packagePrice.removeAttribute('aria-invalid');
    if (cVal !== null && (!Number.isFinite(cVal) || cVal <= 0)) packageCredits.setAttribute('aria-invalid', 'true');
    else packageCredits.removeAttribute('aria-invalid');
    if (pVal !== null && cVal !== null && Number.isFinite(pVal) && pVal >= 0 && Number.isFinite(cVal) && cVal > 0) {
      const nextUsd = pVal / cVal * 10000;
      usd.value = String(nextUsd);
      usd.removeAttribute('aria-invalid');
      planCtrl.setValue('custom');
      info();
      return true;
    }
    return false;
  };
  packagePrice.oninput = packageCredits.oninput = calculate;
  packagePrice.onchange = packageCredits.onchange = () => {
    if (!calculate()) return;
    const n = parseNumField(usd);
    if (n !== null && Number.isFinite(n) && n >= 0) onChange?.({ creditPlan: 'custom', usdPer10k: n });
  };

  info();
  box.append(
    planCtrl.el,
    noteBox,
    el('div', { class: 'grid2' }, field(tr('Цена вашего пакета, USD', 'Pack price, USD'), packagePrice), field(tr('Кредитов в пакете', 'Credits per pack'), packageCredits)),
    preview,
    el('details', {}, el('summary', {}, tr('Точная цена за 10 000 кредитов', 'Exact price per 10,000 credits')), field(tr('Цена 10 000 кредитов, USD', 'Price per 10,000 credits, USD'), usd)),
    fxCtrl.el,
    field(tr('1 USD = … ₽', '1 USD = … RUB'), rub),
    el('p', { class: 'small muted' }, tr('Курс ЦБ на ', 'Central bank rate as of ') + (s.fxDate || tr('неизвестную дату', 'unknown date')) + tr('. При ошибке обновления остаётся последний полученный курс.', '. If the update fails, the last rate stays in use.')),
    btn(tr('Обновить курс ЦБ', 'Refresh exchange rate'), async () => {
      await rpc({ type: 'refreshFx' });
      await load({renderNow:false});
      rub.value = String(state.settings.rubPerUsd);
      fxCtrl.setValue('auto');
      info();
      toast(tr('Курс ЦБ обновлён.', 'Exchange rate updated.'));
    }),
    el('p', { class: 'small muted' }, el('a', { href: PLAN_REFERENCE.source, target: '_blank', rel: 'noreferrer' }, tr('Официальные тарифы Weavy', 'Official Weavy pricing')), tr(' · проверено ', ' · checked ') + PLAN_REFERENCE.checkedAt + tr('. Меняется цена расчёта в расширении, подписка Weavy остаётся прежней.', '. Changes here apply only to cost calculations. Your Weavy subscription is unaffected.'))
  );
  return { el: box, usdInput: usd, rubInput: rub, planCtrl, fxCtrl };
}

function openCustom(model, old = null) {
  const d = $('#rateDialog'), body = $('#rateBody'), opener = document.activeElement, today = new Date().toISOString().slice(0, 16);
  const builtin = catalogEntry(model) || availableModels(state).find(e => modelValue(e) === model);
  $('#dialog-title').textContent = old ? 'Изменить цену модели' : 'Своя цена модели';
  body.replaceChildren();
  const form = el('form');
  const units = el('select', { name: 'unit' }, ...['result', 'run', 'second', 'inputTokens', 'outputTokens', 'inputCount'].map(u => el('option', { value: u }, unitLabel(u))));
  units.value = old?.unit || (builtin && builtin.category !== 'llm' ? 'result' : 'run');
  const modelInput = input('model', old?.model || model, 'text', { required: '' });
  const rate = input('rate', old?.rate ?? (builtin?.min === builtin?.max ? builtin?.min : null), 'number', { min: 0, step: 'any', required: '' });
  const label = input('label', old?.label || model, 'text', { placeholder: 'Название тарифа в списке' });
  form.append(el('p', { class: 'small muted' }, 'Эта цена заменит расчёт по каталогу для подходящих запусков. Фактические списания останутся прежними.'), field('Модель', modelInput), el('div', { class: 'grid2' }, field('Цена, кредиты', rate), field('За что списывается', units)));
  const resolution = input('resolution', old?.conditions?.resolution || '', 'text', { placeholder: 'Любое · либо 1080p, 2K…' });
  const quality = el('select', { name: 'quality' }, el('option', { value: '' }, 'Любое качество'), ...['low', 'medium', 'high'].map(q => el('option', { value: q }, { low: 'Low · низкое', medium: 'Medium · среднее', high: 'High · высокое' }[q])));
  quality.value = old?.conditions?.quality || '';
  form.append(el('details', {}, el('summary', {}, 'Только для определённых параметров'), el('div', { class: 'grid2' }, field('Разрешение', resolution), field('Качество', quality))));
  const since = input('validFrom', (old?.validFrom || today).slice(0, 16), 'datetime-local', { required: '' });
  const until = input('validTo', old?.validTo?.slice(0, 16) || '', 'datetime-local');
  const missing = Object.values(state.runs).filter(r => modelOf(r) === model && !r.createdAt).length;
  const undated = el('input', { type: 'checkbox', name: 'allowUndated', checked: !!old?.allowUndated });
  const scope = el('details', missing ? { open: '' } : {}, el('summary', {}, 'К каким запускам применить'), field('Действует с (UTC)', since), field('До, не включая (UTC)', until), el('label', { class: 'check' }, undated, 'Оценивать также сохранённые результаты без даты'), missing ? el('p', { class: 'small warn' }, missing + ' результатов без даты. Для них эта цена будет только оценкой.') : null,
    btn('Использовать для загруженной истории', () => { const dates = Object.values(state.runs).filter(r => modelOf(r) === model && r.createdAt).map(r => r.createdAt).sort(); if (dates[0]) since.value = dates[0].slice(0, 16); undated.checked = missing > 0; toast('Проверьте, что указанная цена подходила в выбранный период.'); }));
  form.append(scope);
  const source = input('source', old?.source || 'Цена в интерфейсе Weavy, проверено ' + new Date().toISOString().slice(0, 10), 'text', { required: '' });
  const advanced = el('details', {}, el('summary', {}, 'Дополнительные правила'), field('Название тарифа', label), el('div', { class: 'grid2' }, field('Поставщик', input('provider', old?.provider)), field('Версия', input('version', old?.version))), field('Источник цены / ссылка', source), el('div', { class: 'grid2' }, field('Фиксированная часть, кр.', input('base', old?.base ?? 0, 'number', { min: 0, step: 'any' })), field('Минимальная цена, кр.', input('minimum', old?.minimum ?? 0, 'number', { min: 0, step: 'any' })), field('Шаг округления', input('step', old?.step ?? 1, 'number', { min: .000001, step: 'any' })), field('За сколько единиц цена', input('divisor', old?.divisor ?? 1, 'number', { min: .000001, step: 'any' }))));
  const conditions = el('textarea', { name: 'conditions' });
  conditions.value = JSON.stringify(old?.conditions || {}, null, 2);
  const components = el('textarea', { name: 'components' });
  components.value = JSON.stringify(old?.components || [], null, 2);
  const multiply = el('select', { name: 'multiplyBy' }, el('option', { value: '' }, 'Без умножения'), el('option', { value: 'resultCount' }, 'Число результатов'), el('option', { value: 'count' }, 'Параметр count'), el('option', { value: 'inputCount' }, 'Число входов'));
  multiply.value = old?.multiplyBy || '';
  advanced.append(field('Умножать переменную часть на', multiply), field('Дополнительные компоненты (JSON)', components), field('Остальные условия (JSON)', conditions));
  form.append(advanced);
  const sample = el('p', { class: 'money-result', 'aria-live': 'polite' });
  const preview = () => { const amount = Number(rate.value); sample.textContent = rate.value === '' ? 'Введите цену' : units.value === 'result' ? 'Пример: 3 результата → ' + fmt(amount * 3) + ' кр.' : units.value === 'second' ? 'Пример: 5 секунд → ' + fmt(amount * 5) + ' кр.' : fmt(amount) + ' кр. / ' + unitLabel(units.value); };
  rate.oninput = units.onchange = preview;
  preview();
  form.append(sample, el('div', { class: 'dialog-footer' }, btn('Отмена', () => d.close()), el('button', { type: 'submit', class: 'primary' }, 'Сохранить тариф')));
  const toUtcIso = v => !v ? null : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v + ':00.000Z' : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(v) ? v + 'Z' : v;
  form.onsubmit = async e => {
    e.preventDefault();
    try {
      const f = new FormData(form), cond = JSON.parse(f.get('conditions') || '{}');
      if (resolution.value.trim()) cond.resolution = resolution.value.trim(); else delete cond.resolution;
      if (quality.value) cond.quality = quality.value; else delete cond.quality;
      const r = { id: old?.id || crypto.randomUUID(), label: f.get('label') || f.get('model'), model: f.get('model').trim(), provider: f.get('provider'), version: f.get('version'), unit: f.get('unit'), rate: Number(f.get('rate')), base: Number(f.get('base')), minimum: Number(f.get('minimum')), step: Number(f.get('step')), divisor: Number(f.get('divisor')), validFrom: toUtcIso(f.get('validFrom')), validTo: toUtcIso(f.get('validTo')), source: f.get('source'), checkedAt: new Date().toISOString(), conditions: cond, allowUndated: undated.checked, multiplyBy: f.get('multiplyBy') || null, components: JSON.parse(f.get('components') || '[]') };
      cleanRate(r);
      await mutate({ type: 'rate', rate: r });
      d.close();
      toast('Тариф сохранён. Подходящие запуски пересчитаны.');
    } catch (err) { toast(err.message); }
  };
  body.append(form);
  bindDialogReturnFocus(d, opener);
  if (!d.open) d.showModal();
  rate.focus?.();
}

function renderData() {
  const copy = diagnosticsCopy({ getDiagnostics: () => rpc({ type: 'diagnostics' }), download });
  const formatJson = s => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return String(s || ''); } };
  main.append(
    el('h2', {}, 'Подключение и история'),
    note('Версия ' + VERSION + '. Подключены сохранённые результаты, nodeRuns и автоматическая тарифная оценка. Для полного расхода за всё время ещё нужен источник сумм списаний и полной истории. Баланс и текущий прайс не считаются старыми расходами.'),
    el('div', { class: 'card' },
      el('h3', {}, 'Безопасная диагностика'),
      el('p', { class: 'small muted' }, 'Содержит схемы разных элементов списков, статусы и параметры примеров запусков, текущие цены моделей и шаблоны путей запросов. ID в примерах заменены. Названия проектов, авторизация, промпты и ссылки на медиа не включаются. Перед отправкой можно просмотреть скачанный JSON.'),
      el('p', { class: 'small' }, 'Получено схем: ' + state.diagnostics.length + ' · запусков: ' + Object.keys(state.runs).length),
      actions(copy.button, btn('Скачать диагностику', async () => download('weavy-credits-diagnostics.json', await rpc({ type: 'diagnostics' }))), btn('Обновить', () => load()), btn('Очистить диагностику', () => mutate({ type: 'clearDiagnostics' }))),
      copy.status,
      el('p', { class: 'small muted' }, 'Откройте свой файл Weavy, обновите страницу и просмотрите существующую историю. Запускать платную генерацию не требуется. Затем нажмите «Копировать диагностику» и вставьте её в сообщение — Ctrl+V.')
    ),
    el('h3', { class: 'section' }, 'Импорт запусков'),
    el('p', { class: 'small muted' }, 'Принимается нормализованный JSON с постоянными workspaceId, fileId и runId. Формат описан в DATA-FORMAT.md в архиве. Неизвестные CSV не импортируются с догадками.'),
    actions(
      btn('Импорт JSON', async () => {
        const v = await chooseJSON();
        if (!v) return;
        const runs = Array.isArray(v) ? v : Array.isArray(v.runs) ? v.runs : Object.values(v.runs || {});
        if (!runs.length) throw Error('В файле нет массива запусков');
        await mutate({ type: 'importRuns', runs });
        toast('Запуски импортированы: ' + runs.length + '. Выберите файл в отчёте.');
      }),
      btn('Полная резервная копия', () => download('weavy-credits-backup.json', state))
    ),
    el('p', { class: 'small muted' }, 'Для сверки с Weave: Settings → Workspace Settings → Credits → Download Credits Usage History. Импорт формата этой выгрузки требует реального образца; одинаковые расходы нельзя складывать повторно без стабильных ID.'),
    el('details', {}, el('summary', {}, 'Адаптеры данных — дополнительно'), el('p', { class: 'small muted' }, 'Встроенный адаптер распознаёт подтверждённую структуру recipeRuns/nodeRuns без ручной настройки. Дополнительные JSON-адаптеры могут подключить другие проверенные источники.'),
      actions(btn('Импорт адаптера JSON', async () => {
        const p = await chooseJSON();
        if (!p) return;
        cleanProfile(p);
        if (await ask('Подключить адаптер?', 'Адаптер определяет, какие поля считать списаниями. Используйте конфигурацию, проверенную на ваших данных. После импорта обновите страницу Weavy.')) await mutate({ type: 'profile', profile: p });
      })),
      ...state.profiles.map(p => el('div', { class: 'row' }, el('strong', {}, p.name || p.id), el('p', { class: 'small muted' }, p.evidence), btn(p.enabled ? 'Отключить' : 'Включить', () => mutate({ type: 'profile', profile: { ...p, enabled: !p.enabled } }))))
    ),
    el('details', {}, el('summary', {}, 'Состояние наблюдателя'), el('p', { class: 'small muted' }, 'Размер данных: ' + fmt(state.bytes / 1024) + ' КБ. Наблюдаются fetch и XMLHttpRequest JSON на доменах weavy.ai. WebSocket, SSE и ответы больше 32 МБ не обрабатываются. При чтении страницы распознаются доступные старые и новые записи; неизвестные страницы истории не запрашиваются.'),
      ...state.diagnostics.map(d => el('details', {}, el('summary', {}, d.signature + ' · ' + d.count), el('p', { class: 'small muted' }, date(d.seenAt)), el('pre', {}, formatJson(d.schema))))
    )
  );
}

function appendNativeData() {
  if (!state.native) return;
  const n = state.native, quotes = Object.values(n.menuPrices || {});
  main.append(
    el('details', {}, el('summary', {}, 'Что удалось загрузить'), el('p', { class: 'small' }, 'Сохранённых результатов: ' + Object.keys(n.saved || {}).length + ' · подробных записей запуска: ' + Object.keys(n.pending || {}).length + ' · текущих тарифов: ' + Object.keys(n.prices || {}).length), el('p', { class: 'small muted' }, 'Сохранённые результаты позволяют оценить стоимость, но не подтверждают списания. Если подробных записей нет, их даты и суммы нельзя восстановить из пустых данных.')),
    el('h3', { class: 'section' }, 'Текущие цены из Weavy'),
    note('Это текущий каталог, не история списаний. Цена может зависеть от параметров. Старые запуски по нему автоматически не пересчитываются.')
  );
  const qsearch = input('priceSearch', '', 'search', { placeholder: 'Найти модель в текущем каталоге', 'aria-label': 'Поиск цены модели' }), list = el('div', {});
  const draw = () => {
    list.replaceChildren();
    const qq = qsearch.value.trim().toLowerCase();
    const rows = quotes.filter(q => !qq || (q.name + ' ' + q.modelName).toLowerCase().includes(qq));
    for (const q of rows.slice(0, 80)) {
      list.append(el('div', { class: 'row' }, el('div', { class: 'rowtop' }, el('strong', {}, q.name || q.modelName), el('span', {}, fmt(q.price) + ' кр.' + (q.isPerSecond === true ? ' / с' : ' — правило требует проверки'))), el('p', { class: 'small muted' }, 'Получено ' + date(q.observedAt) + (q.isByok ? ' · BYOK' : '')), btn('Взять за основу тарифа', () => openCustom(q.modelName || q.name, { model: q.modelName || q.name, rate: q.price, unit: q.isPerSecond === true ? 'second' : 'run', validFrom: q.observedAt, source: 'Текущая цена menu.price из Weavy, ' + q.observedAt + '; условия нужно сверить', conditions: {} }))));
    }
    if (!rows.length) list.append(el('p', { class: 'small muted' }, 'Каталог меню пока не получен. Откройте список моделей в Weavy.'));
    if (rows.length > 80) list.append(note('Показано 80 моделей. Уточните поиск.'));
  };
  qsearch.oninput = draw;
  draw();
  main.append(qsearch, list);
  const pending = Object.values(n.pending || {}), refs = Object.values(n.batches || {});
  main.append(el('details', {}, el('summary', {}, 'Доступность старой истории'), el('p', { class: 'small muted' }, 'Наблюдалось записей nodeRuns: ' + pending.length + '. Ссылок на пакеты в файлах: ' + refs.length + '. Полнота истории не подтверждена. Повторная загрузка той же записи не удваивает число запусков.'), el('p', { class: 'small muted' }, 'Если в отчёте появились запуски, но кредиты остаются неизвестными, пришлите новую диагностику после просмотра старого результата или истории в Weavy. Она покажет поля, которые первая версия пропускала.')));
}

const changeTheme = async theme => {
  if(!state)return;
  try {
    await saveBeforeChange();
    await mutate({type:'settings',settings:{
      theme, appearance:{...state.settings.appearance,...APPEARANCE.themeDefaults(theme)}
    }});
    document.querySelector('[name=theme]:checked')?.focus?.({preventScroll:true});
  }catch(error){toast(error.message,'error');}
};
const toggleTheme = () => changeTheme(document.body.classList.contains('light') ? 'dark' : 'light');
const systemTheme=window.matchMedia?.('(prefers-color-scheme: light)');
const syncSystemTheme=()=>{
  if(state?.settings.theme!=='system')return;
  setTheme();
  const preview=document.getElementById('dock-preview-box');
  if(preview)APPEARANCE.apply(preview,APPEARANCE.effective(state.settings));
};
systemTheme?.addEventListener?.('change',syncSystemTheme);

$('#theme').onclick = toggleTheme;

function buildPaletteCommands() {
  const focusNav = v => document.querySelector(`.topnav [data-view="${v}"]`)?.focus?.();
  const cmds = [
    { id: 'nav-report', group: 'Навигация', title: 'Отчёт по расходам', subtitle: 'Сводка, бюджет и ноды', shortcut: '1', keywords: 'report отчёт сводка', run: () => { view = 'report'; render(); focusNav('report'); } },
    { id: 'nav-catalog', group: 'Навигация', title: 'Тарифы моделей и калькулятор сметы', subtitle: 'Цены моделей и смета до запуска', shortcut: '2', keywords: 'catalog смета тарифы калькулятор', run: () => { view = 'catalog'; render(); focusNav('catalog'); } },
    { id: 'nav-settings', group: 'Навигация', title: 'Настройки и оформление', subtitle: 'Монохром, слайдеры, тарифы, пресеты', shortcut: '3', keywords: 'settings настройки оформление', run: () => { view = 'settings'; render(); focusNav('settings'); } },
    { id: 'nav-data', group: 'Навигация', title: 'Данные и диагностика', subtitle: 'Импорт, экспорт, схемы Weavy', shortcut: '4', keywords: 'data данные диагностика импорт', run: () => { view = 'data'; render(); focusNav('data'); } },
    { id: 'act-estimator', group: 'Смета и расчёт', title: 'Открыть калькулятор сметы до запуска', subtitle: 'Расчёт серии генераций до старта', keywords: 'estimator смета план', run: () => { view = 'catalog'; estimatorOpen = true; render(); const est = document.querySelector('.estimator-card'); est?.scrollIntoView?.({ block: 'nearest' }); (est?.querySelector('[name=estimatorSearch]') || est?.querySelector('summary'))?.focus?.(); } }
  ];

  if (!state) return cmds;
  for (const [scope,shortcut] of [['history','H'],['session','E'],['tab','W']]) {
    if (scope==='tab' && !session?.current) continue;
    cmds.push({id:'scope-'+scope,group:'Отчёт',title:SCOPES[scope]+' · выбранные проекты',shortcut,keywords:scope+' срез',run:()=>chooseScope(scope)});
  }
  if (selected.size) for(const [format,shortcut,name] of [['md','M','Markdown'],['csv','X','CSV'],['json','J','JSON']]) {
    cmds.push({id:'pitch-'+format,group:'Смета по моделям',title:'Скачать смету '+name,subtitle:SCOPES[reportScope]+' · без имён и ID',shortcut,keywords:'pitch export кп смета',run:()=>exportPitch(format)});
  }

  cmds.push(
    { id: 'act-theme', group: 'Быстрые переключатели', title: document.body.classList.contains('light') ? 'Включить тёмную тему' : 'Включить светлую тему', subtitle: 'Строгая палитра R=G=B', keywords: 'theme тема светлая тёмная dark light', run: () => toggleTheme() },
    { id: 'act-dock', group: 'Быстрые переключатели', title: state.settings.dock ? 'Скрыть плавающий док в Weavy' : 'Показать плавающий док в Weavy', subtitle: 'Виджет поверх app.weavy.ai', keywords: 'dock док панель виджет', run: () => mutate({ type: 'settings', settings: { dock: !state.settings.dock } }) },
    { id: 'act-usd', group: 'Быстрые переключатели', title: (state.settings.showUsd ? 'Скрыть' : 'Показать') + ' USD в доке', keywords: 'usd доллар', run: () => mutate({ type: 'settings', settings: { showUsd: !state.settings.showUsd } }) },
    { id: 'act-rub', group: 'Быстрые переключатели', title: (state.settings.showRub ? 'Скрыть' : 'Показать') + ' RUB в доке', keywords: 'rub рубль', run: () => mutate({ type: 'settings', settings: { showRub: !state.settings.showRub } }) }
  );

  for (const p of [...APPEARANCE.presets, ...APPEARANCE.sanitizePresets(state.settings.customPresets)]) {
    cmds.push({
      id: 'preset-' + p.id,
      group: 'Пресеты дока',
      title: 'Пресет дока: ' + p.name,
      subtitle: p.id.startsWith('custom-') ? 'Пользовательский стиль' : 'Встроенный пресет',
      keywords: 'preset пресет стиль ' + p.name,
      run: async () => {
        await saveBeforeChange();
        const nextApp = { ...APPEARANCE.snapshot(state.settings.appearance) };
        if (p.id.startsWith('custom-')) Object.assign(nextApp, p.values);
        else for (const k of APPEARANCE.dockKeys) nextApp[k] = p.values[k];
        return mutate({ type: 'settings', settings: { appearance: nextApp } }).then(() => toast(`Применён пресет «${p.name}».`));
      }
    });
  }

  for (const [fk, f] of Object.entries(state.files).slice(0, 12)) {
    cmds.push({
      id: 'file-' + fk,
      group: 'Проекты Weavy',
      title: middleTruncate(f.name || f.fileId, 38),
      subtitle: (selected.has(fk) ? 'Выбран · ' : '') + f.workspaceId,
      keywords: 'file проект файл ' + (f.name || f.fileId),
      run: () => { selected = new Set([fk]); view = 'report'; render(); focusNav('report'); }
    });
  }

  for (const tpl of [...BUILTIN_ESTIMATOR_TEMPLATES, ...(state.settings.estimatorTemplates || [])]) {
    cmds.push({
      id: 'est-tpl-' + tpl.id,
      group: 'Шаблоны сметы',
      title: 'Загрузить смету: ' + tpl.name,
      subtitle: `${tpl.items.length} шаг(ов)`,
      keywords: 'template шаблон смета ' + tpl.name,
      run: () => {
        planItems = buildPlanFromTemplate(tpl, { rates: state.rates, mappings: state.mappings, moneySettings: moneySettings() });
        persistEstimatorPlan();
        estimatorOpen = true;
        view = 'catalog';
        render();
        const est = document.querySelector('.estimator-card');
        est?.scrollIntoView?.({ block: 'nearest' });
        (est?.querySelector('[name=estimatorSearch]') || est?.querySelector('summary'))?.focus?.();
      }
    });
  }

  cmds.push(
    { id: 'filter-today', group: 'Фильтры отчёта', title: 'Отчёт: только за сегодня', subtitle: 'Сбросить фильтр можно в один клик', keywords: 'today сегодня фильтр период', run: () => { periodFilter = 'today'; view = 'report'; render(); focusNav('report'); } },
    { id: 'filter-7d', group: 'Фильтры отчёта', title: 'Отчёт: за 7 дней', keywords: '7d неделя week фильтр период', run: () => { periodFilter = '7d'; view = 'report'; render(); focusNav('report'); } },
    { id: 'filter-30d', group: 'Фильтры отчёта', title: 'Отчёт: за 30 дней', keywords: '30d месяц month фильтр период', run: () => { periodFilter = '30d'; view = 'report'; render(); focusNav('report'); } },
    { id: 'filter-all', group: 'Фильтры отчёта', title: 'Отчёт: за всё время', keywords: 'all время сброс фильтр период', run: () => { periodFilter = 'all'; statusFilter = 'all'; onlyUnknown = false; view = 'report'; render(); focusNav('report'); } },
    { id: 'filter-unresolved', group: 'Фильтры отчёта', title: 'Показать запуски без точного расчёта', subtitle: 'Неоценённые и диапазоны', keywords: 'unknown unresolved уточнить без тарифа', run: () => { statusFilter = 'unresolved'; onlyUnknown = true; view = 'report'; render(); focusNav('report'); } },
    { id: 'act-copy-summary', group: 'Действия', title: 'Копировать сводку отчёта', subtitle: 'Текст с кредитами, USD и RUB', keywords: 'copy summary сводка', run: () => copySummary() },
    { id: 'act-audit', group: 'Действия', title: 'Скачать проверку расчёта (JSON)', subtitle: 'Полный аудит без приватных промптов', keywords: 'audit аудит проверка', run: () => exportPricingAudit() },
    { id: 'act-import-snap', group: 'Действия', title: 'Вставить / импорт снимка настроек', subtitle: 'JSON diff и сохранение по умолчанию', keywords: 'snapshot import paste снимок импорт', run: () => { view = 'settings'; render(); document.querySelector('[data-snapshot-action=import]')?.click(); } },
    { id: 'act-fx', group: 'Действия', title: 'Обновить курс ЦБ (USD/RUB)', keywords: 'fx cbr курс цб', run: () => rpc({ type: 'refreshFx' }).then(() => load()).then(() => toast('Курс ЦБ обновлён.')).catch(e => toast(e.message, 'error')) }
  );

  return cmds;
}

const cmdBtn = $('#commandPaletteBtn');
if (cmdBtn) {
  cmdBtn.onclick = () => {
    closeActiveColorPicker();
    closeActivePicker();
    openCommandPalette({ commands: buildPaletteCommands(), triggerEl: cmdBtn, onError: e => toast(e.message, 'error') });
  };
}

for (const [index, b] of navButtons.entries()) {
  b.onclick = () => { view = b.dataset.view; render(); };
  b.onkeydown = e => {
    if(!plainKey(e) || blocksShortcut(e)) return;
    const code=e.code;
    const next = code === 'ArrowRight' ? (index + 1) % navButtons.length : code === 'ArrowLeft' ? (index - 1 + navButtons.length) % navButtons.length : code === 'Home' ? 0 : code === 'End' ? navButtons.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    navButtons[next].focus?.();
    view = navButtons[next].dataset.view;
    render();
  };
}

document.addEventListener?.('keydown', e => {
  if (!state || blocksShortcut(e)) return;
  if ((view==='report' || view==='catalog' && document.querySelector('.estimator-card[open]')) && reportKey(e)) return;
  const command = e.ctrlKey || e.metaKey;
  if (!e.altKey && ((command && !e.shiftKey && e.code === 'KeyK') ||
      (!command && e.shiftKey && e.code === 'Slash'))) {
    e.preventDefault();
    openCommandPalette({ commands: buildPaletteCommands(), triggerEl: document.activeElement, onError: e => toast(e.message, 'error') });
    return;
  }
  if (command || e.shiftKey) return;
  if (e.code === 'Slash' && !e.altKey) {
    const search = [...document.querySelectorAll('[name=filter], [name=catalogBrowse], [name=estimatorSearch], [name=priceSearch]')].find(el => !el.closest('details:not([open]), [hidden]') && !el.disabled);
    if (search) { e.preventDefault(); search.focus?.(); search.select?.(); }
    return;
  }
  const views = ['report', 'catalog', 'settings', 'data'];
  if (view==='settings' && !e.altKey) {
    const action = {KeyP:'copy',KeyI:'import'}[e.code];
    if(action) {
      e.preventDefault();
      main.querySelector('[data-snapshot-action="'+action+'"]')?.click();
      return;
    }
  }
  const idx = ['Digit1','Digit2','Digit3','Digit4'].indexOf(e.code);
  if (idx >= 0) {
    e.preventDefault();
    view = views[idx];
    render();
    navButtons[idx]?.focus?.();
  }
});

let refreshTimer;
function deferWhileEditing() {
  if (!busy && !document.querySelector('.model-picker [aria-expanded=true], .color-popover:not([hidden])')) return false;
  deferredRefresh = true;
  return true;
}
function resumeRefresh() {
  if (!deferredRefresh || busy) return;
  deferredRefresh = false;
  scheduleRefresh();
}
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (deferWhileEditing()) return;
    deferredRefresh = false;
    load({background:true}).catch(e => toast(e.message, 'error'));
  }, 180);
}
function onRuntimeMessage(m) {
  if (m.type === 'changed' || m.type === 'context' && m.tabId === tabId) {
    scheduleRefresh();
  }
  if (m.type === 'view' && m.tabId === tabId) { if(m.scope) { reportScope=scopeOf(m.scope); periodFilter='all'; } view = m.view === 'settings' ? 'settings' : 'report'; render(); }
}
chrome.runtime.onMessage.addListener(onRuntimeMessage);

async function start() {
  if (!tabId) {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true, url: 'https://app.weavy.ai/*' });
    tabId = tabs[0]?.id || null;
  }
  if (tabId && !new URLSearchParams(location.search).has('view')) {
    const saved = await chrome.storage.session.get('view:' + tabId);
    view = saved['view:' + tabId] || view;
    const scope = await chrome.storage.session.get('scope:'+tabId);
    reportScope = scopeOf(scope['scope:'+tabId]);
  }
  try {
    const savedPlan = await chrome.storage?.session?.get?.('estimatorPlan');
    if (Array.isArray(savedPlan?.estimatorPlan)) planItems = savedPlan.estimatorPlan;
  } catch {}
  if (!['report', 'catalog', 'settings', 'data'].includes(view)) view = 'report';
  await load();
  const file=new URLSearchParams(location.search).get('file');
  if(file&&state.files[file]){selected=new Set([file]);render();}
}

function showBootError(e) {
  main.removeAttribute('aria-busy');
  main.replaceChildren(el('div', { class: 'notice is-error', role: 'alert' }, el('p', {}, 'Не удалось открыть данные: ' + e.message), actions(btn('Повторить', () => { main.setAttribute('aria-busy', 'true'); main.replaceChildren(el('div', { class: 'loading-state', role: 'status' }, 'Загрузка данных…')); return start().catch(showBootError); }, 'primary'))));
}

let topbarObserver = null;
const topbar = document.querySelector('.topbar');
if (topbar && typeof ResizeObserver !== 'undefined') {
  topbarObserver = new ResizeObserver(updateStickyMetrics);
  topbarObserver.observe(topbar);
}
window.addEventListener?.('pagehide', e => {
  flushPendingSettings(!!e?.persisted);
  loadSequence++;
  clearTimeout(refreshTimer);
  deferredRefresh = false;
  closeActivePicker();
  closeActiveColorPicker();
  if (!e?.persisted) {
    chrome.runtime.onMessage.removeListener?.(onRuntimeMessage);
    systemTheme?.removeEventListener?.('change',syncSystemTheme);
    clearTimeout(toast.timer);
    stickyControlsObserver?.disconnect?.();
    stickyControlsObserver = null;
    topbarObserver?.disconnect?.();
    topbarObserver = null;
  }
});
window.addEventListener?.('pageshow', e => { if (e.persisted) scheduleRefresh(); });
start().catch(showBootError);
