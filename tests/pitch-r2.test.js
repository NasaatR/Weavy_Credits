import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,addRuns,summarize,modelAssignmentKey} from '../extension/core.js';
import {effectiveMoneySettings} from '../extension/currency.js';
import {buildPitch,buildPlanPitch,pitchCsv,pitchMarkdown} from '../extension/pitch.js';
import {estimateBatch} from '../extension/estimator.js';

const settings={creditPlan:'team',usdPer10k:10000/120,rubPerUsd:90,fxMode:'manual'};
const row=(model,credits,maxCredits)=>({model,cost:{kind:credits==null?'unknown':maxCredits==null?'actual':'estimate',credits,maxCredits}});
const cents=n=>BigInt(n.replace('.',''));
function balanced(report){
  for(const k of ['usd','rub']) {
    assert.equal(report.models.reduce((s,b)=>b[k]===null?s:s+cents(b[k]),0n),cents(report.total[k]));
  }
}

test('NB 3, Seedream 5.5, FLUX and GPT Image retain distinct versions and merge spelling aliases',()=>{
  const models=['NB 3','nano-banana-3','Seedream v5.5','Seedream 5.5','Seedream 5.5 Edit','FLUX','FLUX.2 Pro','Flux 2 Pro','GPT Image','gpt-image-2'];
  const report=buildPitch(models.map(m=>row(m,12)),settings);
  const items=Object.fromEntries(report.models.map(b=>[b.model,b.runs]));
  assert.deepEqual(items,{'NB 3':2,'Seedream 5.5':2,'Seedream 5.5 Edit':1,FLUX:1,'FLUX 2 Pro':2,'GPT Image':1,'ChatGPT Images 2.0':1});
  assert.equal(report.total.credits,'120');
  assert.equal(report.total.usd,'1.00');
  assert.equal(report.total.rub,'90.00');
  balanced(report);
});

test('aggregation uses current net receipts and corrections with no second charge for a replay',()=>{
  const s=initial(),r={workspaceId:'private',fileId:'secret',runId:'invoice',model:'custom',nodeName:'Name',
    events:[{id:'one',kind:'debit',credits:12.3},{id:'two',kind:'refund',credits:2.1}]};
  addRuns(s,[r,r]);
  const key=modelAssignmentKey(r);
  const {rows}=summarize(Object.values(s.runs),[],{custom:'Flux 2 Pro'},{[key]:'GPT Image 1'});
  const p=buildPitch(rows,settings,{mappings:{custom:'FLUX'}});
  assert.equal(p.models[0].model,'GPT Image 1');
  assert.equal(p.total.runs,1);assert.equal(p.total.actual,'10.2');assert.equal(p.total.usd,'0.09');
  assert.equal(p.total.rub,'7.65');
  assert.equal(buildPitch([row('private',2)],settings,{mappings:{private:'GPT Image'}}).models[0].model,'GPT Image');
});

test('only allowlisted static model names and numeric totals reach JSON, Markdown and CSV',()=>{
  const secret='https://private.invalid/a?token=SECRET';
  const names=['=HYPERLINK("'+secret+'")','@private.invalid','\r\n|bad|','somebody@example.test','<svg onload=SECRET>','GPT Image 2 PRIVATE','__proto__','\t+PRIVATE',secret];
  const rows=names.map((m,i)=>({...row(m,1),fileId:secret,nodeName:secret,parameters:{inputTokens:123456,quality:secret},
    events:[{id:secret}],source:secret,runId:'SECRET-'+i}));
  const p=buildPitch(rows,{...settings,fxDate:secret,fxSource:secret,fxMode:'auto',title:secret},{scope:secret,period:secret});
  for(const text of [JSON.stringify(p),pitchMarkdown(p),pitchCsv(p)]){
    assert.doesNotMatch(text,/private|token|somebody|123456|SECRET|HYPERLINK|https?:|@|<svg|__proto__|\|bad\|/i);
  }
  assert.equal(p.total.credits,String(names.length));assert.equal(p.models.length,names.length);
  assert.match(pitchCsv(p),/^\uFEFF"Модель",/);
  assert.equal(pitchCsv(p).trim().split('\r\n').length,p.models.length+2);
  assert.match(pitchMarkdown(p),/\*\*Итого\*\*/);
});

test('unpriced-only, ignored and confirmed zero remain distinguishable',()=>{
  const p=buildPitch([row('FLUX',0),row('NB 3',null),{model:'Other',cost:{kind:'ignored'}}],settings);
  assert.equal(p.total.runs,2);assert.equal(p.total.unknown,1);assert.equal(p.total.usd,'0.00');
  assert.equal(p.models.find(b=>b.model==='NB 3').usd,null);
  assert.equal(p.models.find(b=>b.model==='FLUX').usd,'0.00');
  const unknown=buildPitch([row('NB 3',null)],settings);
  assert.equal(unknown.total.credits,null);assert.equal(unknown.total.usd,null);assert.equal(unknown.total.rub,null);
  assert.throws(()=>buildPitch([],settings));
  assert.throws(()=>buildPitch([{cost:{kind:'ignored'}}],settings));
});

