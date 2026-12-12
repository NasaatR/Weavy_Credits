import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexedDB} from 'fake-indexeddb';
import {fileKey,runKey} from '../extension/core.js';
import {sessionTrend,attributionGroups,newSession,observeTab,attributeCapture,
  sourceProject,sessionView,SESSION_KEY,scopeOf,inScope} from '../extension/session.js';

const iso=ms=>new Date(ms).toISOString();
const run=(id,ms,over={})=>({workspaceId:'studio',fileId:'alpha',runId:id,createdAt:iso(ms),...over});
const fk=fileKey(run('a',0));
const root='https://app.weavy.ai/';
test('exact URL and file boundaries refuse host, prefix and duplicate-workspace ambiguity',()=>{
  const files={[fk]:{fileId:'alpha',url:null}};
  assert.equal(sourceProject(files,null,root+'p/alpha?token=hidden'),fk);
  for(const url of [root+'alpha2',root+'%bad','https://invalid.example/alpha',root+'p?f=alpha'])
    assert.equal(sourceProject(files,null,url),null);
  files.b={fileId:'alpha',url:null};
  assert.equal(sourceProject(files,null,root+'p/alpha'),null);
  files[fk].url=files.b.url=root+'p/alpha';
  assert.equal(sourceProject(files,null,root+'p/alpha'),null);
  assert.equal(sourceProject(files,{url:root+'p/alpha',fileKey:fk}),fk);
});
test('only new source-project records inside the source tab lifetime can enter a session',()=>{
  const index=newSession(0);
  assert.ok(observeTab(index,4,50));
  assert.equal(observeTab(index,4,99),false);
  const rows=[run('early',49),run('preloaded',51),run('live',50),run('later',100),
    run('undated',80,{createdAt:null}),run('future',101),run('other',62,{fileId:'beta'}),
    run('foreign',63,{workspaceId:'foreign'}),run('native',65,{createdAt:null,native:{startedAt:iso(65)}})];
  const all=Object.fromEntries(rows.map(r=>[runKey(r),r]));
  const before=new Set([runKey(rows[1])]);
  assert.ok(attributeCapture(index,{tabId:4,fk,before,runs:all,now:100}));
  assert.deepEqual(rows.filter(r=>inScope(r,sessionView(index,4),'tab')).map(r=>r.runId),['live','later','native']);
  assert.ok(rows.every(r=>!inScope(r,sessionView(index,5),'tab')));
  assert.equal(scopeOf('__proto__'),'history');
  assert.equal(scopeOf(['tab']),'history');
});

test('seven session buckets distinguish a gap, unknown price, exact zero and an estimate',()=>{
  const at=1_000_000;
  const rows=[{...run('1',at),cost:{kind:'actual',credits:0}},
    {...run('2',at-60_000),cost:{kind:'unknown'}},
    {...run('3',at-180_000),cost:{kind:'estimate',credits:.1,maxCredits:.3}},
    {...run('4',at+1),cost:{kind:'actual',credits:5}}];
  const trend=sessionTrend(rows,at-360_000,at);
  assert.equal(trend.minutes,1);
  assert.deepEqual(trend.days.map(d=>d.credits),[null,null,null,.2,null,null,0]);
  assert.equal(trend.days[5].unknown,1);assert.equal(trend.days[3].hasEstimate,true);
  assert.equal(trend.days[4].runs,0);
});

test('source rekeys retain first observer without lifting an old history row into the session',()=>{
  const index=newSession(0);
  observeTab(index,1,1);observeTab(index,2,2);
  const r=run('r',3),k=runKey(r);
  index.owners.original=1;
  attributeCapture(index,{tabId:2,fk,runs:{[k]:r},before:new Set(['original']),moves:[['original','asset'],['asset',k]],now:4});
  assert.deepEqual(index.owners,{[k]:1});
  index.owners={};
  attributeCapture(index,{tabId:2,fk,runs:{[k]:r},before:new Set(['original']),moves:[['original',k]],now:4});
  assert.deepEqual(index.owners,{});
});

