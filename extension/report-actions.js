import {SCOPES, attributionGroups} from './session.js';
import {spendLabel} from './pace-view.js';

const make = (tag, cls, label) => {
  const el=document.createElement(tag);
  el.className=cls;
  if (label!=null) el.textContent=label;
  return el;
};

const commands = [
  ['history','KeyH','Сохранённая история'],['session','KeyE','Новые запуски во всех вкладках'],
  ['tab','KeyW','Новые запуски в исходной вкладке'],['md','KeyM','Скачать смету Markdown'],
  ['csv','KeyX','Скачать смету CSV'],['json','KeyJ','Скачать смету JSON']
];

function action(id,label,callback) {
  const [,code,help] = commands.find(([key])=>key===id);
  const el=make('button','',label);
  el.type='button';
  el.dataset.reportAction=id;
  el.title=help+' ('+code.at(-1)+')';
  el.setAttribute('aria-keyshortcuts',code.at(-1));
  el.addEventListener('click',()=>callback(id));
  return el;
}

export function scopeBar(current,session,change) {
  const group=make('div','report-scope');
  group.setAttribute('role','group');
  group.setAttribute('aria-label','Период работы в выбранных проектах');
  for (const [id,label] of Object.entries(SCOPES)) {
    const button=action(id,label,change);
    button.setAttribute('aria-pressed',String(current===id));
    if (id==='tab' && !session?.current) {
      button.disabled=true;
      button.title='Откройте отчёт из вкладки Weavy';
    }
    button.addEventListener('keydown',e=>{
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.shiftKey) return;
      const list=[...group.querySelectorAll('button')].filter(b=>!b.disabled);
      const idx=list.indexOf(button);
      const next={ArrowLeft:(idx+list.length-1)%list.length,ArrowRight:(idx+1)%list.length,Home:0,End:list.length-1}[e.code||e.key];
      if (!Number.isInteger(next)) return;
      e.preventDefault();
      list[next].focus();
      list[next].click();
    });
    group.append(button);
  }
  return group;
}

export function sessionNote(scope,session) {
  if (scope==='history') return '';
  const tab=scope==='tab', since=tab?session?.tabSince:session?.since;
  const time=since?new Date(since).toLocaleString('ru-RU',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}):'';
  return [(tab?'Исходная вкладка':'Все вкладки')+(time?' с '+time:''),
    session?.partial?'Неполный учёт сессии':'только новые запуски'].join(' · ');
}

export function tabBreakdown(rows,session,files) {
  const groups=attributionGroups(rows,session);
  if (!groups.length) return null;
  const details=make('details','session-detail');
  details.append(make('summary','','Расход по проектам и вкладкам'));
  const open=new Set(session.open);
  for (const {fk,tabs,total} of groups) {
    const name=files[fk]?.name || 'Проект';
    details.append(make('strong','session-file',tabs.length>1 ? name+' · '+spendLabel(total) : name));
    for (const t of tabs) {
      const row=make('div','session-line');
      const status = t.ordinal===session.current?' · исходная':open.has(t.ordinal)?'':' · закрыта';
      row.append(make('span','','Вкладка '+t.ordinal+status), make('b','',spendLabel(t)));
      details.append(row);
    }
  }
  return details;
}

export function pitchBar(callback) {
  const box=make('div','pitch-bar');
  box.setAttribute('role','group');
  box.setAttribute('aria-label','Скачать смету по моделям для выбранного итога');
  const label=make('div','pitch-info');
  label.append(make('strong','','Смета по моделям'),make('span','','Без имён и ID'));
  box.append(label,action('md','Markdown',callback),action('csv','CSV',callback),action('json','JSON',callback));
  return box;
}

export function reportKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.isComposing ||
      e.defaultPrevented || e.getModifierState?.('AltGraph') ||
      e.target?.isContentEditable || e.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=combobox]') ||
      document.querySelector('dialog[open]')) return false;
  const id=commands.find(([,code])=>e.code===code)?.[0];
  const btn=id && document.querySelector('[data-report-action="'+id+'"]');
  if (!btn || btn.disabled || btn.closest('[hidden]')) return false;
  e.preventDefault();
  btn.click();
  return true;
}
