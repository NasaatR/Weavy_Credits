import {nativeProjection,richShape,endpointShape} from './native.js';
import {cleanProfile,adapt,safeUrl} from './core.js';
// Built locally by scripts/build.mjs. Never stores request headers or bodies.
if(!window.__WEAVY_CREDITS_OBSERVER_1__){
 window.__WEAVY_CREDITS_OBSERVER_1__=true;
 let profiles=[],pending=[],early=[],earlySize=0,ready=false,disposed=false;
 const readers=new Set();
 const MAX=32*1024*1024,CHANNEL='weavy-credits-observation-v1',decoder=new TextDecoder();
 function emit(v){if(disposed)return;if(!ready){pending.push(v);pending=pending.slice(-20);return;}window.postMessage({channel:CHANNEL,...v},location.origin);}
 const configure=e=>{if(e.source!==window||e.origin!==location.origin||e.data?.channel!=='weavy-credits-config-v1')return;profiles=(Array.isArray(e.data.profiles)?e.data.profiles:[]).slice(0,20).flatMap(p=>{try{return [cleanProfile(p)];}catch{return [];}});ready=true;for(const v of pending)emit(v);pending=[];for(const v of early)consume(...v);early=[];earlySize=0;};
 window.addEventListener('message',configure);
 const shape=richShape;
 function emitNative(native,transport,pageUrl){
  // Bound bridge messages by serialized bytes as well as row count. A nodeRun
  // can contain thousands of outputs and previously made a whole chunk vanish.
  let chunk={observedAt:native.observedAt},size=100,count=0;
  const flush=()=>{if(!count)return;emit({transport,signature:'native-data',native:chunk,pageUrl});chunk={observedAt:native.observedAt};size=100;count=0;};
  const append=(field,row,bytes=JSON.stringify(row).length)=>{if(count&&(size+bytes>500000||count>=300))flush();(chunk[field]??=[]).push(row);size+=bytes+2;count++;};
  for(const field of ['files','nodes','runs','saved','prices','menuPrices','batches','modelShapes','accountPrices'])for(const row of native[field]){
   const rowBytes=JSON.stringify(row).length;
   if(field==='runs'&&rowBytes>450000&&row.outputs?.length){
    let outputs=[],bytes=0,anonymousOffset=0;
    const fragment=()=>{
     append(field,{...row,outputs,anonymousOffset});
     for(const o of outputs)if(!o.id&&(!o.batchId||o.order==null))anonymousOffset++;
     outputs=[];bytes=0;
    };
    for(const output of row.outputs){
     const n=JSON.stringify(output).length+1;
     if(bytes+n>350000&&outputs.length)fragment();
     outputs.push(output);bytes+=n;
    }
    if(outputs.length)fragment();
   }else append(field,row,rowBytes);
  }
  flush();if(native.accountPrice)emit({transport,signature:'native-data',native:{accountPrice:native.accountPrice,observedAt:native.observedAt}});
 }
 function fingerprint(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(16);}
 function allowed(raw){try{const u=new URL(raw,location.href);return u.protocol==='https:'&&(u.hostname==='weavy.ai'||u.hostname.endsWith('.weavy.ai'))?u:null;}catch{return null;}}
 function emitProfile(body,profile,base){
  let runs=[],size=0;
  const flush=()=>{emit({...base,profileId:profile.id,runs});runs=[];size=0;};
  for(const run of adapt(body,profile)){
   const n=JSON.stringify(run).length+2;
   if(runs.length&&(runs.length>=300||size+n>450000))flush();
   runs.push(run);size+=n;
  }
  flush();
 }
 function consume(body,url,transport,method='UNKNOWN',pageUrl=safeUrl(location.href)){
  try{
   const u=allowed(url);
   if(disposed||!u||!body||typeof body!=='object')return;
   if(!ready){
    // Retain a bounded, detached early copy. No query strings or page-owned
    // mutable XHR objects live in the initial response queue.
    const raw=JSON.stringify(body);
    if(early.length<32&&earlySize+raw.length<=MAX){
     early.push([JSON.parse(raw),u.origin+u.pathname,transport,method,pageUrl]);earlySize+=raw.length;
    }
    return;
   }
   const native=nativeProjection(body);
   emitNative(native,transport,pageUrl);
   const endpoint=endpointShape(url,body,method),sh=shape(body);
   const signature=transport+':'+fingerprint(JSON.stringify(sh));
   const base={signature,transport,shape:sh,endpoint};
   let matched=false;
   for(const p of profiles)if(p.enabled&&p.origin===u.origin&&u.pathname.startsWith(p.pathPrefix)){
    emitProfile(body,p,base);matched=true;
   }
   if(!matched)emit({...base,runs:[]});
  }catch{/* Observations must never affect Weavy. */}
 }
 const cancel=reader=>{try{reader.cancel().catch(()=>{});}catch{}};
 async function inspect(response,method,pageUrl){
  let reader;
  try{
   if(disposed||!response.ok||!allowed(response.url)||!response.headers.get('content-type')?.toLowerCase().includes('json'))return;
   if(Number(response.headers.get('content-length'))>MAX)return;
   reader=response.clone().body?.getReader();
   if(!reader)return;
   readers.add(reader);
   let size=0;
   const chunks=[];
   for(;;){
    const part=await reader.read();if(part.done)break;
    size+=part.value.byteLength;
    // Do not await cancellation of one tee branch: it can block until
    // the host consumes the other branch.
    if(size>MAX||disposed){cancel(reader);return;}
    chunks.push(part.value);
   }
   if(disposed)return;
   const bytes=new Uint8Array(size);
   let offset=0;
   for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
   consume(JSON.parse(decoder.decode(bytes)),response.url,'fetch',method,pageUrl);
  }catch{}finally{
   if(reader){readers.delete(reader);try{reader.releaseLock();}catch{}}
  }
 }
 const originalFetch=window.fetch;
 function observeFetch(...args){
  const promise=Reflect.apply(originalFetch,this,args);
  try{
   const method=String(args[1]?.method||args[0]?.method||'GET').toUpperCase(),page=safeUrl(location.href);
   promise.then(r=>inspect(r,method,page),()=>{});
  }catch{}
  return promise;
 }
 window.fetch=observeFetch;
 const proto=XMLHttpRequest.prototype,open=proto.open,send=proto.send,urls=new WeakMap();
 function observeOpen(method,url,...rest){
  const result=Reflect.apply(open,this,[method,url,...rest]);
  try{urls.set(this,{url,method:String(method).toUpperCase()});}catch{}
  return result;
 }
 function loaded(){
  try{
   const meta=urls.get(this),url=this.responseURL||meta?.url;
   if(disposed||!meta||this.status<200||this.status>=300||!allowed(url))return;
   if(!this.getResponseHeader('content-type')?.toLowerCase().includes('json')||Number(this.getResponseHeader('content-length'))>MAX)return;
   const json=this.responseType==='json';
   const raw=json?JSON.stringify(this.response):!this.responseType||this.responseType==='text'?this.responseText:null;
   if(!raw||raw.length>MAX)return;
   consume(json?this.response:JSON.parse(raw),url,'xhr',meta.method,meta.pageUrl);
  }catch{}
 }
 function observeSend(...args){
  // Identical callback identity means a reused XHR has one listener, including
  // abort, timeout, network failure and synchronous send errors.
  try{
   const meta=urls.get(this);
   if(!disposed&&meta){meta.pageUrl=safeUrl(location.href);this.addEventListener('load',loaded);}
  }catch{/* An unavailable observation hook must not block the site's request. */}
  return Reflect.apply(send,this,args);
 }
 proto.open=observeOpen;proto.send=observeSend;
 window.addEventListener('pagehide',e=>{
  if(e?.persisted)return;
  disposed=true;
  window.removeEventListener?.('message',configure);
  for(const reader of readers)cancel(reader);
  readers.clear();pending=[];early=[];profiles=[];earlySize=0;
  if(window.fetch===observeFetch)window.fetch=originalFetch;
  if(proto.open===observeOpen)proto.open=open;
  if(proto.send===observeSend)proto.send=send;
 });
 emit({signature:'observer-started',transport:'lifecycle',shape:{observer:'ready'},runs:[]});
}