test('bounds and decimal midpoints remain exact without assuming a zero for missing prices',()=>{
  const p=buildPitch([row('FLUX',.1),row('FLUX',.2,.3),row('FLUX',null),row('FLUX',1e-8,2e-8)],settings);
  assert.equal(p.total.low,'0.30000001');assert.equal(p.total.high,'0.40000002');
  assert.equal(p.total.actual,'0.1');assert.equal(p.total.estimate,'0.250000015');
  assert.equal(p.total.credits,'0.350000015');assert.equal(p.total.unknown,1);
  assert.equal(p.total.estimateCount,2);assert.match(pitchCsv(p),/"0.350000015"/);
});

test('rational 120-credit price, half-up ties and RUB from unrounded USD',()=>{
  const team=buildPitch([row('NB 3',.6)],settings);
  assert.equal(team.total.usd,'0.01');assert.equal(team.total.rub,'0.45');
  const tiny=buildPitch([row('GPT Image',.12)],settings);
  assert.equal(tiny.total.usd,'0.00');assert.equal(tiny.total.rub,'0.09');
  const custom=buildPitch([row('FLUX',100)],{creditPlan:'custom',usdPer10k:100.5,rubPerUsd:85.02});
  assert.equal(custom.total.usd,'1.01');assert.equal(custom.total.rub,'85.45');
  const exp=buildPitch([row('FLUX',1e-7)],{usdPer10k:1e11,rubPerUsd:1e-2});
  assert.equal(exp.total.usd,'1.00');assert.equal(exp.total.rub,'0.01');
});

test('balanced money columns under hundreds of sub-cent lines, stable ties and reversed input',()=>{
  const rows=Array.from({length:240},(_,i)=>row('private '+i,(i%7+1)*.01));
  const result=buildPitch(rows,{...settings,rubPerUsd:94.6091});
  balanced(result);assert.match(result.total.usd,/^\d+\.\d\d$/);
  const ties=['NB 3','FLUX','GPT Image','Seedream 5.5'].map(m=>row(m,.3));
  const a=buildPitch(ties,settings),b=buildPitch(ties.reverse(),settings);
  balanced(a);assert.deepEqual(a,b);assert.equal(a.total.usd,'0.01');
});

test('auto prices use observed rational quotes and suppress conflicting workspace conversions',()=>{
  const auto={...settings,creditPlan:'auto'},quotes={a:{creditsPerDollar:7},b:{creditsPerDollar:9}};
  const p=ids=>buildPitch([row('NB 3',7)],effectiveMoneySettings(auto,ids,quotes));
  assert.equal(p(['a']).total.usd,'1.00');assert.equal(p(['a']).total.rub,'90.00');
  for(const ids of [['a','b'],['a','missing']]){
    assert.equal(p(ids).total.usd,null);assert.equal(p(ids).total.rub,null);
  }
  const manual=buildPitch([row('NB 3',120)],{...settings,rubPerUsd:null});
  assert.equal(manual.total.usd,'1.00');assert.equal(manual.total.rub,null);
  const free=buildPitch([row('NB 3',120)],{...settings,usdPer10k:0});
  assert.equal(free.total.rub,'0.00');
});

test('plan export sums actual quantities without expanding batches or leaking parameters',()=>{
  const items=[['Recraft V3',3],['Recraft V3',4],['NB 3',5]].map(([model,count])=>({
    model,count,estimate:estimateBatch({model,count}),parameters:{prompt:'PRIVATE'}}));
  const p=buildPlanPitch(items,settings);
  assert.equal(p.total.runs,12);assert.equal(p.total.unknown,5);
  assert.equal(p.total.credits,'35');assert.equal(p.total.estimateCount,7);
  assert.equal(p.total.actual,null);assert.equal(p.models.length,2);
  assert.match(pitchMarkdown(p),/План до запуска/);assert.doesNotMatch(pitchCsv(p),/PRIVATE|Частичная история/);
  assert.throws(()=>buildPlanPitch([{count:0}],settings));
  assert.throws(()=>buildPlanPitch([{count:Number.MAX_SAFE_INTEGER},{count:1}],settings));
});

test('large normalized credits and independent currency totals retain exact significant digits',()=>{
  const p=buildPitch([row('FLUX',Number.MAX_SAFE_INTEGER),row('NB 3',1),row('FLUX',.005)],
    {usdPer10k:10000,rubPerUsd:1.5});
  assert.equal(p.total.credits,'9007199254740992.005');
  assert.equal(p.total.usd,'9007199254740992.01');
  assert.equal(p.total.rub,'13510798882111488.01');
  balanced(p);
});
