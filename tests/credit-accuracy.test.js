import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,cleanRate,cleanRun,addRuns,runKey,modelAssignmentKey,cleanProfile,adapt,
  cost,money,validateBackup,reportTotal,summarize} from '../extension/core.js';
import {affordableUnits,stableReceipt,previewPrice,readAmount} from '../extension/credit-values.js';
import {estimateBatch,summarizePlanItems,computeBudgetImpact} from '../extension/estimator.js';
import {nativeProjection,ingestNative} from '../extension/native.js';
import {historicalParams} from '../extension/pricing.js';

const base={workspaceId:'w',fileId:'f',runId:'r',nodeId:'n',status:'completed',resultCount:1,
  model:'Recraft V3',createdAt:'2026-03-04T05:06:07Z'};
const rate=(opts={})=>cleanRate({id:'m',model:base.model,source:'local fixture',unit:'run',rate:25,
  validFrom:'2020-01-01T00:00:00Z',checkedAt:base.createdAt,...opts});
const debit=(id,credits)=>({id,credits,kind:'debit'});
const refund=(id,credits)=>({id,credits,kind:'refund'});
const priced=events=>cost(cleanRun({...base,events}));
const profile=cleanProfile({id:'tx',enabled:true,origin:'https://app.weavy.ai',evidence:'fixture',itemsPath:'data.*',
  fields:{workspaceId:'w',fileId:'f',runId:'r',debitId:'tx',debitCredits:'charge',refundId:'ref',
    refundCredits:'returned',resultCount:'qty','parameters.duration':'seconds'}});
const read=fields=>adapt({data:[{w:'w',f:'f',r:'r',...fields}]},profile)[0];

