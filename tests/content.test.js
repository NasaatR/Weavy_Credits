import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import {DEFAULTS,cleanRun,modelAssignmentKey} from '../extension/core.js';
const source=fs.readFileSync(new URL('../extension/content.js',import.meta.url),'utf8');
function setup(helloOverrides={}){const {window,document}=parseHTML('<html><body><button id="run" aria-label="Run for 150 credits">Run</button></body></html>');let shadow;const orig=window.HTMLElement.prototype.attachShadow;window.HTMLElement.prototype.attachShadow=function(options){shadow=orig.call(this,options);return shadow;};window.HTMLElement.prototype.getBoundingClientRect=function(){return this.className==='dock'?{left:10,top:10,right:410,bottom:58,width:400,height:48}:{left:30,top:30,right:130,bottom:100,width:100,height:70};};const messages=[],listeners=[],intervals=[],clearedIntervals=[];const location={origin:'https://app.weavy.ai',pathname:'/file',href:'https://app.weavy.ai/file'};const runtime={sendMessage:async m=>{messages.push(m);if(m.type==='hello')return {settings:{...DEFAULTS},profiles:[],runs:[],rates:[],mappings:{},files:{},...helloOverrides};if(m.type==='route')return {url:m.url,fileKey:helloOverrides.runs?.length?JSON.stringify([helloOverrides.runs[0].workspaceId,helloOverrides.runs[0].fileId]):null};return null;},onMessage:{addListener:f=>listeners.push(f)}};window.postMessage=()=>{};let timer=0;const timeouts=new Map(),frames=new Map();const ctx=vm.createContext({window,document,location,chrome:{runtime},console,URL,CSS:{escape:s=>s},innerWidth:800,innerHeight:600,Intl,setTimeout:f=>{timeouts.set(++timer,f);return timer;},clearTimeout:id=>timeouts.delete(id),setInterval:f=>{intervals.push(f);return intervals.length;},clearInterval:id=>clearedIntervals.push(id),requestAnimationFrame:f=>{frames.set(++timer,f);return timer;},cancelAnimationFrame:id=>frames.delete(id)});vm.runInContext(source,ctx);return {window,document,messages,listeners,intervals,clearedIntervals,location,shadow:()=>shadow,flushTimers:()=>{const all=[...timeouts.values()];timeouts.clear();all.forEach(f=>f());},flushFrames:()=>{const all=[...frames.values()];frames.clear();all.forEach(f=>f());}};}
const settle=()=>new Promise(r=>setTimeout(r,5));
test('content dock automatically shows honest empty state and opens report directly',async()=>{const h=setup();await settle();const s=h.shadow();assert.ok(s.querySelector('.dock').textContent.includes('Кредиты —'));const button=[...s.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Отчёт');button.click();await settle();assert.ok(h.messages.some(m=>m.type==='open'&&m.view==='report'));assert.ok(h.messages.some(m=>m.type==='route'));});
test('SPA navigation clears previous context and sends new page route',async()=>{const h=setup();await settle();h.location.pathname='/second';h.location.href='https://app.weavy.ai/second';h.intervals[0]();await settle();assert.equal(h.messages.filter(m=>m.type==='route').at(-1).url,'https://app.weavy.ai/second');});
test('price mirrored only from same run button label and immediately invalidated',async()=>{const h=setup();await settle();h.intervals[0]();assert.ok(h.document.body.textContent.includes('≈ 150'));h.document.dispatchEvent(new h.window.Event('input',{bubbles:true}));assert.ok(!h.document.body.textContent.includes('≈ 150'));h.intervals[0]();assert.ok(!h.document.body.textContent.includes('≈ 150'));h.document.querySelector('#run').setAttribute('aria-label','Run for 200 credits');h.intervals[0]();assert.ok(h.document.body.textContent.includes('≈ 200'));});
test('find does not claim an unrendered exact node was found',async()=>{const h=setup();await settle();let response;h.listeners[0]({type:'find',nodeId:'missing',nodeName:'Target',fileUrl:'https://app.weavy.ai/file'},null,r=>response=r);assert.equal(response.found,false);assert.ok(response.message.includes('missing'));assert.ok(response.message.includes('не отрисована'));});
test('dock keeps report and settings shortcuts without hide or money tariff buttons',async()=>{const h=setup();await settle();const buttons=[...h.shadow().querySelectorAll('.dock button')];assert.deepEqual(buttons.map(b=>b.getAttribute('aria-label')),['Отчёт','Настройки']);});
test('dock uses the same saved model assignment as the report for unknown generations',async()=>{
 const run=cleanRun({workspaceId:'w',fileId:'f',runId:'r',nodeId:'n',status:'completed',resultCount:1,native:{savedHistory:true}}),h=setup({runs:[run],modelAssignments:{[modelAssignmentKey(run,'node')]:'Recraft V3'}});await settle();assert.ok(h.shadow().querySelector('.dock .value').textContent.includes('Оценка ≈ 5'));assert.ok(!h.shadow().querySelector('.dock .value').textContent.includes('?'));
});
test('dock also receives global name pricing and automatically recognizes Seedream hints',async()=>{
 const run=cleanRun({workspaceId:'w',fileId:'f',runId:'r',nodeId:'n',model:'Custom V5.0 Edit',status:'completed',resultCount:1}),global=setup({runs:[run],modelAssignments:{[modelAssignmentKey(run,'name')]:'Recraft V3'}});await settle();assert.ok(global.shadow().querySelector('.dock .value').textContent.includes('Оценка ≈ 5'));
 const hinted=cleanRun({...run,model:null,native:{savedHistory:true,modelHint:'Seedream V5.0 Edit'}}),auto=setup({runs:[hinted]});await settle();assert.ok(auto.shadow().querySelector('.dock .value').textContent.includes('Оценка ≈ 4'));assert.equal(auto.shadow().querySelector('[aria-label*="Скрыть"]'),null);
});
test('bundled dock uses output-model evidence and named tariff variants',async()=>{
 const output=cleanRun({workspaceId:'w',fileId:'f',runId:'r',status:'completed',resultCount:1,native:{estimateModel:'GPT Image 1 Edit',outputs:[{id:'a',model:'seedream_v5_edit',parameters:{}}]}}),h=setup({runs:[output]});await settle();assert.match(h.shadow().querySelector('.dock .value').textContent,/Оценка ≈ 4/);
 const variant=cleanRun({...output,model:'Sora 2 Pro',native:null}),v=setup({runs:[variant]});await settle();assert.match(v.shadow().querySelector('.dock .value').textContent,/Оценка ≈ 288/);
});
test('dock shows one midpoint total and preserves missing-cost indication',async()=>{
 const range=cleanRun({workspaceId:'w',fileId:'f',runId:'range',model:'ChatGPT Images 2.0 Edit',status:'completed',resultCount:1,native:{savedHistory:true}}),actual=cleanRun({...range,runId:'actual',events:[{id:'receipt',kind:'debit',credits:10}]}),unknown=cleanRun({...range,runId:'unknown',model:'Unknown'}),h=setup({runs:[range,actual,unknown]});await settle();
 const value=h.shadow().querySelector('.dock .value').textContent;assert.match(value,/Оценка ≈ 29/);assert.ok(value.includes('?'));assert.ok(!value.includes('–'));assert.ok(!h.shadow().querySelector('.dock .muted').textContent.includes('–'));
});

test('background refresh during a drag keeps the same controls, preserves the preview and saves once on release',async()=>{
 const run=cleanRun({workspaceId:'w',fileId:'f',runId:'r',model:'Recraft V3',status:'completed',resultCount:1,native:{savedHistory:true}}),data={runs:[run]},h=setup(data);await settle();
 const dock=h.shadow().querySelector('.dock'),button=dock.querySelector('button'),value=dock.querySelector('.value'),event=(target,type,props={})=>{const e=new h.window.Event(type,{bubbles:true,cancelable:true});Object.assign(e,{button:0,pointerId:1,clientX:30,clientY:30},props);target.dispatchEvent(e);};
 event(value,'pointerdown');event(h.window,'pointermove',{clientX:100,clientY:90});h.flushFrames();data.runs=[cleanRun({...run,resultCount:2})];h.listeners[0]({type:'changed'});h.flushTimers();await settle();assert.match(value.textContent,/≈ 5/);assert.equal(dock.querySelector('button'),button);
 event(h.window,'pointerup');await settle();assert.match(value.textContent,/≈ 10/);assert.equal(dock.querySelector('button'),button);assert.equal(h.messages.filter(m=>m.type==='position').length,1);assert.equal(dock.style.translate,'');
});

test('pagehide cleans up polling interval and badges cleanly',async()=>{
 const h=setup();await settle();assert.equal(h.intervals.length,1);
 const ev=new h.window.Event('pagehide');ev.persisted=false;h.window.dispatchEvent(ev);
 assert.deepEqual(h.clearedIntervals,[1]);
});

test('polling skips work while tab is hidden and removes document listeners on non-persisted pagehide',async()=>{
 const h=setup();await settle();
 const origRemovedDoc=h.document.removeEventListener.bind(h.document);
 const removedTypes=[];
 h.document.removeEventListener=(t,fn,opts)=>{removedTypes.push(t);return origRemovedDoc(t,fn,opts);};
 Object.defineProperty(h.document,'hidden',{value:true,configurable:true});
 h.location.pathname='/hidden-nav';h.location.href='https://app.weavy.ai/hidden-nav';
 const before=h.messages.filter(m=>m.type==='route').length;
 h.intervals[0]();await settle();
 assert.equal(h.messages.filter(m=>m.type==='route').length,before);
 Object.defineProperty(h.document,'hidden',{value:false,configurable:true});
 h.document.dispatchEvent(new h.window.Event('visibilitychange'));await settle();
 assert.equal(h.messages.filter(m=>m.type==='route').length,before+1);
 const ev=new h.window.Event('pagehide');ev.persisted=false;h.window.dispatchEvent(ev);
 for(const t of ['input','change','pointerdown','visibilitychange'])assert.ok(removedTypes.includes(t),'removed '+t);
});

test('extension context invalidation stops polling interval cleanly',async()=>{
 const {window,document}=parseHTML('<html><body></body></html>');
 const intervals=[],cleared=[];
 let call=0;
 const runtime={sendMessage:async m=>{call++;if(call>3)throw new Error('Extension context invalidated.');if(m.type==='hello')return {settings:{...DEFAULTS},profiles:[],runs:[],rates:[],mappings:{},files:{}};return null;},onMessage:{addListener:()=>{}}};
 window.postMessage=()=>{};
 const location={origin:'https://app.weavy.ai',pathname:'/a',href:'https://app.weavy.ai/a'};
 const ctx=vm.createContext({window,document,location,chrome:{runtime},console,URL,CSS:{escape:s=>s},innerWidth:800,innerHeight:600,Intl,setTimeout:f=>1,clearTimeout:()=>{},setInterval:f=>{intervals.push(f);return intervals.length;},clearInterval:id=>cleared.push(id),requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{}});
 vm.runInContext(source,ctx);
 await settle();
 assert.equal(intervals.length,1);
 location.pathname='/b';location.href='https://app.weavy.ai/b';
 intervals[0]();
 await settle();
 assert.deepEqual(cleared,[1]);
});

test('malformed structured-clone page messages do not throw or enter the storage queue',async()=>{
 const h=setup();await settle();
 for(const bad of [{n:1n},(()=>{const a={};a.loop=a;return a;})()]){
  const msg=new h.window.Event('message');
  Object.assign(msg,{origin:h.location.origin,source:h.window,data:{channel:'weavy-credits-observation-v1',transport:'fetch',native:bad}});
  assert.doesNotThrow(()=>h.window.dispatchEvent(msg));
 }
 await settle();assert.equal(h.messages.filter(m=>m.type==='capture').length,0);
});
test('drag handle supports arrow positioning and ignores other physical keys',async()=>{
 const h=setup();await settle();
 const handle=h.shadow().querySelector('.dock-handle');
 for(const props of [{code:'KeyD'},{keyCode:229},{isComposing:true},{repeat:true},{}]){
  const event=new h.window.Event('keydown',{bubbles:true,cancelable:true});
  Object.assign(event,{code:'ArrowRight',shiftKey:true},props);handle.dispatchEvent(event);
 }
 await settle();const saved=h.messages.filter(m=>m.type==='position');
 assert.equal(saved.length,1);assert.equal(saved[0].position.x,11);
});
test('BFCache reactivates a single timer, normal disposal removes the dock and prevents late refresh',async()=>{
 const h=setup();await settle();
 const trigger=(type,persisted)=>{const event=new h.window.Event(type);event.persisted=persisted;h.window.dispatchEvent(event);};
 trigger('pagehide',true);trigger('pageshow',true);await settle();
 assert.equal(h.intervals.length,2);assert.equal(h.document.querySelectorAll('#weavy-credits-extension').length,1);
 trigger('pagehide',false);const n=h.messages.length;
 h.listeners[0]({type:'changed'});h.flushTimers();await settle();
 assert.equal(h.document.querySelector('#weavy-credits-extension'),null);
 assert.equal(h.messages.length,n);assert.deepEqual(h.clearedIntervals,[1,2]);
});

test('BFCache during a drag cancels the gesture and unblocks fresh dock summaries',async()=>{
 const data={runs:[cleanRun({workspaceId:'w',fileId:'f',runId:'r',nodeId:'n',model:'Recraft V3',status:'completed',resultCount:1})]};
 const h=setup(data);await settle();
 const dock=h.shadow().querySelector('.dock');
 const fire=(target,type,x)=>target.dispatchEvent(Object.assign(new h.window.Event(type,{bubbles:true,cancelable:true}),
  {pointerId:1,button:0,clientX:x,clientY:20,persisted:true}));
 fire(dock,'pointerdown',30);fire(h.window,'pointermove',80);h.flushFrames();
 assert.ok(dock.classList.contains('is-dragging'));
 fire(h.window,'pagehide');data.runs=[cleanRun({...data.runs[0],resultCount:2})];
 fire(h.window,'pageshow');await settle();
 assert.ok(!dock.classList.contains('is-dragging'));
 assert.match(dock.querySelector('.value').textContent,/≈ 10/);
 assert.ok(!h.messages.some(m=>m.type==='position'));
});
