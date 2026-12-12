import {decimal} from './credit-values.js';
import {resolvedModel} from './core.js';
import {catalogEntry, canonicalModelName} from './pricing.js';
import {modelIdentity, compareModelNames} from './model-matching.js';
import {SCOPES, scopeOf} from './session.js';
import {PERIOD_FILTERS} from './report-analytics.js';

// These are presentation aliases only. They never assign a historical tariff.
// Only packaged literals can cross the commercial export boundary.
const labels = new Map([
  ['NB 3','NB 3'], ['Nano Banana 3','NB 3'], ['Nano Banana 3 Pro','NB 3 Pro'],
  ['NB 3 Pro','NB 3 Pro'], ['Seedream 5.5','Seedream 5.5'],
  ['Seedream 5.5 Edit','Seedream 5.5 Edit'], ['FLUX','FLUX'], ['FLUX 2','FLUX 2'],
  ['GPT Image','GPT Image'], ['GPT Image 1.5','GPT Image 1.5']
].map(([key,name])=>[modelIdentity(key),name]));

function safeLabel(row, mappings, anonymous) {
  if (row.cost.code === 'model-conflict') return 'Модель не определена';
  const raw = row.modelAssignment?.model || resolvedModel(row,mappings);
  if (!raw) return 'Модель не определена';
  const alias = labels.get(modelIdentity(raw));
  if (alias) return alias;
  const entry = catalogEntry(canonicalModelName(raw));
  if (entry) return entry.name.replace(/^Flux\b/,'FLUX');
  // Model fields can contain prompts, user names, credentials or formulas.
  // Never try to make arbitrary free text safe using substring redactions.
  const key = modelIdentity(raw) || raw;
  if (!anonymous.has(key)) anonymous.set(key,'Вне каталога '+(anonymous.size+1));
  return anonymous.get(key);
}

const valid = n => Number.isFinite(n) && n >= 0;
const pow = n => 10n ** BigInt(n);
const fraction = n => {
  const {digits,scale} = decimal(n);
  return [digits * pow(Math.max(0,-scale)),pow(Math.max(0,scale))];
};
function fixed(units,scale,trim=true) {
  const str = String(units).padStart(scale+1,'0');
  if (!scale) return str;
  const result = str.slice(0,-scale)+'.'+str.slice(-scale);
  return trim ? result.replace(/0+$/,'').replace(/\.$/,'') : result;
}
const formatted = n => {
  const {digits,scale} = decimal(n);
  return fixed(digits*pow(Math.max(0,-scale)),Math.max(0,scale));
};

function conversion(settings) {
  const {creditPlan, usdPer10k:usd, rubPerUsd:rub, observedCreditsPerUsd:observed} = settings;
  let unit = null, basis = 'Цена кредита не задана';
  if (valid(usd)) {
    if (creditPlan === 'auto' && valid(observed) && observed>0) {
      const [n,d] = fraction(observed);
      unit = [d,n];
      basis = formatted(observed)+' кр. за 1 USD';
    } else if (['team','pro-team','auto'].includes(creditPlan) && usd === 10000/120) {
      unit = [1n,120n];
      basis = '120 кр. за 1 USD'+(creditPlan === 'auto'?' (резервная цена)':'');
    } else {
      const [n,d] = fraction(usd);
      unit = [n,d*10000n];
      basis = formatted(usd)+' USD за 10 000 кр.';
    }
  }
  const fx = valid(rub) ? fraction(rub) : null;
  const fxDate = settings.fxMode === 'auto' && typeof settings.fxDate==='string' && /^\d{4}-\d\d-\d\d$/.test(settings.fxDate) ? ' · '+settings.fxDate : '';
  return {usd:unit, rub:unit && fx && [unit[0]*fx[0],unit[1]*fx[1]],
    basis, exchange:fx ? formatted(rub)+' RUB за 1 USD'+fxDate : 'Курс не задан'};
}

// Round each currency once, then distribute residual cents by largest
// remainder. This makes the displayed model lines add up in both currencies.
function allocate(groups,total,unit,scale,column) {
  if (!unit || !total.priced) return;
  const numerator = unit[0]*100n, denominator = unit[1]*pow(scale);
  const cents = (total.credits*numerator + denominator/2n)/denominator;
  let remainder = cents;
  const ranked = [];
  for (const group of groups) {
    if (!group.priced) continue;
    const value = group.credits*numerator;
    const floor = value/denominator;
    remainder -= floor;
    ranked.push({group,floor,rest:value%denominator});
  }
  ranked.sort((a,b)=>a.rest===b.rest?0:a.rest>b.rest?-1:1);
  ranked.forEach(({group,floor},i)=>{
    group[column] = fixed(floor+(BigInt(i)<remainder?1n:0n),2,false);
  });
  total[column] = fixed(cents,2,false);
}

const bucket = model => ({model,runs:0,priced:0,unknown:0,actualCount:0,estimateCount:0,
  actual:0n,estimate:0n,low:0n,high:0n,credits:0n,usd:null,rub:null});