test('decimal readings support narrow NBSP, comma fractions and zero without numeric coercion',()=>{
 assert.equal(readAmount(' 1\u202f230,75 '),1230.75);
 assert.equal(readAmount('0.00'),0);
 for(const x of [true,false,'','1e3','1.2.3','2 USD','1 50','-5','0x10',{},[],null,Infinity])assert.equal(readAmount(x),null);
});
test('transaction identity accepts zero and rejects non-scalar or lossy IDs',()=>{
 assert.equal(stableReceipt(0),'0');
 for(const id of [true,{},[],null,'  ','__proto__',Number.MAX_SAFE_INTEGER+1,1.3])assert.equal(stableReceipt(id),null);
});
test('adapter converts localized readings only for explicitly mapped fields',()=>{
 const r=read({charge:'1 250,5',tx:0,qty:'2',seconds:'2,75',ref:'r01',returned:'0,5'});
 assert.equal(cost(r).credits,1250);
 assert.equal(r.resultCount,2);assert.equal(r.parameters.duration,2.75);
 assert.equal(r.events[0].id,'0');
});
test('a malformed or unreceipted refund cannot leave an apparently confirmed full debit',()=>{
 for(const data of [{ref:true,returned:5},{ref:'ok',returned:'?'},{returned:5}]){
  assert.equal(cost(read({charge:'20',tx:'d',...data})).kind,'unknown');
 }
});
test('preview parser is anchored to action and amount, including Russian and fractional credits',()=>{
 assert.equal(previewPrice('Перегенерировать за 1\u00a0240,5 кредитов'),1240.5);
 assert.equal(previewPrice('Run 2× for 0.125 credits'),.125);
 assert.equal(previewPrice('Generate 0 credits'),0);
});
test('balance, ranges, negative and ambiguous previews are never mirrored',()=>{
 for(const label of ['Prune 150 credits','Run — balance 30 credits','Generate 2–5 credits','Run -20 credits',
  'Run for 2 credits or 4 credits','Run for 1,000 credits','Run 2.5.0 credits','Buy 5 credits'])
  assert.equal(previewPrice(label),null,label);
});
test('fractional charge and refund cancel exactly even with two parts',()=>{
 for(const events of [[debit('a',.3),refund('b',.1),refund('c',.2)],[debit('a',.1),debit('b',.2),refund('c',.3)]]){
  assert.equal(priced(events).kind,'actual');assert.equal(priced(events).credits,0);
 }
 assert.equal(priced([debit('d',1e-10),refund('f',1.00001e-10)]).kind,'unknown');
});
test('ledger overflow is never confirmed and very small receipts survive',()=>{
 assert.equal(priced([debit('a',1e308),debit('b',1e308)]).kind,'unknown');
 assert.equal(priced([debit('a',2e-15),refund('b',1e-15)]).credits,1e-15);
});
test('a large ledger cannot lose its last refund to truncation',()=>{
 assert.throws(()=>cleanRun({...base,events:[...Array.from({length:1000},(_,i)=>debit('x'+i,1)),refund('r',1000)]}),/1000/);
});
test('no USD or RUB from missing or overflowing credits',()=>{
 const settings={usdPer10k:80,rubPerUsd:90};
 for(const value of [null,NaN,Infinity,-5])assert.deepEqual(money(value,settings),{usd:null,rub:null});
 assert.deepEqual(money(0,settings),{usd:0,rub:0});
});
test('fractional steps do not round a complete bucket up by another bucket',()=>{
 const item=cleanRun({...base,parameters:{duration:.07}});
 assert.equal(cost(item,[rate({rate:1,unit:'second',step:.01})]).credits,.07);
});
test('reject malformed time bounds, negative amounts, unknown multipliers and excess price components',()=>{
 for(const bad of [{validTo:'yesterday'},{step:-1},{base:-1},{divisor:'1000'},{multiplyBy:'bogus'},
  {components:Array(9).fill({rate:10,unit:'run'})}])assert.throws(()=>rate(bad));
});
test('a zero or invalid result count cannot become a free result-priced run',()=>{
 for(const resultCount of [0,null,.5])assert.equal(cost(cleanRun({...base,resultCount}),[rate({unit:'result'})]).kind,'unknown');
});
test('preflight does not rescue unsupported durations or resolution with a generic price',()=>{
 assert.equal(estimateBatch({model:'Kling 2.6 Pro',parameters:{duration:10}}).kind,'unknown');
 assert.equal(estimateBatch({model:'Seedance 2.0',parameters:{duration:4,mode:'fast',resolution:'1080p'}}).kind,'unknown');
});
test('ambiguous and incomplete manual tariffs stay unresolved in the estimator',()=>{
 assert.equal(estimateBatch({model:base.model,rates:[rate(),rate({id:'two'})]}).kind,'unknown');
 assert.equal(estimateBatch({model:base.model,rates:[rate({unit:'second'})]}).kind,'unknown');
});
test('preflight keeps exact large batch counts and rejects fractional quantities and numeric overflow',()=>{
 assert.equal(estimateBatch({model:base.model,count:123456}).central,617280);
 for(const count of [false,'',0,1.1,Number.MAX_SAFE_INTEGER+1])assert.equal(estimateBatch({model:base.model,count}).kind,'unknown');
 assert.equal(estimateBatch({model:base.model,count:10,rates:[rate({rate:1e308})]}).central,null);
});
test('unknown-only plan totals and invalid price envelopes are unavailable, never zero',()=>{
 const plan=summarizePlanItems([{estimate:{kind:'unknown'}},{estimate:{kind:'estimate',min:4,central:6,max:3}}]);
 assert.equal(plan.central,null);assert.equal(plan.unknown,2);assert.equal(plan.money.usd,null);
});
test('budget alert compares underlying amounts, not rounded percentages',()=>{
 assert.equal(computeBudgetImpact({budget:100,spentCredits:79.99,alertPercent:80}).level,'ok');
 assert.equal(computeBudgetImpact({budget:100,spentCredits:80,alertPercent:80}).level,'warn');
});
test('millisecond aliases, units and booleans are parsed according to their field',()=>{
 assert.deepEqual(historicalParams({durationMs:'2500 ms',seconds:'2,5 с',input_tokens:'3s',width:true}),{duration:2.5,seconds:2.5});
 assert.equal(historicalParams({duration:'1500ms'}).duration,1.5);
 assert.equal(historicalParams({durationMilliseconds:'2000',seconds:'2.1 s'}).pricingConflict,true);
});
test('partial output information does not erase the known price of a priced output',()=>{
 const r=cleanRun({...base,model:'ChatGPT Images 2.0 Edit',resultCount:2,native:{outputs:[{id:'a',parameters:{quality:'high'}}]}});
 const c=cost(r);assert.equal(c.credits,38);assert.equal(c.maxCredits,74);
});
test('observed string quotes remain non-historical and never create ledger events',()=>{
 const s=initial();
 ingestNative(s,nativeProjection({prices:[{name:'Unknown',credits:'1 200,50'}],menu:{models:[{id:'a',price:'12.75'}]}}));
 assert.equal(Object.values(s.native.prices)[0].credits,1200.5);
 assert.equal(s.native.menuPrices.a.price,12.75);
 assert.equal(reportTotal(summarize(Object.values(s.runs))),null);
});
const file=(id='out')=>({id:'f',workspaceId:'w',name:'test',edges:[],nodes:[
 {id:'n',isModel:true,data:{name:base.model,generations:[{batchId:'b',order:0,...(id?{id}:{})}]}}]});