test('tabs stay partitioned by workspace and preserve unknown counts in the per-file breakdown',()=>{
  const a=run('r',100),b={...a,workspaceId:'team'},c=run('s',100);
  const view={owners:{[runKey(a)]:3,[runKey(b)]:2,[runKey(c)]:3}};
  const groups=attributionGroups([{...a,cost:{kind:'unknown'}},{...b,cost:{kind:'actual',credits:50}},{...c,cost:{kind:'estimate',credits:5,maxCredits:15}}],view);
  assert.equal(groups.length,2);
  assert.deepEqual(groups[0].tabs,[{ordinal:3,credits:10,unknown:1,runs:2,hasEstimate:true}]);
  assert.equal(groups[1].tabs[0].credits,50);
});

const store={},id='test',extension='chrome-extension://test/';
const ui={id,url:extension+'panel.html'};
let handler,removeTab,deny=false;
globalThis.indexedDB=indexedDB;
globalThis.chrome={
  runtime:{id,getURL:p=>extension+p,onMessage:{addListener:fn=>handler=fn},onInstalled:{addListener(){}},sendMessage:async()=>{}},
  tabs:{onRemoved:{addListener:fn=>removeTab=fn},query:async()=>[],sendMessage:async()=>{}},
  storage:{session:{get:async k=>({[k]:structuredClone(store[k])}),set:async o=>{
    if(deny && SESSION_KEY in o) throw Error('quota');
    Object.assign(store,structuredClone(o));
  },remove:async k=>{for(const key of [k].flat())delete store[key];}}},
  sidePanel:{setOptions:async()=>{}}
};
await import('../extension/worker.js');
const send=(m,from=ui)=>new Promise(resolve=>handler(m,from,resolve));
const page=(tab,file='alpha')=>({id,tab:{id:tab},url:root+file});
const visit=(tab,file='alpha')=>send({type:'route',url:root+file,title:'PRIVATE'},page(tab,file));
const capture=(tab,runs,file='alpha')=>send({type:'capture',profileId:'r2',runs,transport:'fetch',endpoint:{origin:'https://app.weavy.ai'}},page(tab,file));
const debit=(id,credits,over={})=>run(id,Date.now(),{model:'NB 3',status:'completed',fileName:'PRIVATE',events:[{kind:'debit',credits,id:'SECRET'+id}],...over});
const quick=(tabId,scope='tab',fileKey=fk)=>send({type:'quick',fileKey,tabId,scope});

