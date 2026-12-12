import {applyPageAppearance} from './appearance-ui.js';
import {APPEARANCE} from './appearance.js';
import {VERSION} from './version.js';
import {safeUrl} from './core.js';
import {formatCredits as fmt,spendLabel,paceView,paceHint} from './pace-view.js';

const $ = id=>document.getElementById(id);
const names = {dark:'Тёмная', light:'Светлая', system:'Системная'};
let tab, chosen, data, seq=0, timer;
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
  $('version').textContent='Локально · '+VERSION;
  $('files').replaceChildren(...(active?[]:[new Option(files.length?'Выберите файл…':'Нет загруженных файлов','')]),
    ...files.map(f=>new Option((f.id===active?'Сейчас · ':'')+f.name+' · '+f.workspace,f.id)));
  $('files').value=fk||'';
  $('files').title=fk?title():'Файл Weavy';
  $('files').disabled=!files.length;
  for(const id of ['theme','dock','report','settings'])$(id).disabled=false;
  $('dock').setAttribute('aria-pressed',String(settings.dock));
  $('copy').disabled=!fk||!sum.total;
  $('empty').hidden=!!fk && !!sum.total;
  $('metrics').hidden=!$('empty').hidden;
  $('empty').textContent=!files.length||fk?'Откройте сохранённую историю проекта в Weavy. Для расчёта не нужно запускать генерацию.':'Выберите файл из сохранённой истории или откройте проект в Weavy.';
  if($('metrics').hidden)return;
  $('basis').textContent=(sum.estimateCount?'Оценка расхода':sum.actualCount?'Списания с учётом возвратов':'Расход неизвестен')+' · вся история файла';
  const unit=document.createElement('small');unit.textContent=' кр.';
  $('amount').replaceChildren((sum.estimateCount?'≈ ':'')+fmt(total),unit);
  $('currency').textContent=[money.usd!=null&&fmt(money.usd)+' USD',money.rub!=null&&fmt(money.rub)+' RUB'].filter(Boolean).join('   /   ');
  $('coverage').textContent='Факт '+sum.actualCount+' · оценка '+sum.estimateCount+' · без цены '+sum.unknown+' · история частичная';
  $('budget').hidden=budget===null||total===null;
  if(!$('budget').hidden){
    const percent=budget>0?total/budget*100:total>0?100:0;
    $('limit').textContent='Бюджет '+fmt(budget)+' кр.';
    $('percent').textContent=total>budget?'Превышен':pace.risk==='range'?'Есть риск':fmt(percent)+'%';
    $('budget').querySelector('i').style.width=Math.min(100,percent)+'%';
  }
  $('today').textContent=spendLabel(pace.today);
  $('week').textContent=spendLabel(pace.week);
  const expanded=$('pace').querySelector('details')?.open;
  $('pace').replaceChildren(paceView(pace));
  if(expanded)$('pace').querySelector('details').open=true;
}
async function refresh(){
  const request=++seq;
  const result=await rpc({type:'quick',url:safeUrl(tab?.url),tabId:tab?.id,fileKey:chosen});
  if(request!==seq)return;
  data=result;
  draw();
}
async function settings(patch){
  await rpc({type:'settings',settings:patch});
  await refresh();
}
function full(view){
  const search=new URLSearchParams({view});
  if(tab?.id&&safeUrl(tab.url))search.set('tab',tab.id);
  if(data?.fk)search.set('file',data.fk);
  return chrome.tabs.create({url:chrome.runtime.getURL('panel.html?'+search)});
}
$('report').onclick=async()=>{
  try{
    if(!tab?.id||!data?.active||data.fk!==data.active||!data.settings.autoFollow)return await full('report');
    // Keep sidePanel.open in the synchronous click stack.
    const opened=chrome.sidePanel.open({tabId:tab.id});
    const view={type:'view',view:'report',tabId:tab.id};
    await chrome.storage.session.set({['view:'+tab.id]:'report'});
    await opened;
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
  $('status').textContent='';$('fallback').hidden=true;
  refresh().catch(showError);
};
$('copy').onclick=async()=>{
  const {pace,sum}=data;
  const text=[title(),spendLabel(pace.all),'Сегодня — '+spendLabel(pace.today),'За 7 дней — '+spendLabel(pace.week),
    pace.daily===null?'Темп неизвестен':'Темп ≈ '+fmt(pace.daily)+' кр./дн.',paceHint(pace),'Частичная история. Без цены — '+sum.unknown+'.'].join('\n');
  try{await navigator.clipboard.writeText(text);$('status').textContent='Сводка скопирована';$('fallback').hidden=true;}
  catch{$('fallback').hidden=false;$('fallback').value=text;$('fallback').select();$('status').textContent='Нажмите Ctrl+C для копирования';}
};
document.addEventListener('keydown',e=>{
  if(e.repeat||e.isComposing||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||
    e.target.closest('input,textarea,select,[contenteditable=true]'))return;
  const action={KeyC:'copy',KeyR:'report',KeyS:'settings',KeyD:'dock',KeyT:'theme'}[e.code];
  if(action){e.preventDefault();$(action).click();}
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
  seq++;clearTimeout(timer);preference.removeEventListener('change',applyTheme);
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