export function buildPitch(rows, settings, {scope='history',period='all',mappings={},plan=false}={}) {
  const groups = new Map(), anonymous = new Map(), total = bucket('Итого');
  // One extra decimal place keeps even half of the smallest range exact.
  let scale = 1;
  for (const {cost:c} of rows) {
    if (valid(c?.credits)) scale = Math.max(scale,decimal(c.credits).scale+1);
    if (valid(c?.maxCredits)) scale = Math.max(scale,decimal(c.maxCredits).scale+1);
  }
  const units = value => {
    const {digits,scale:places} = decimal(value);
    return digits*pow(scale-places);
  };
  for (const row of rows) {
    const c=row.cost;
    if (!c || c.kind==='ignored') continue;
    const model=safeLabel(row,mappings,anonymous);
    if (!groups.has(model)) groups.set(model,bucket(model));
    const max=c.kind==='estimate' ? c.maxCredits??c.credits : c.credits;
    const priced=['actual','estimate'].includes(c.kind) && valid(c.credits) && valid(max) && max>=c.credits;
    const low=priced?units(c.credits):0n, high=priced?units(max):0n, mid=(low+high)/2n;
    const count = plan ? row.quantity : 1;
    if (!Number.isSafeInteger(count) || count<1 || !Number.isSafeInteger(total.runs+count))
      throw Error('Количество запусков выходит за пределы точного расчёта');
    for (const b of [groups.get(model),total]) {
      b.runs+=count;
      if (!priced) { b.unknown+=count; continue; }
      b.priced+=count;
      b[c.kind+'Count']+=count;
      b[c.kind]+=mid;
      b.low+=low;
      b.high+=high;
      b.credits+=mid;
    }
  }
  if (!total.runs) throw Error('Нет записей для сметы');
  const list=[...groups.values()].sort((a,b)=>a.credits===b.credits?
    compareModelNames(a.model,b.model):a.credits>b.credits?-1:1);
  const rate=conversion(settings);
  for (const col of ['usd','rub']) allocate(list,total,rate[col],scale,col);
  const format = b => ({
    model:b.model, runs:b.runs, actualCount:b.actualCount, estimateCount:b.estimateCount, unknown:b.unknown,
    actual:b.actualCount?fixed(b.actual,scale):null, estimate:b.estimateCount?fixed(b.estimate,scale):null,
    low:b.priced?fixed(b.low,scale):null, high:b.priced?fixed(b.high,scale):null,
    credits:b.priced?fixed(b.credits,scale):null, usd:b.usd, rub:b.rub
  });
  return {scope:plan?'План до запуска':SCOPES[scopeOf(scope)],period:plan?'Прогноз':PERIOD_FILTERS.find(p=>p.id===period)?.label || 'Всё время',
    coverage:plan?'Предварительная смета':'Частичная история',
    basis:rate.basis, exchange:rate.exchange, models:list.map(format), total:format(total)};
}

export function buildPlanPitch(items, settings, mappings={}) {
  const rows=items.map(({model,count,estimate})=>({
    model, quantity:count, cost:estimate?.kind==='estimate' && estimate.count===count ?
      {kind:'estimate',credits:estimate.min,maxCredits:estimate.max} : {kind:'unknown'}
  }));
  return buildPitch(rows,settings,{mappings,plan:true});
}

const columns = [
  ['model','Модель'],['runs','Запуски'],['unknown','Без цены'],['actual','Факт, кр.'],
  ['estimate','Оценка, кр.'],['low','Мин., кр.'],['high','Макс., кр.'],
  ['credits','Итого, кр.'],['usd','USD'],['rub','RUB']
];
export function pitchMarkdown(pitch) {
  const row = cells=>'| '+cells.join(' | ')+' |';
  const data = item=>columns.map(([key])=>item[key]??'—');
  const {scope,period,basis,exchange,models,total}=pitch;
  return [
    '# Смета генераций Weavy','',scope+' · '+period,'',basis+' · '+exchange,'',
    row(columns.map(([,label])=>label)), row(columns.map((_,i)=>i?'---:':':---')),
    ...models.map(item=>row(data(item))),row(data(total).map(v=>'**'+v+'**')),'',
    'Подтверждённые списания с учётом возвратов — '+total.actualCount+'. По тарифу — '+total.estimateCount+'. Без цены — '+total.unknown+'.',
    pitch.coverage+'. В итог входят известные суммы и середины тарифных диапазонов. Запуски без цены исключены.',
    'Валюты рассчитаны по указанным ставкам. Округление до копеек и центов выполнено по общей сумме.',''
  ].join('\n');
}
export function pitchCsv(pitch) {
  const cols=[...columns,['actualCount','По списаниям'],['estimateCount','По тарифу']];
  const row = cells=>cells.map(v=>{
    const value=String(v??'');
    return '"'+(/^[\s]*[=+@-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"';
  }).join(',');
  return '\uFEFF'+[
    row([...cols.map(([,label])=>label),'Срез','Период','Цена кредита','Курс','Охват']),
    ...[...pitch.models,pitch.total].map(item=>row([...cols.map(([key])=>item[key]),
      pitch.scope,pitch.period,pitch.basis,pitch.exchange,pitch.coverage+' · середины диапазонов']))
  ].join('\r\n')+'\r\n';
}
export function downloadPitch(pitch,format) {
  const csv = format==='csv';
  const blob = new Blob([csv?pitchCsv(pitch):pitchMarkdown(pitch)],
    {type:(csv?'text/csv':'text/markdown')+';charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'weavy-credits-pitch.'+(csv?'csv':'md');
  try { a.click(); } finally { setTimeout(()=>URL.revokeObjectURL(a.href),10000); }
}
