// Test-only adapter for headless shells without chrome-extension:// support.
// Routed entirely in memory by qa-browser.py. Never bundled or shipped.
const app = location.pathname === '/demo';
const host = location.pathname === '/qa-host';
const channel = new BroadcastChannel('synthetic-weavy-credits');
const handlers = new Set(), waiting = new Map(), storage = {};
const sender = {id:'fixture', url:app ? location.href : 'chrome-extension://fixture'+location.pathname,
                ...(app ? {tab:{id:location.search==='?second'?6:5}} : {})};
const dispatch = (msg, from, done) => {
  for(const f of handlers) if(f(msg,from,done)===true)return;
  done(null);
};
channel.onmessage = ({data})=>{
  if(data.kind==='rpc'&&host)dispatch(data.msg,data.sender,value=>channel.postMessage({id:data.id,kind:'reply',value}));
  if(data.kind==='reply'&&waiting.has(data.id)){waiting.get(data.id)(data.value);waiting.delete(data.id);}
  if(data.kind==='push'&&!host)dispatch(data.msg,{},()=>{});
};
globalThis.chrome??={};
Object.assign(globalThis.chrome,{
 runtime:{
  id:'fixture',getURL:path=>'chrome-extension://fixture/'+path,
  sendMessage:msg=>new Promise(resolve=>{
    if(host){channel.postMessage({kind:'push',msg});resolve();return;}
    const id=crypto.randomUUID();
    waiting.set(id,resolve);channel.postMessage({id,kind:'rpc',msg,sender});
  }),
  onMessage:{addListener:fn=>handlers.add(fn),removeListener:fn=>handlers.delete(fn)},
  onInstalled:{addListener(){}}
 },
 storage:{session:{get:async k=>({[k]:storage[k]}),set:async o=>Object.assign(storage,o),remove:async k=>delete storage[k]}},
 tabs:{onRemoved:{addListener(){}},query:async()=>[{id:5,url:'https://app.weavy.ai/demo'}],sendMessage:async()=>{}},
 sidePanel:{setOptions:async()=>{}}
});
if(host){
 await import('/worker.js');
 document.title='Ready';
}else if(app){
 await import('/observer.js');
 await import('/content.js');
}
