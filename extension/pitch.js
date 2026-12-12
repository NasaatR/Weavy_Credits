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

// Round half up on scaled integers. A missing denominator has no value,
// including shares of a zero total and averages of entirely unpriced lines.
function ratio(n,d,places=2) {
  if (!d) return null;
  return fixed((n*pow(places)+d/2n)/d,places);
}

function amount(credits,unit,scale) {
  if (!unit) return null;
  const divisor=unit[1]*pow(scale);
  return fixed((credits*unit[0]*100n+divisor/2n)/divisor,2,false);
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
    credits:b.priced?fixed(b.credits,scale):null, usd:b.usd, rub:b.rub,
    priced:b.priced,
    coveragePct:ratio(BigInt(b.priced)*100n,BigInt(b.runs)),
    sharePct:b.priced?ratio(b.credits*100n,total.credits):null,
    averageCredits:ratio(b.credits,BigInt(b.priced)*pow(scale),4),
    averageUsd:rate.usd?ratio(b.credits*rate.usd[0],BigInt(b.priced)*rate.usd[1]*pow(scale),4):null,
    averageRub:rate.rub?ratio(b.credits*rate.rub[0],BigInt(b.priced)*rate.rub[1]*pow(scale),4):null
  });
  const range = {};
  for (const currency of ['usd','rub']) {
    range[currency] = {
      low:total.priced?amount(total.low,rate[currency],scale):null,
      high:total.priced?amount(total.high,rate[currency],scale):null
    };
  }
  return {schemaVersion:1,kind:plan?'plan':'history',range,scope:plan?'План до запуска':SCOPES[scopeOf(scope)],period:plan?'Прогноз':PERIOD_FILTERS.find(p=>p.id===period)?.label || 'Всё время',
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
const details = [
  ['priced','С ценой'],['coveragePct','Покрытие, %'],['sharePct','Доля затрат, %'],
  ['averageCredits','Кр. за запуск'],['averageUsd','USD за запуск'],['averageRub','RUB за запуск']
];

// Serialize only the aggregate schema, even if the caller adds local metadata
// to the worker response. No free-form project names, settings or input rows.
export function pitchJson(pitch) {
  const keys=[...columns,...details,['actualCount'],['estimateCount']].map(([key])=>key);
  const line = b=>Object.fromEntries(keys.map(key=>[key,b[key]]));
  const bounds = ({low,high})=>({low,high});
  const {kind,scope,period,basis,exchange,coverage,range}=pitch;
  return JSON.stringify({
    schema:'weavy-credits-pitch',schemaVersion:1,kind,scope,period,basis,exchange,coverage,
    method:{credits:'net_actual_plus_estimate_midpoints',averages:'priced_runs_only',
      currencyRounding:'half_up_largest_remainder',amounts:'decimal_strings',missing:null},
    range:{usd:bounds(range.usd),rub:bounds(range.rub)},
    total:line(pitch.total),models:pitch.models.map(line)
  },null,2)+'\n';
}

export function pitchMarkdown(pitch) {
  const row = cells=>'| '+cells.join(' | ')+' |';
  function table(fields) {
    const data = item=>fields.map(([key])=>item[key]??'—');
    return [row(fields.map(([,label])=>label)),row(fields.map((_,i)=>i?'---:':':---')),
      ...pitch.models.map(item=>row(data(item))),row(data(pitch.total).map(v=>'**'+v+'**'))];
  }
  const {scope,period,basis,exchange,total,range}=pitch;
  const values = [['credits','кр.'],['usd','USD'],['rub','RUB']]
    .filter(([key])=>total[key]!=null).map(([key,label])=>total[key]+' '+label);
  const limits = ['usd','rub'].filter(k=>range[k].low!=null)
    .map(k=>range[k].low+'–'+range[k].high+' '+k.toUpperCase());
  return [
    '# Смета генераций Weavy','',scope+' · '+period+' · '+pitch.coverage,'',
    values.length?'**'+values.join(' · ')+'**':'**Нет запусков с известной ценой.**','',
    'С ценой '+total.priced+' из '+total.runs+' ('+total.coveragePct+'%). Без цены — '+total.unknown+'.','',
    ...(total.low!==total.high?['Диапазон по известным ценам — '+[total.low+'–'+total.high+' кр.',...limits].join(' · ')+'.','']:[]),
    '## Расходы по моделям','',...table(columns),'',
    '## Стоимость одного запуска','',...table([columns[0],...details]),'',
    'Доли рассчитаны от общей стоимости, средние — только по запускам с ценой. Прочерк означает отсутствие данных.','',
    '## Основа расчёта','',basis+' · '+exchange,'',
    'Подтверждённые списания с учётом возвратов — '+total.actualCount+'. По тарифу — '+total.estimateCount+'.',
    'В итог входят известные суммы и середины тарифных диапазонов. Запуски без цены исключены.',
    'Валюты округлены до копеек и центов по общей сумме. Доли округлены независимо.',''
  ].join('\n');
}
export function pitchCsv(pitch) {
  const cols=[...columns,['actualCount','По списаниям'],['estimateCount','По тарифу']];
  const row = cells=>cells.map(v=>{
    const value=String(v??'');
    return '"'+(/^[\s]*[=+@-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"';
  }).join(',');
  const {usd,rub}=pitch.range;
  return '\uFEFF'+[
    row([...cols.map(([,label])=>label),'Срез','Период','Цена кредита','Курс','Охват',
      ...details.map(([,label])=>label),'Итог мин. USD','Итог макс. USD','Итог мин. RUB','Итог макс. RUB']),
    ...[...pitch.models,pitch.total].map(item=>row([...cols.map(([key])=>item[key]),
      pitch.scope,pitch.period,pitch.basis,pitch.exchange,pitch.coverage+' · середины диапазонов',
      ...details.map(([key])=>item[key]),...(item===pitch.total?[usd.low,usd.high,rub.low,rub.high]:[null,null,null,null])]))
  ].join('\r\n')+'\r\n';
}

const formats=new Map([
  ['csv',['text/csv',pitchCsv]],['md',['text/markdown',pitchMarkdown]],['json',['application/json',pitchJson]]
]);
export function downloadPitch(pitch,format) {
  if (!formats.has(format)) throw Error('Неизвестный формат сметы');
  const [mime,render]=formats.get(format);
  const blob = new Blob([render(pitch)],{type:mime+';charset=utf-8'});
  const a = document.createElement('a');
  const url=URL.createObjectURL(blob);
  a.href = url;
  a.download = 'weavy-credits-pitch.'+format;
  try { a.click(); } finally { setTimeout(()=>URL.revokeObjectURL(url),10000); }
}