test('worker serializes captures in two tabs, deduplicates replay and revises a refund in place',async()=>{
  const profile={id:'r2',enabled:true,origin:'https://app.weavy.ai',evidence:'fixture',fields:{workspaceId:'w',fileId:'f',runId:'r',debitId:'tx',debitCredits:'q',refundId:'rf',refundCredits:'rq'}};
  assert.ok((await send({type:'profile',profile})).ok);
  await visit(11);await visit(12);
  const a=debit('a',40),b=debit('b',60);
  const result=await Promise.all([capture(11,[a]),capture(12,[a,b])]);
  assert.deepEqual(result,[{count:1},{count:2}]);
  assert.equal((await quick(11)).total,40);
  assert.equal((await quick(12)).total,60);
  assert.equal((await quick(11,'session')).total,100);
  await capture(12,[{...a,events:[...a.events,{kind:'refund',id:'partial',credits:10}]}]);
  assert.equal((await quick(11)).total,30);assert.equal((await quick(12,'session')).total,90);
  const q=await quick(12);
  assert.equal(q.trend.days.length,7);
  assert.ok(!JSON.stringify(q).includes('SECRET'));
  assert.ok(!('owners' in q.session));
  assert.ok(!('session' in (await send({type:'get'})).state));
});
test('session survives MV3 restart, excludes import, undated and old captures, and isolates projects on navigation',async()=>{
  await import('../extension/worker.js?restart-r2');
  await send({type:'importRuns',runs:[debit('imported',1000)]});
  await capture(11,[debit('old',200,{createdAt:iso(1000)}),debit('no-date',300,{createdAt:null})]);
  assert.equal((await quick(11,'history')).total,1590);
  assert.equal((await quick(11,'session')).total,90);
  await visit(11,'beta');
  const beta=debit('beta',17,{fileId:'beta'});
  await capture(11,[beta],'beta');
  assert.equal((await quick(11,'tab',fileKey(beta))).total,17);
  assert.equal((await quick(11,'tab',fk)).total,30);
  assert.equal((await quick(12,'tab',fileKey(beta))).total,null);
  await visit(11);
});
test('pitch messages are extension-only, use an explicit revision and do not send the ledger',async()=>{
  const q=await quick(11);
  const m={type:'pitch',scope:'tab',tabId:11,fileKey:fk,updatedAt:q.updatedAt};
  assert.ok((await send(m,page(11))).error);
  assert.ok((await send({...m,scope:'evil'})).error);
  assert.ok((await send({...m,scope:['tab']})).error);
  assert.ok((await send({...m,fileKey:[fk]})).error);
  assert.ok((await send({...m,updatedAt:'older'})).error);
  const pitch=await send(m,{id,url:extension+'popup.html'});
  assert.equal(pitch.total.credits,'30');
  assert.doesNotMatch(JSON.stringify(pitch),/PRIVATE|SECRET|studio|alpha|runId|workspaceId|fileKey|owner|events/);
});
test('closure drops the source-tab lookup, preserves project totals and never reuses a closed tab ordinal',async()=>{
  const before=(await quick(12)).session.current;
  removeTab(12);
  assert.equal((await quick(12)).total,null);
  assert.equal((await quick(11,'session')).total,90);
  await visit(12);
  assert.notEqual((await quick(12)).session.current,before);
  assert.equal((await quick(12)).total,null);
});
test('native saved asset promotion to a full run preserves the original tab and never double counts',async()=>{
  const file='native', f={fileId:file,workspaceId:'studio',full:true,name:'Native'};
  await visit(21,file);await visit(22,file);
  const now=iso(Date.now());
  const native=(tab,n)=>send({type:'capture',pageUrl:root+file,native:{files:[f],...n}},page(tab,file));
  const saved={recipeId:file,workspaceId:'studio',nodeId:'node',batchId:'batch',model:'Recraft V3',createdAt:now,output:{order:0,batchId:'batch'}};
  await native(21,{saved:[saved]});
  await native(22,{saved:[{...saved,output:{...saved.output,id:'asset'}}]});
  const read=(tab,scope='tab')=>quick(tab,scope,fileKey(f));
  assert.equal((await read(21)).total,5);assert.equal((await read(22)).total,null);
  await native(22,{runs:[{recipeId:file,nodeRunId:'new',recipeRunId:'parent',nodeId:'node',model:'Recraft V3',batchId:'batch',createdAt:now,
    status:'completed',resultCount:1,outputs:[{order:0,id:'asset',batchId:'batch'}]}]});
  assert.equal((await read(21)).total,5);assert.equal((await read(22)).total,null);
  assert.equal((await read(22,'session')).sum.total,1);
});
test('a session write failure reports a gap without losing the successful durable capture',async()=>{
  deny=true;
  const response=await capture(11,[debit('quota',7)]);
  deny=false;
  assert.equal(response.count,1);
  const q=await quick(11);
  assert.equal(q.session.partial,true);
  assert.equal((await quick(11,'history')).total,1597);
});
test('a stale settings preview cannot replace a newer setting',async()=>{
  await send({type:'settings',settings:{panelScale:2}});
  const r=await send({type:'settings',settings:{panelScale:5},expected:{panelScale:1}});
  assert.match(r.error,/изменились/);
  assert.equal((await send({type:'get'})).state.settings.panelScale,2);
});
test('clearing browser session storage leaves history intact without backfilling the previous session',async()=>{
  for(const key of Object.keys(store)) delete store[key];
  await import('../extension/worker.js?new-browser');
  await visit(11);
  assert.equal((await quick(11,'session')).total,null);
  assert.equal((await quick(11,'history')).total,1597);
  await capture(11,[debit('a',40)]);
  assert.equal((await quick(11)).total,null);
});

test('current tab URL wins if the SPA navigates before the route message arrives',async()=>{
  await visit(41);
  const a=debit('stale-route',50),b=debit('current-route',75,{fileId:'beta'});
  const from=page(41);
  from.tab.url=root+'beta?session=ignored';
  const msg={type:'capture',profileId:'r2',runs:[a,b],transport:'fetch',endpoint:{origin:'https://app.weavy.ai'}};
  assert.equal((await send(msg,from)).count,2);
  assert.equal((await quick(41,'tab',fileKey(b))).total,75);
  assert.equal((await quick(41)).total,null);
});