const history=outputs=>({recipeId:'f',batchId:'b',recipeRuns:[{id:'pr',nodeRuns:[
 {id:'r',nodeId:'n',status:'completed',input:{model:base.model},result:outputs}]}]});
test('stable saved output covers the corresponding ID-less order in a detailed batch in either order',()=>{
 for(const list of [[file(),history([{order:0}])],[history([{order:0}]),file()]]){
  const s=initial();
  for(const item of [...list,...list])ingestNative(s,nativeProjection(item));
  const rows=Object.values(s.runs);
  assert.equal(rows.length,1);assert.equal(reportTotal(summarize(rows)),5);
 }
});
test('an output gaining an ID carries a scoped manual exception through restore and undo history',()=>{
 const s=initial();ingestNative(s,nativeProjection(file(null)));
 const original=Object.values(s.runs)[0];s.modelAssignments[modelAssignmentKey(original)]='Seedream V5 Edit';
 s.undo.push({modelAssignments:{...s.modelAssignments}});
 for(const item of [file(),history([{id:'out'}])])ingestNative(s,nativeProjection(item));
 const [single]=Object.values(s.runs);
 assert.equal(Object.keys(s.runs).length,1);
 assert.equal(s.undo[0].modelAssignments[modelAssignmentKey(single)],'Seedream V5 Edit');
 const copy=validateBackup(s);assert.equal(cost(copy.runs[runKey(single)],[],{},copy.modelAssignments).credits,4);
});
test('a single-output direct run replaces saved evidence without losing or doubling its receipt',()=>{
 const s=initial();ingestNative(s,nativeProjection(file()));
 addRuns(s,[{...Object.values(s.runs)[0],events:[debit('only',12)]}]);
 for(const x of [history([{id:'out'}]),file(),history([{id:'out'}])])ingestNative(s,nativeProjection(x));
 assert.equal(Object.keys(s.runs).length,1);assert.equal(summarize(Object.values(s.runs)).actual,12);
});
test('placeholder values in output arrays are not billable outputs',()=>{
 const [run]=nativeProjection(history([null,false,0,'',{},'asset'])).runs;
 assert.equal(run.resultCount,2);
});
test('fractional receipts on separate runs agree with the forecast at an exact budget boundary',()=>{
 const runs=[.1,.2].map((v,i)=>cleanRun({...base,runId:'r'+i,events:[debit('d'+i,v)]}));
 assert.equal(reportTotal(summarize(runs)),.3);
 const planned=estimateBatch({model:base.model,count:3,rates:[rate({rate:.1})]});
 assert.equal(planned.central,.3);
 const impact=computeBudgetImpact({budget:.3,spentCredits:.1,plannedCentral:.2});
 assert.equal(impact.remaining,0);assert.notEqual(impact.level,'over');
 assert.equal(affordableUnits(.3,.1),3);
 assert.equal(affordableUnits(.2999999999,.1),2);
 assert.equal(affordableUnits(1,0),null);
});
