import {budgetAlert} from './budget.js';
import {budgetLabel} from './pace-view.js';
import {APPEARANCE} from './appearance.js';
import {safeUrl} from './core.js';
import {fileSummary} from './summary.js';
import {formatCredits as fmt,paceHint} from './pace-view.js';
import {dockIcon} from './dock-icon.js';
import {previewPrice} from './credit-values.js';
import {attachDockDrag} from './dock-drag.js';
import {createCaptureGate} from './capture-gate.js';
import {ignoredKey} from './keyboard.js';
import APPEARANCE_CSS from './appearance.css';
import DOCK_CSS from './dock.css';

(()=>{
 let state,ctx,lastUrl='',host,root,dock,dragging,view,clearFind,findTimer;
 let loading=false,refreshQueued=false,deferredRender=false,stopped=false,suspended=false;
 let localPosition=null,positionAcknowledged=false,routeSequence=0,saveSequence=0;
 let timer,pendingTimer,pollTimer,resizeFrame,priceFrame,observer,noticeTimer;
 let scanNeeded=true,day=new Date().toDateString();
 const scheme=window.matchMedia?.('(prefers-color-scheme: light)');
 const badges=new Map(),invalidatedLabels=new WeakMap();

 const send=async message=>{
  if(stopped)return null;
  try{
   const r=await chrome.runtime.sendMessage(message);
   if(r?.error)throw Error(r.error);
   return r;
  }catch(e){
   if(/context invalidated/i.test(e?.message||''))dispose();
   else if(dock)dock.title='Расширение — '+e.message;
   return null;
  }
 };
 const capture=createCaptureGate(send);
 let captureChain=Promise.resolve(),inFlight=0,queuedSize=0;
 const onMessage=e=>{
  if(stopped||e.source!==window||e.origin!==location.origin||e.data?.channel!=='weavy-credits-observation-v1')return;
  const d=e.data;
  if(!['fetch','xhr','lifecycle'].includes(d.transport))return;
  const message={type:'capture',shape:d.shape,signature:d.signature,transport:d.transport,
   profileId:d.profileId,runs:d.runs,native:d.native,pageUrl:d.pageUrl,endpoint:d.endpoint};
  let size;
  try{size=JSON.stringify(message).length;}catch{return;}
  if(size>700000||inFlight>=2000||queuedSize+size>32*1024*1024){
   if(root)notice('Часть истории не поместилась в очередь. Откройте её повторно.');
   return;
  }
  inFlight++;queuedSize+=size;
  captureChain=captureChain.then(()=>capture(message)).catch(()=>null).finally(()=>{inFlight--;queuedSize-=size;});
 };
 window.addEventListener('message',onMessage);

 function button(name,title){
  const b=document.createElement('button');
  b.type='button';b.title=title;b.setAttribute('aria-label',title);
  b.append(dockIcon(name));
  b.addEventListener('click',e=>{
   if(dragging?.suppressClick){e.preventDefault();e.stopPropagation();return;}
   send({type:'open',view:name});
  });
  return b;
 }
 function savePosition(point){
  const seq=++saveSequence;
  localPosition=point;positionAcknowledged=false;
  if(state)state.settings.position=point;
  send({type:'position',position:point}).then(reply=>{
   if(seq===saveSequence)positionAcknowledged=!!reply;
  });
 }
 function onResize(){
  if(!dock||dragging.active||resizeFrame!=null)return;
  resizeFrame=requestAnimationFrame(()=>{resizeFrame=null;render();});
 }
 function mount(){
  if(stopped||!document.body)return;
  if(host){if(!host.isConnected)document.documentElement.append(host);return;}
  host=document.createElement('div');host.id='weavy-credits-extension';
  root=host.attachShadow({mode:'closed'});
  const style=document.createElement('style');style.textContent=APPEARANCE_CSS+DOCK_CSS;
  dock=document.createElement('div');dock.className='dock';dock.hidden=true;
  dock.setAttribute('role','region');dock.setAttribute('aria-label','Weavy Credits');
  root.append(style,dock);document.documentElement.append(host);

  const span=cls=>{const el=document.createElement('span');el.className=cls;return el;};
  const handle=span('dock-handle');handle.textContent='⠿';handle.tabIndex=0;
  handle.title='Перетащите панель или используйте стрелки. Shift — шаг 1 пиксель';
  handle.setAttribute('aria-label',handle.title);
  handle.addEventListener('keydown',e=>{
   const vector={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
   if(!vector||ignoredKey(e)||e.altKey||e.ctrlKey||e.metaKey||dragging.active)return;
   e.preventDefault();e.stopPropagation();
   const r=dock.getBoundingClientRect(),step=e.shiftKey?1:12;
   savePosition(place(r.left+vector[0]*step,r.top+vector[1]*step,r));
  });
  const stack=span('stack'),credits=span('value'),pace=span('pace-line');
  const prices=span('money-line'),usd=span('muted'),rub=span('muted');
  const budgetFlag=span('budget-flag');budgetFlag.hidden=true;
  prices.append(usd,rub);stack.append(credits,prices,pace);
  const report=button('report','Отчёт');report.dataset.wcrRole='primary';
  dock.append(handle,stack,budgetFlag,report,button('settings','Настройки'));
  view={credits,usd,rub,budgetFlag,pace,prices,stack};
  dragging=attachDockDrag({dock,viewport:()=>({width:innerWidth,height:innerHeight}),save:savePosition,
   onEnd:()=>{if(deferredRender){deferredRender=false;render();}}});
  window.addEventListener('resize',onResize);
 }

 function place(x,y,r){
  const point={x:Math.max(4,Math.min(innerWidth-r.width-4,x)),y:Math.max(4,Math.min(innerHeight-r.height-4,y))};
  dock.style.left=point.x+'px';dock.style.top=point.y+'px';
  return point;
 }
 function setText(node,text){
  if(node.textContent===text)return;
  const previous=node.textContent;
  node.textContent=text;
  if(previous&&node===view.credits&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
   node.animate?.([{opacity:.42,transform:'translateY(2px)'},{opacity:1,transform:'none'}],{duration:160,easing:'ease-out'});
 }
 function render(){
  if(stopped||suspended)return;
  mount();
  if(!dock||!state)return;
  if(dragging.active){deferredRender=true;return;}
  const s=state.settings;
  dock.hidden=!s.dock;
  if(!s.dock)return;
  const a=APPEARANCE.effective(s,!!scheme?.matches);
  APPEARANCE.apply(dock,a);host.style.setProperty('--accent',a.accentColor);
  host.style.setProperty('--wcr-bg',a.bgColor);host.style.setProperty('--wcr-on-bg',APPEARANCE.foreground(a.bgColor));
  const fk=ctx?.fileKey;
  const {sum,total,money,budget,pace}=ctx?.summary||fileSummary(state,fk);
  const label=sum.estimateCount?'Оценка ≈':'Факт';
  setText(view.credits,total===null?'Кредиты —':label+' '+fmt(total)+' кр.'+(sum.unknown?' + ?':''));
  view.credits.hidden=!s.showCredits;
  for(const [node,shown,n,suffix]of [[view.usd,s.showUsd,money.usd,'USD'],[view.rub,s.showRub,money.rub,'₽']]){
   node.hidden=!shown;setText(node,fmt(n)+' '+suffix);
  }
  view.prices.hidden=!s.showUsd&&!s.showRub;
  view.stack.hidden=!s.showCredits&&view.prices.hidden;
  view.pace.hidden=!s.showCredits||pace.daily===null;
  setText(view.pace,'≈ '+fmt(pace.daily)+' кр./дн. · 7 дн.'+(pace.runway!==null?' · запас ≈ '+fmt(pace.runway)+' дн.':''));
  const alert=budgetAlert(budget,sum,s.budgetAlertPercent);
  view.budgetFlag.hidden=!alert;
  if(alert){
   view.budgetFlag.dataset.level=alert.level;
   view.budgetFlag.setAttribute('role','status');
   view.budgetFlag.title=budgetLabel(alert);
   setText(view.budgetFlag,alert.reason==='safe'?'Лимит · '+fmt(alert.pct)+'%':budgetLabel(alert,true));
  }
  dock.title=fk?'Факт '+sum.actualCount+' · по тарифу '+sum.estimateCount+' · без цены '+sum.unknown+
   (budget!==null?' · бюджет '+fmt(budget)+' кр.':'')+'\n'+paceHint(pace)+'\nИстория частичная. Для диапазонов показана середина.':'Файл ещё не определён. Откройте отчёт.';
  // Preserve the saved scale, but fit both controls into this viewport.
  const scale=Math.min(s.panelScale,Math.max(.25,(innerWidth-8)/(90+2*a.dockButtonSize+2*a.dockBorderWidth)),
    Math.max(.25,(innerHeight-8)/(24+a.dockButtonSize+2*a.dockBorderWidth)));
  dock.style.transform='scale('+scale+')';dock.style.maxWidth=Math.max(1,(innerWidth-8)/scale)+'px';
  dock.style.maxHeight=Math.max(1,(innerHeight-8)/scale)+'px';
  const r=dock.getBoundingClientRect(),p=localPosition||s.position||{x:innerWidth-r.width-24,y:innerHeight-r.height-24};
  place(p.x,p.y,r);
 }
 async function route(force=false){
  if(stopped||suspended)return;
  const url=location.origin+location.pathname;
  if(url===lastUrl&&!force)return;
  const changed=url!==lastUrl;lastUrl=url;
  const sequence=++routeSequence;
  if(changed){ctx=null;clearFind?.();clearBadges();scanNeeded=true;render();}
  const found=await send({type:'route',url,title:document.title,compact:true});
  if(sequence!==routeSequence||url!==location.origin+location.pathname||stopped||suspended)return;
  ctx=found;if(!found)lastUrl='';
  render();
 }
 async function refresh(){
  if(stopped||suspended)return;
  if(loading){refreshQueued=true;return;}
  loading=true;
  const accept=positionAcknowledged,seq=saveSequence;
  try{
   const r=await send({type:'hello',compact:true});
   if(r&&!stopped&&!suspended){
    state=r;
    if(accept&&positionAcknowledged&&seq===saveSequence&&!dragging?.active)localPosition=null;
    window.postMessage({channel:'weavy-credits-config-v1',profiles:r.profiles},location.origin);
    await route(true);
    watchPrices();
   }
  }finally{loading=false;if(refreshQueued){refreshQueued=false;refresh();}}
 }
 function onRuntime(m,sender,reply){
  if(stopped||suspended)return;
  if(m?.type==='changed'){clearTimeout(timer);timer=setTimeout(refresh,150);}
  if(m?.type==='find')reply(findNode(m));
 }
 chrome.runtime.onMessage.addListener(onRuntime);
 function notice(message){
  if(!root)return;
  clearTimeout(noticeTimer);
  root.querySelector('.notice')?.remove();
  const el=document.createElement('div');
  el.className='notice';el.setAttribute('role','status');
  el.textContent=message;root.append(el);
  noticeTimer=setTimeout(()=>el.remove(),12000);
 }
 function findNode(m){mount();if(safeUrl(location.href)!==m.fileUrl)return {found:false,message:'Открыт другой файл; навигация остановлена.'};const name=m.nodeName||'Без имени';if(!m.nodeId){const message='ID ноды отсутствует. Ориентир: '+name;notice(message);return {found:false,message};}
 // Best-effort DOM fallback. No React internals or guessed canvas API.
 const esc=CSS.escape(m.nodeId),el=document.querySelector('[data-node-id="'+esc+'"], .react-flow__node[data-id="'+esc+'"]');
 if(!el){const message='Точная нода не отрисована или удалена. Поиск/масштабирование canvas пока не подтверждены. '+name+' · ID: '+m.nodeId;notice(message);return {found:false,message};}
 const r=el.getBoundingClientRect();if(r.width<=0||r.height<=0||r.right<0||r.bottom<0||r.left>innerWidth||r.top>innerHeight){const message='Нода есть в DOM, но находится за экраном. Используйте поиск Weavy: '+name+' · '+m.nodeId;notice(message);return {found:false,message};}
 clearFind?.();const glow=document.createElement('div');glow.className='highlight';root.append(glow);let frame;const stop=()=>{clearTimeout(findTimer);cancelAnimationFrame(frame);glow.remove();if(clearFind===stop)clearFind=null;};clearFind=stop;const track=()=>{if(!el.isConnected){stop();return;}const r=el.getBoundingClientRect();glow.style.left=Math.max(3,r.left-7)+'px';glow.style.top=Math.max(3,r.top-7)+'px';glow.style.width=Math.max(0,Math.min(innerWidth-3,r.right+7)-Math.max(3,r.left-7))+'px';glow.style.height=Math.max(0,Math.min(innerHeight-3,r.bottom+7)-Math.max(3,r.top-7))+'px';frame=requestAnimationFrame(track);};track();findTimer=setTimeout(stop,8000);return {found:true,message:'Подсвечен элемент с точным ID '+m.nodeId+'. Центрирование canvas пока недоступно.'};
 }
 function clearBadges(){
  for(const badge of badges.values())badge.remove();
  badges.clear();
 }
 function prices(){
  if(stopped||suspended||document.hidden)return;
  if(!state?.settings.showPreview){clearBadges();return;}
  if(observer&&!scanNeeded)return;
  scanNeeded=false;
  for(const [b,badge] of badges){
   if(!b.isConnected||!badge.isConnected||badge.previousElementSibling!==b||badge.dataset.signature!==b.getAttribute('aria-label')){
    badge.remove();badges.delete(b);
   }
  }
  for(const b of document.querySelectorAll('button[aria-label]')){
   if(badges.has(b))continue;
   const label=b.getAttribute('aria-label')||'';
   if(invalidatedLabels.get(b)===label)continue;
   const amount=previewPrice(label);
   if(amount===null)continue;
   const badge=document.createElement('span');
   badge.textContent=' ≈ '+fmt(amount)+' кр.';
   badge.title='Предварительная цена из подписи Weavy. Списание не подтверждено.';
   badge.dataset.signature=label;
   const a=APPEARANCE.effective(state.settings,!!scheme?.matches);
   badge.style.cssText='all:initial;display:inline-block;font:12px system-ui;margin:0 5px;padding:2px 6px;pointer-events:none;border-radius:5px';
   badge.style.color=APPEARANCE.foreground(a.bgColor);badge.style.background=a.bgColor;
   b.after(badge);badges.set(b,badge);
  }
 }
 function watchPrices(){
  observer?.disconnect();observer=null;clearBadges();
  if(stopped||suspended||document.hidden||!state?.settings.showPreview)return;
  if(typeof MutationObserver!=='undefined'){
   observer=new MutationObserver(records=>{
    // Ignore our own spans and unrelated canvas attribute churn.
    const relevant=records.some(r=>r.type==='attributes'?r.target.localName==='button':
     [...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&
      (n.matches?.('button[aria-label]')||n.querySelector?.('button[aria-label]'))));
    if(!relevant||stopped||suspended)return;
    scanNeeded=true;
    if(priceFrame==null)priceFrame=requestAnimationFrame(()=>{priceFrame=null;prices();});
   });
   observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label']});
  }
  scanNeeded=true;prices();
 }
 function invalidatePrices(e){
  if(e?.target===host||!state?.settings.showPreview)return;
  for(const [b,badge]of badges)invalidatedLabels.set(b,badge.dataset.signature);
  clearBadges();
 }
 function onVisibilityChange(){
  if(stopped||suspended)return;
  if(document.hidden){observer?.disconnect();observer=null;return;}
  route();watchPrices();
 }
 function onTheme(){
  if(state?.settings.theme==='system'){render();watchPrices();}
 }
 const stopPolling=()=>{
  if(pollTimer!=null){clearInterval(pollTimer);pollTimer=null;}
 };
 function startPolling(){
  stopPolling();
  if(stopped||suspended)return;
  pollTimer=setInterval(()=>{
   if(stopped||suspended||document.hidden)return;
   if(host&&!host.isConnected)mount();
   const today=new Date().toDateString();
   route(day!==today);day=today;
   prices();
  },1000);
 }
 function pause(){
  suspended=true;routeSequence++;
  dragging?.discard();
  clearFind?.();clearTimeout(timer);clearTimeout(pendingTimer);clearTimeout(noticeTimer);
  root?.querySelector('.notice')?.remove();
  stopPolling();observer?.disconnect();observer=null;clearBadges();
  for(const frame of [resizeFrame,priceFrame])if(frame!=null)cancelAnimationFrame(frame);
  resizeFrame=priceFrame=null;
 }
 function dispose(){
  if(stopped)return;
  stopped=true;pause();
  dragging?.destroy?.();
  for(const type of ['input','change','pointerdown'])document.removeEventListener(type,invalidatePrices,true);
  document.removeEventListener('visibilitychange',onVisibilityChange);
  document.removeEventListener('DOMContentLoaded',start);
  window.removeEventListener('resize',onResize);
  window.removeEventListener('message',onMessage);
  window.removeEventListener('pagehide',onHide);window.removeEventListener('pageshow',onShow);
  scheme?.removeEventListener?.('change',onTheme);
  try{chrome.runtime.onMessage.removeListener?.(onRuntime);}catch{}
  host?.remove();
 }
 function onHide(e){if(e?.persisted)pause();else dispose();}
 function onShow(e){if(e?.persisted&&!stopped){suspended=false;refresh();startPolling();}}
 async function start(){
  mount();await refresh();
  if(stopped||suspended)return;
  const pending=await send({type:'pending'});
  if(stopped||suspended)return;
  if(pending)pendingTimer=setTimeout(()=>findNode(pending),1200);
  startPolling();
 }
 for(const type of ['input','change','pointerdown'])document.addEventListener(type,invalidatePrices,true);
 document.addEventListener('visibilitychange',onVisibilityChange);
 scheme?.addEventListener?.('change',onTheme);
 window.addEventListener('pagehide',onHide);window.addEventListener('pageshow',onShow);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
