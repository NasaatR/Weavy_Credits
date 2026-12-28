import {beginTab, releaseTab, recordCapture, readSession} from './session-store.js';
import {scopeOf, inScope, sessionTrend} from './session.js';
import {buildPitch} from './pitch.js';
import {effectiveMoneySettings} from './currency.js';
import {fileSummary} from './summary.js';
import {availableModels,modelValue} from './model-list.js';
import {VERSION} from './version.js';
import {fetchCbrUsd} from './currency.js';
import {canonicalModelName} from './pricing.js';
import {ingestNative,nativeDiagnostics,cleanEndpoint} from './native.js';
import {summarize,migrate,pricingAudit,cleanRate,cleanProfile,cleanSettings,addRuns,fileKey,safeUrl,validateBackup,text,id,number,key,cleanShape,modelAssignmentKey,equivalentNameKeys,normalizedModelAssignmentKey} from './core.js';
let database,queue=Promise.resolve();
function db(){return database??=new Promise((resolve,reject)=>{const r=indexedDB.open('weavy-credits',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('state'))r.result.createObjectStore('state');};r.onsuccess=()=>{const d=r.result;d.onclose=()=>{if(database)database=null;};d.onversionchange=()=>{d.close();database=null;};resolve(d);};r.onerror=()=>{database=null;reject(r.error);};});}
async function read(){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('state'),r=t.objectStore('state').get('main');r.onsuccess=()=>{try{resolve(migrate(r.result));}catch(e){reject(e);}};r.onerror=()=>reject(r.error);});}
async function write(s,afterCommit){s.updatedAt=new Date().toISOString();if(JSON.stringify(s).length>40*1024*1024)throw Error('Хранилище достигло защитного лимита 40 МБ. Экспортируйте резервную копию.');const d=await db();await new Promise((resolve,reject)=>{const t=d.transaction('state','readwrite');t.objectStore('state').put(s,'main');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Запись отменена'));});await afterCommit?.();chrome.runtime.sendMessage({type:'changed'}).catch(()=>{});const tabs=await chrome.tabs.query({url:'https://app.weavy.ai/*'}).catch(()=>[]);for(const tab of tabs)chrome.tabs.sendMessage(tab.id,{type:'changed'}).catch(()=>{});}
function undoSnapshot(s){return structuredClone({settings:s.settings,rates:s.rates,mappings:s.mappings,modelAssignments:s.modelAssignments,profiles:s.profiles});}
function undoPoint(s){s.undo.push(undoSnapshot(s));s.undo=s.undo.slice(-20);s.redo=[];}
async function context(tabId){if(!Number.isInteger(tabId))return null;return (await chrome.storage.session.get('tab:'+tabId))['tab:'+tabId]||null;}
function trusted(sender){
 if(sender.id!==chrome.runtime.id)return false;
 // Options opens in a regular tab. Restrict elevated commands to our own UI pages.
 const path=sender.url?.split(/[?#]/)[0];
 return ['panel.html','popup.html'].some(name=>path===chrome.runtime.getURL(name));
}
function fromWeavy(sender){try{return sender.tab&&sender.id===chrome.runtime.id&&new URL(sender.url).origin==='https://app.weavy.ai';}catch{return false;}}
const buckets=new Map();
function limit(tab){const now=Date.now();if(buckets.size>1000)for(const [k,v]of buckets)if(now-v.at>60000)buckets.delete(k);const b=buckets.get(tab)||{at:now,n:0};if(now-b.at>60000){b.at=now;b.n=0;}b.n++;buckets.set(tab,b);return b.n<=3000;}
async function readView(){
 const s=await read();
 if(chrome.runtime.getManifest && s.settings.fxMode==='auto')maybeRefreshFx();
 return s;
}
async function route(m,sender,receivedAt){
 const page=fromWeavy(sender),ui=trusted(sender);if(!page&&!ui)throw Error('Источник сообщения не разрешён');
 const allowed=['hello','capture','open','route','findResult'];if(page&&!allowed.includes(m.type))throw Error('Сообщение страницы не разрешено');
 if(page && (m.type==='hello' || m.type==='route') && Number.isInteger(sender.tab.id))
  await beginTab(sender.tab.id,receivedAt);
 if(m.type==='pitch'){
  const s=await read(), fk=m.fileKey;
  if(typeof fk!=='string' || !Object.hasOwn(s.files,fk) || scopeOf(m.scope)!==m.scope)
   throw Error('Выберите проект и период');
  if(s.updatedAt!==m.updatedAt)throw Error('Расчёт обновился. Проверьте сумму и повторите экспорт.');
  const session=await readSession(m.tabId);
  const runs=Object.values(s.runs).filter(r=>fileKey(r)===fk && inScope(r,session,m.scope));
  const {rows}=summarize(runs,s.rates,s.mappings,s.modelAssignments);
  const settings=effectiveMoneySettings(s.settings,[s.files[fk].workspaceId],s.native?.accountPrices);
  return buildPitch(rows,settings,{scope:m.scope,mappings:s.mappings});
 }
 if(m.type==='quick'){
  const s=await readView(),current=await context(m.tabId);
  const url=safeUrl(m.url);
  const matches=url?Object.keys(s.files).filter(k=>s.files[k].url===url):[];
  const active=current?.url===url&&matches.includes(current.fileKey)?current.fileKey:matches.length===1?matches[0]:null;
  const fk=Object.hasOwn(s.files,m.fileKey)?m.fileKey:active;
  const files=Object.entries(s.files).map(([id,f])=>({id,name:f.name,workspace:f.workspaceId}));
  const view=await readSession(m.tabId), scope=scopeOf(m.scope);
  const subset=scope==='history'?s:{...s,runs:Object.values(s.runs).filter(r=>inScope(r,view,scope)),budgets:{}};
  const {owners,...session}=view;
  return {files,active,fk,settings:s.settings,scope,session,updatedAt:s.updatedAt,...fileSummary(subset,fk,new Date(),scope==='history'?null:rows=>sessionTrend(rows,scope==='tab'?view.tabSince:view.since))};
 }
 if(m.type==='hello'){const s=await readView();
 if(m.compact)return {settings:s.settings,profiles:s.profiles.filter(p=>p.enabled)};
 return {settings:s.settings,profiles:s.profiles,runs:Object.values(s.runs),files:s.files,rates:s.rates,mappings:s.mappings,modelAssignments:s.modelAssignments,budgets:s.budgets||{},accountPrices:s.native?.accountPrices||{}};}
 if(m.type==='route'){
  if(!Number.isInteger(sender.tab?.id))throw Error('Требуется вкладка Weavy');
  const url=safeUrl(m.url);if(!url)throw Error('Некорректная страница');const s=await read(),matches=Object.entries(s.files).filter(([k,f])=>f.url===url);
  const c={url,title:text(m.title),fileKey:matches.length===1?matches[0][0]:null,seenAt:new Date().toISOString()};await chrome.storage.session.set({['tab:'+sender.tab.id]:c});
  await chrome.sidePanel.setOptions({tabId:sender.tab.id,path:'panel.html?tab='+sender.tab.id,enabled:true});chrome.runtime.sendMessage({type:'context',tabId:sender.tab.id,context:c}).catch(()=>{});return m.compact?{...c,summary:fileSummary(s,c.fileKey)}:c;
 }
 if(m.type==='capture'){
  if(!Number.isInteger(sender.tab?.id))throw Error('Требуется вкладка Weavy');
  if(!limit(sender.tab.id)||JSON.stringify(m).length>700000)throw Error('Слишком большой поток данных');
  if(!m.native&&!m.shape&&!m.runs?.length)return {count:0};
  const s=await read();let count=0;
  const activity=m.runs?.length || ['runs','saved','nodes','files'].some(k=>m.native?.[k]?.length);
  const before=page && activity ? new Set(Object.keys(s.runs)) : null;
  const moves=[];
  if(m.native){const result=ingestNative(s,m.native,m.pageUrl,(from,to)=>moves.push([from,to]));count=result.count;}

  if(Array.isArray(m.runs)&&m.runs.length){const p=s.profiles.find(p=>p.id===m.profileId&&p.enabled);if(!p)throw Error('Неактивный адаптер');if(m.runs.length>1000)throw Error('Слишком много запусков адаптера');
   if(!m.endpoint||m.endpoint.origin!==p.origin||!['fetch','xhr'].includes(m.transport))throw Error('Источник не соответствует адаптеру');
   count+=addRuns(s,m.runs.map(r=>{
    const events=r.events??[];
    if(!Array.isArray(events)||events.length>2||new Set(events.map(e=>e.kind)).size!==events.length||
       events.some(e=>!['debit','refund'].includes(e.kind)||!p.fields[e.kind+'Id']||!p.fields[e.kind+'Credits'])){
     throw Error('Операция не соответствует полям адаптера');
    }
    return {...r,native:null,fileUrl:null,source:'adapter:'+p.id,events:events.map(e=>({...e,source:p.evidence}))};
   }));}
  if(m.shape&&typeof m.shape==='object'){
   const signature=/^(fetch|xhr):[a-f0-9]{1,8}$/.test(m.signature)?m.signature:m.signature==='observer-started'?'observer-started':'unrecognized-schema';const old=s.diagnostics.find(x=>x.signature===signature);const d={signature,transport:['fetch','xhr','lifecycle'].includes(m.transport)?m.transport:'unknown',schema:JSON.stringify(cleanShape(m.shape)),endpoint:cleanEndpoint(m.endpoint),seenAt:new Date().toISOString(),count:(old?.count||0)+1,matched:count};s.diagnostics=s.diagnostics.filter(x=>x.signature!==signature);s.diagnostics.push(d);s.diagnostics=s.diagnostics.slice(-40);
  }
  await write(s,before?()=>recordCapture(s,sender,before,moves,receivedAt):null);return {count};
 }
 
 if(m.type==='get'){const s=await readView();const bytes=JSON.stringify(s).length;return {state:s,context:await context(m.tabId),session:await readSession(m.tabId),bytes};}
 const s=await read();
 if(m.type==='diagnostics'){const analysis=pricingAudit(Object.values(s.runs),s.rates,s.mappings,s.settings,s.modelAssignments),focusModels=analysis.records.filter(r=>r.cost.kind==='unknown'||r.cost.min!==r.cost.max).flatMap(r=>[r.model,r.modelHint,...r.outputs.map(o=>o.model)]);return {version:VERSION,createdAt:new Date().toISOString(),integration:'saved-history-catalog-estimates',schemas:s.diagnostics,native:nativeDiagnostics(s,{focusModels}),analysis};}
 if(m.type==='settings'){
  if (m.expected && Object.keys(m.expected).some(k=>JSON.stringify(s.settings[k])!==JSON.stringify(m.expected[k])))
    throw Error('Настройки изменились в другом окне. Обновите просмотр снимка.');
  undoPoint(s);const changes={...m.settings};if('usdPer10k' in changes&&!('creditPlan' in changes))changes.creditPlan='custom';if('rubPerUsd' in changes&&!('fxMode' in changes))changes.fxMode='manual';s.settings=cleanSettings({...s.settings,...changes});}
 else if(m.type==='position'){s.settings=cleanSettings({...s.settings,position:m.position});}
 else if(m.type==='rate'){undoPoint(s);const rate=cleanRate(m.rate);s.rates=s.rates.filter(x=>x.id!==rate.id);s.rates.push(rate);}
 else if(m.type==='catalog'){const rates=m.rates.map(cleanRate);if(new Set(rates.map(x=>x.id)).size!==rates.length)throw Error('Дубли ID тарифов');if(rates.some(x=>s.rates.some(t=>t.id===x.id)))throw Error('Есть совпадающие ID. Импорт не перезаписал ваши тарифы.');undoPoint(s);s.rates.push(...rates);}
 else if(m.type==='deleteRate'){undoPoint(s);s.rates=s.rates.filter(x=>x.id!==m.id);}
 else if(m.type==='mapping'){undoPoint(s);if(m.target)s.mappings[text(m.model)]=text(m.target);else delete s.mappings[text(m.model)];}
 else if(m.type==='assignModel'){
  const run=s.runs[m.key];if(!run)throw Error('Генерация не найдена');
  if(!['run','node','name'].includes(m.scope)||m.scope==='node'&&!run.nodeId)throw Error('Нет точного ID ноды для уточнения');
  const target=m.target===null?null:canonicalModelName(id(m.target));
  if(target&&!availableModels(s).some(e=>modelValue(e)===target)&&!s.rates.some(r=>canonicalModelName(r.model)===target))throw Error('Выберите модель из каталога или своего тарифа');
  const k=modelAssignmentKey(run,m.scope);if(!k)throw Error('Нет названия модели для общего уточнения');
  undoPoint(s);
  if(m.scope==='name')for(const oldKey of equivalentNameKeys(s.modelAssignments,run))delete s.modelAssignments[oldKey];
  if(m.scope==='name'&&target){const nodes=new Set(Object.values(s.runs).filter(r=>r.nodeId&&modelAssignmentKey(r,'name')===k).map(r=>modelAssignmentKey(r,'node')));for(const oldKey of Object.keys(s.modelAssignments))if(nodes.has(normalizedModelAssignmentKey(oldKey)))delete s.modelAssignments[oldKey];}
  if(target)s.modelAssignments[k]=target;else delete s.modelAssignments[k];
 }
 else if(m.type==='profile'){const p=cleanProfile(m.profile);undoPoint(s);s.profiles=s.profiles.filter(x=>x.id!==p.id);s.profiles.push(p);}
 else if(m.type==='importRuns'){addRuns(s,m.runs);}
 else if(m.type==='restore'){const incoming=validateBackup(m.backup);addRuns(s,Object.values(incoming.runs));s.files={...s.files,...incoming.files};undoPoint(s);s.modelAssignments=m.replaceSettings?incoming.modelAssignments:{...s.modelAssignments,...incoming.modelAssignments};if(m.replaceSettings){s.settings=incoming.settings;s.rates=incoming.rates;s.mappings=incoming.mappings;s.profiles=incoming.profiles;}s.sets=[...s.sets,...incoming.sets.filter(x=>!s.sets.some(y=>y.id===x.id))];s.budgets={...s.budgets,...incoming.budgets};if(m.backup.native){const n=m.backup.native;ingestNative(s,{files:[],nodes:Object.values(n.nodes||{}),runs:Object.values(n.pending||{}),saved:Object.values(n.saved||{}),prices:Object.values(n.prices||{}),menuPrices:Object.values(n.menuPrices||{}),batches:Object.values(n.batches||{}),modelShapes:n.modelShapes||[],accountPrices:Object.values(n.accountPrices||{})});}}
 else if(m.type==='undo'||m.type==='redo'){const from=m.type==='undo'?s.undo:s.redo,to=m.type==='undo'?s.redo:s.undo;if(from.length){to.push(undoSnapshot(s));if(to.length>20)to.splice(0,to.length-20);Object.assign(s,from.pop());}}
 else if(m.type==='set'){if(!Array.isArray(m.files))throw Error('Ожидается список файлов');s.sets.push({id:crypto.randomUUID(),name:text(m.name,60)||'Набор',files:m.files.filter(k=>typeof k==='string'&&s.files[k])});}
 else if(m.type==='budget'){
  if(!Array.isArray(m.files) || !m.files.length || m.files.some(k=>typeof k!=='string'||!Object.hasOwn(s.files,k)))
   throw Error('Выберите существующий проект.');
  const k=key(...new Set(m.files.slice().sort()));
  if(k.length>10000)throw Error('Слишком много проектов для общего бюджета.');
  if(Object.hasOwn(m,'expected') && m.expected!==(s.budgets[k]??null))
   throw Error('Бюджет изменён в другом окне. Сверьте значение перед повторным сохранением.');
  const amount=number(m.amount);
  if(m.amount!==null&&amount===null)throw Error('Некорректный бюджет');
  if(amount===null)delete s.budgets[k];
  else s.budgets[k]=Object.is(amount,-0)?0:amount;
 }
 else if(m.type==='bind'){
  const c=await context(m.tabId);if(!c||!s.files[m.fileKey])throw Error('Откройте файл Weavy в исходной вкладке');s.files[m.fileKey].url=c.url;await chrome.storage.session.set({['tab:'+m.tabId]:{...c,fileKey:m.fileKey}});
 }
 else if(m.type==='find')return locate(s,m);
 else if(m.type==='clearDiagnostics'){s.diagnostics=[];}
 else throw Error('Неизвестная команда');
 await write(s);return {ok:true};
}
async function locate(s,m){const run=s.runs[m.key];if(!run)throw Error('Запуск не найден');const f=s.files[fileKey(run)];if(!f?.url)throw Error('Нет подтверждённой ссылки на файл. Выберите его и нажмите «Связать с текущей страницей» в деталях.');const tabs=await chrome.tabs.query({url:'https://app.weavy.ai/*'});let tab=tabs.find(t=>safeUrl(t.url)===f.url);if(!tab){tab=await chrome.tabs.create({url:f.url});await chrome.storage.session.set({['pending:'+tab.id]:{nodeId:run.nodeId,nodeName:run.nodeName,fileUrl:f.url}});return {found:false,message:'Файл открыт. Проверю точный ID ноды после загрузки. Если она не отрисована, используйте поиск Weavy. Нода: '+(run.nodeName||'без имени')+' · '+(run.nodeId||'нет ID')};}await chrome.tabs.update(tab.id,{active:true});await chrome.windows.update(tab.windowId,{focused:true});try{return await chrome.tabs.sendMessage(tab.id,{type:'find',nodeId:run.nodeId,nodeName:run.nodeName,fileUrl:f.url});}catch{return {found:false,message:'Файл открыт. Обновите его страницу для подключения расширения.'};}}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(!m||typeof m.type!=='string')return;
 if(m.type==='changed'||m.type==='context')return;
 if(m.type==='open'&&fromWeavy(sender)){
  // Keep the open call in the original user-gesture turn.
  let p;
  try{p=chrome.sidePanel.open({tabId:sender.tab.id});}
  catch(e){reply({error:e.message||'Не удалось открыть панель'});return;}
  p.then(async()=>{const view=m.view==='settings'?'settings':'report';await chrome.storage.session.set({['view:'+sender.tab.id]:view,['scope:'+sender.tab.id]:'history'});chrome.runtime.sendMessage({type:'view',tabId:sender.tab.id,view,scope:'history'}).catch(()=>{});reply({ok:true});}).catch(e=>reply({error:e.message}));return true;
 }
 if(m.type==='pending'&&fromWeavy(sender)){
  // Serialize the take with locate(), other consumers and tab cleanup.
  const key='pending:'+sender.tab.id;
  queue=queue.then(async()=>{
   const entry=(await chrome.storage.session.get(key))[key];
   if(entry)await chrome.storage.session.remove(key);
   reply(entry||null);
  }).catch(e=>reply({error:e?.message||'Ошибка сессии'}));
  return true;
 }
 if(m.type==='position'&&fromWeavy(sender)){queue=queue.then(async()=>{const s=await read();s.settings=cleanSettings({...s.settings,position:m.position});await write(s);reply({ok:true});}).catch(e=>reply({error:e?.message||'Ошибка хранилища'}));return true;}
 if(m.type==='refreshFx'&&trusted(sender)){
  // Run external network fetch outside the storage queue so slow CBR responses never stall panel/capture traffic.
  const request=++fxRevision;
  explicitFx=request;
  fetchCbrUsd().then(quote=>{
   const writeQuote=queue.then(async()=>{
    const s=await read();
    if(request!==fxRevision)throw Error('Курс уже изменён. Проверьте текущее значение.');
    s.settings={...s.settings,rubPerUsd:quote.rate,fxMode:'auto',fxDate:quote.date,fxSource:quote.source};
    await write(s);return {ok:true};
   });
   queue=writeQuote.catch(()=>{});
   return writeQuote;
  }).finally(()=>{if(explicitFx===request)explicitFx=0;}).then(reply).catch(e=>reply({error:e?.message||'Ошибка обновления курса ЦБ'}));return true;
 }
 if(trusted(sender) && (['undo','redo','restore'].includes(m.type) ||
    m.type==='settings' && ['fxMode','rubPerUsd','fxDate'].some(k=>Object.hasOwn(m.settings??{},k))))fxRevision++;
 const receivedAt=Date.now();
 queue=queue.then(()=>route(m,sender,receivedAt)).then(reply).catch(e=>reply({error:e.message||'Ошибка хранилища'}));return true;
});
chrome.runtime.onInstalled.addListener(()=>chrome.sidePanel?.setPanelBehavior?.({openPanelOnActionClick:false})?.catch?.(()=>{}));
chrome.runtime.onStartup?.addListener?.(()=>chrome.sidePanel?.setPanelBehavior?.({openPanelOnActionClick:false})?.catch?.(()=>{}));
chrome.tabs.onRemoved.addListener(id=>{
 buckets.delete(id);
 queue=queue.then(async()=>{
  await chrome.storage.session.remove(['tab:'+id,'pending:'+id,'view:'+id,'scope:'+id]).catch(()=>{});
  if(await releaseTab(id)) chrome.runtime.sendMessage({type:'changed'}).catch(()=>{});
 }).catch(()=>{});
});

// This revision only orders requests in flight. The last attempt survives SW restarts.
let fxPending=false,fxLastAttempt=0,fxRevision=0,explicitFx=0;
async function maybeRefreshFx(){
 if(fxPending||explicitFx||Date.now()-fxLastAttempt<6*3600000)return;
 const request=fxRevision;
 fxPending=true;
 try{
  const stored=await chrome.storage?.session?.get?.('fxLastAttempt')?.catch?.(()=>null);
  const last=Math.max(fxLastAttempt,Number(stored?.fxLastAttempt)||0);
  if(Date.now()-last<6*3600000){fxLastAttempt=last;return;}
  if(request!==fxRevision)return;
  fxLastAttempt=Date.now();
  await chrome.storage?.session?.set?.({fxLastAttempt})?.catch?.(()=>{});
  const q=await fetchCbrUsd();
  queue=queue.then(async()=>{
   const current=await read();
   if(request!==fxRevision||current.settings.fxMode!=='auto')return;
   if(current.settings.rubPerUsd===q.rate&&current.settings.fxDate===q.date)return;
   current.settings={...current.settings,rubPerUsd:q.rate,fxDate:q.date,fxSource:q.source};
   await write(current);
  }).catch(()=>{});
  await queue;
 }catch{}finally{fxPending=false;}
}
