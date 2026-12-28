import {budgetAlert} from './budget.js';
import {budgetLabel} from './pace-view.js';
import {applyPageAppearance} from './appearance-ui.js';
import {APPEARANCE} from './appearance.js';
import {scopeBar,pitchBar,sessionNote,reportKey} from './report-actions.js';
import {downloadPitch} from './pitch.js';
import {openQuickSettings} from './quick-settings.js';
import {blocksShortcut} from './keyboard.js';
import {showCopied} from './controls.js';
import {VERSION} from './version.js';
import {safeUrl} from './core.js';
import {formatCredits as fmt,spendLabel,paceView,paceHint} from './pace-view.js';

const $ = id=>document.getElementById(id);
const names = {dark:'Тёмная', light:'Светлая', system:'Системная'};
const POPUP_W = 374, POPUP_H = 600;
let tab, chosen, data, seq=0, timer, scope='history', switching=false;
let boundsTimer=null, settleTimer=null, closed=false;
let copying=false, copyRevision=0;
function clearCopy() {
  copyRevision++;
  $('copy').querySelector('.copy-check')?.remove();
  $('copy-status').textContent='';
  $('fallback').hidden=true;
  $('fallback').value='';
}
function syncPopupBounds() {
  const rootStyle=document.documentElement?.style;
  if(!rootStyle)return;
  const w=Number(globalThis.innerWidth)||0,h=Number(globalThis.innerHeight)||0;
  if(w>=240&&w<POPUP_W)rootStyle.setProperty('--popup-w',w+'px');
  else if(w>=POPUP_W)rootStyle.removeProperty('--popup-w');
  if(h>=POPUP_H){
    rootStyle.removeProperty('--popup-h');
  }else if(h>=200){
    rootStyle.removeProperty('--popup-h');
    const naturalH=Math.max(
      document.documentElement?.scrollHeight||0,
      document.body?.scrollHeight||0
    );
    if(naturalH>h)rootStyle.setProperty('--popup-h',h+'px');
  }
}
const isExtPopup=globalThis.location?.protocol==='chrome-extension:';
if(!isExtPopup)syncPopupBounds();
else boundsTimer=setTimeout(()=>{boundsTimer=null;if(!closed)syncPopupBounds();},160);
const onWinResize=()=>{if(closed||isExtPopup&&boundsTimer!==null)return;syncPopupBounds();};
const schedulePopupBounds=()=>{
  if(closed)return;
  if(!isExtPopup){syncPopupBounds();return;}
  if(boundsTimer!==null)return;
  clearTimeout(settleTimer);
  settleTimer=setTimeout(()=>{settleTimer=null;if(!closed)syncPopupBounds();},160);
};
globalThis.addEventListener?.('resize',onWinResize);
const mainEl=document.querySelector('main');
mainEl?.addEventListener('toggle',schedulePopupBounds,true);
function selectScope(next) {
  if(scope===next) return;
  scope=next;
  document.querySelector('[data-report-action="'+scope+'"]')?.focus({preventScroll:true});
  $('status').textContent='';
  refresh(true).catch(showError);
}
async function exportPitch(format) {
  const snapshot=data;
  if(switching || !snapshot?.sum.total) return;
  try {
    const pitch=await rpc({type:'pitch',tabId:tab?.id,scope:snapshot.scope,fileKey:snapshot.fk,updatedAt:snapshot.updatedAt});
    if(switching || scope!==snapshot.scope || data.fk!==snapshot.fk || data.updatedAt!==snapshot.updatedAt) return;
    downloadPitch(pitch,format);
    $('status').textContent='Смета '+(format==='md'?'Markdown':format.toUpperCase())+' · '+pitch.models.length+' мод.';
  } catch(e) { showError(e); }
}
const preference=matchMedia('(prefers-color-scheme: light)');
const applyTheme=()=>{
  if (!data) return;
  applyPageAppearance(data.settings);
  $('theme').textContent=names[data.settings.theme];
  $('theme').setAttribute('aria-label','Тема — '+names[data.settings.theme]+'. Переключить');
};
const rpc=async message=>{
  const result=await chrome.runtime.sendMessage(message);
  if(!result || result.error)throw Error(result?.error||'Обновите расширение');
  return result;
};
const showError=err=>{$('status').textContent=err.message;};
const title=()=>data.files.find(f=>f.id===data.fk)?.name||'Файл Weavy';
function draw() {
  const {files,fk,active,settings,sum,total,money,budget,pace}=data;
  applyTheme();
  $('title').textContent=settings.title;
  $('version').textContent='v'+VERSION;
  const action=document.activeElement?.dataset?.reportAction;
  $('scopes').replaceChildren(...(fk?[scopeBar(scope,data.session,selectScope)]:[]));
  if(action)document.querySelector('[data-report-action="'+action+'"]')?.focus({preventScroll:true});
  $('quick-settings').disabled=false;
  $('pitch').hidden=!fk||!sum.total;
  $('files').replaceChildren(...(active?[]:[new Option(files.length?'Выберите файл…':'Нет загруженных файлов','')]),
    ...files.map(f=>new Option((f.id===active?'Сейчас · ':'')+f.name+' · '+f.workspace,f.id)));
  $('files').value=fk||'';
  $('files').title=fk?title():'Файл Weavy';
  $('files').disabled=!files.length;
  for(const id of ['theme','dock','report','settings'])$(id).disabled=false;
  $('dock').setAttribute('aria-pressed',String(settings.dock));
  $('copy').disabled=copying||!fk||!sum.total;
  $('empty').hidden=!!fk && !!sum.total;
  $('metrics').hidden=!$('empty').hidden;
  $('empty').textContent=!files.length||fk?'Откройте сохранённую историю проекта в Weavy. Для расчёта не нужно запускать генерацию.':'Выберите файл из сохранённой истории или откройте проект в Weavy.';
  const history=scope==='history';
  document.querySelector('.periods').hidden=!history;
  if(!history && fk && !sum.total)$('empty').textContent=sessionNote(scope,data.session)+'. Пока нет новых запусков с датой. Импорт и старая история не учитываются.';
  if($('metrics').hidden){schedulePopupBounds();return;}
  $('basis').textContent=(sum.estimateCount?'Оценка расхода':sum.actualCount?'Списания с учётом возвратов':'Расход неизвестен')+' · '+(history?'вся история файла':sessionNote(scope,data.session));
  const unit=document.createElement('small');unit.textContent=' кр.';
  $('amount').replaceChildren((sum.estimateCount?'≈ ':'')+fmt(total),unit);
  $('currency').replaceChildren(...['usd','rub'].filter(k=>money[k]!=null).map(k=>{
    const span=document.createElement('span');
    span.textContent=fmt(money[k])+(k==='rub'?' ₽':' USD');
    return span;
  }));
  $('coverage').textContent='Факт '+sum.actualCount+' · оценка '+sum.estimateCount+' · без цены '+sum.unknown+' · история частичная';
  const alert=budgetAlert(budget,sum,settings.budgetAlertPercent);
  $('budget').hidden=!alert;
  if(alert){
    $('budget').dataset.level=alert.level;
    $('budget').setAttribute('role','status');
    $('limit').textContent='Лимит '+fmt(budget)+' кр.';
    $('percent').textContent=budgetLabel(alert,true);
    const rail=$('budget').querySelector('.rail');
    rail.hidden=alert.fill===null;
    rail.querySelector('i').style.width=(alert.fill??0)+'%';
  }
  $('today').textContent=spendLabel(pace.today);
  $('week').textContent=spendLabel(pace.week);
  const expanded=$('pace').querySelector('details')?.open;
  const day=document.activeElement?.closest?.('.day-column');
  const index=day?[...document.querySelectorAll('.day-column')].indexOf(day):-1;
  $('pace').replaceChildren(paceView(pace,data.trend,settings.budgetAlertPercent));
  if(action?.startsWith('trend'))$('pace').querySelector('[data-report-action="'+action+'"]')?.focus({preventScroll:true});
  if(index>=0)document.querySelectorAll('.day-column')[index]?.focus({preventScroll:true});
  if(expanded)$('pace').querySelector('details').open=true;
  schedulePopupBounds();
}
async function refresh(switchFile=false){
  const request=++seq;
  if(switchFile) {
    clearCopy();
    switching=true;
    $('metrics').setAttribute('aria-busy','true');
    for(const id of ['copy','report']) $(id).disabled=true;
  }
  try {
    const result=await rpc({type:'quick',url:safeUrl(tab?.url),tabId:tab?.id,fileKey:chosen,scope});
    if(request!==seq)return;
    if(data && data.fk!==result.fk){clearCopy();$('status').textContent='';}
    data=result;
    draw();
  } catch(e) {
    if(request!==seq)return;
    if(data){scope=data.scope;chosen=data.fk;draw();}
    throw e;
  } finally {
    if(request===seq){switching=false;$('metrics').removeAttribute('aria-busy');}
  }
}
async function settings(patch,expected){
  await rpc({type:'settings',settings:patch,expected});
  await refresh();
}
function full(view){
  const search=new URLSearchParams({view,scope:data?.scope||scope});
  if(tab?.id&&safeUrl(tab.url))search.set('tab',tab.id);
  if(data?.fk)search.set('file',data.fk);
  return chrome.tabs.create({url:chrome.runtime.getURL('panel.html?'+search)});
}
$('report').onclick=async()=>{
  if(!tab?.id||!data?.active||data.fk!==data.active||!data.settings.autoFollow){
    return full('report').catch(showError);
  }
  try{
    // Keep sidePanel.open in the synchronous click stack.
    const view={type:'view',view:'report',tabId:tab.id,scope:data.scope};
    await Promise.all([
      chrome.sidePanel.open({tabId:tab.id}),
      chrome.storage.session.set({['view:'+tab.id]:'report',['scope:'+tab.id]:data.scope})
    ]);
    await chrome.runtime.sendMessage(view).catch(()=>{});
  }catch{await full('report').catch(showError);}
};
$('settings').onclick=()=>full('settings').catch(showError);
$('theme').onclick=()=>{
  const theme=({dark:'light',light:'system',system:'dark'})[data.settings.theme];
  settings({theme,appearance:{...data.settings.appearance,...APPEARANCE.themeDefaults(theme)}}).catch(showError);
};
$('dock').onclick=()=>settings({dock:!data.settings.dock}).catch(showError);
$('files').onchange=()=>{
  chosen=$('files').value||undefined;
  $('status').textContent='';
  refresh(true).catch(showError);
};
$('copy').onclick=async()=>{
  if(copying||switching||!data?.fk||!data.sum.total)return;
  const {pace,sum}=data;
  const text=scope!=='history'?[sessionNote(scope,data.session),spendLabel(pace.all),'Без цены — '+sum.unknown].join('\n'):[title(),spendLabel(pace.all),'Сегодня — '+spendLabel(pace.today),'За 7 дней — '+spendLabel(pace.week),
    pace.daily===null?'Темп неизвестен':'Темп ≈ '+fmt(pace.daily)+' кр./дн.',paceHint(pace),'Частичная история. Без цены — '+sum.unknown+'.'].join('\n');
  clearCopy();
  const request=copyRevision;
  copying=true;
  $('copy').disabled=true;
  $('copy').setAttribute('aria-busy','true');
  $('status').textContent='';
  try{
    await navigator.clipboard.writeText(text);
    if(closed||request!==copyRevision)return;
    $('copy-status').textContent='Сводка скопирована';
    showCopied($('copy'));
  }catch{
    if(closed||request!==copyRevision)return;
    $('fallback').hidden=false;$('fallback').value=text;
    $('fallback').focus();$('fallback').select();
    $('status').textContent='Нажмите Ctrl+C для копирования';
  }finally{
    copying=false;
    $('copy').removeAttribute('aria-busy');
    $('copy').disabled=switching||!data.fk||!data.sum.total;
  }
};
$('pitch').append(pitchBar(exportPitch));
$('quick-settings').onclick=()=>openQuickSettings({trigger:$('quick-settings'),getSettings:()=>data.settings,save:settings});
document.addEventListener('keydown',e=>{
  if(closed||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||reportKey(e)||blocksShortcut(e))return;
  const action={KeyC:'copy',KeyR:'report',KeyS:'settings',KeyD:'dock',KeyT:'theme',KeyP:'quick-settings'}[e.code];
  if(action&&!$(action).disabled){e.preventDefault();$(action).click();}
});
const changed=m=>{
  if(m.type==='changed'||m.type==='context'&&m.tabId===tab?.id){
    clearTimeout(timer);
    timer=setTimeout(()=>refresh().catch(showError),160);
  }
};
preference.addEventListener('change',applyTheme);
chrome.runtime.onMessage.addListener(changed);
window.addEventListener('pagehide',()=>{
  closed=true;seq++;clearTimeout(timer);clearTimeout(boundsTimer);boundsTimer=null;
  clearTimeout(settleTimer);settleTimer=null;
  globalThis.removeEventListener?.('resize',onWinResize);
  mainEl?.removeEventListener('toggle',schedulePopupBounds,true);
  preference.removeEventListener('change',applyTheme);
  chrome.runtime.onMessage.removeListener(changed);
},{once:true});
try{
  [tab]=await chrome.tabs.query({currentWindow:true,active:true});
  await refresh();
}catch(error){
  $('files').replaceChildren(new Option('История недоступна',''));
  $('settings').disabled=false;
  showError(error);
}
