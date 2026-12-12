import {sliderWithInput} from './controls.js';
import {DEFAULTS} from './core.js';
import {copySettingsControl,openSettingsSnapshotDialog} from './settings-snapshot.js';

function download(name, text) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  link.download=name;
  try { link.click(); } finally { setTimeout(()=>URL.revokeObjectURL(link.href),10000); }
}

export function openQuickSettings({trigger,getSettings,save}) {
  if(document.querySelector('dialog[open]')) return;
  const dialog=document.createElement('dialog');
  dialog.className='quick-dialog';
  dialog.setAttribute('aria-labelledby','quick-title');
  const h=document.createElement('h2');
  h.id='quick-title';
  h.textContent='Виджет Weavy';
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.textContent='Двойной клик по шкале сбрасывает масштаб.';
  const close=document.createElement('button');
  close.type='button';
  close.textContent='Готово';
  close.onclick=()=>dialog.close();
  const paste=document.createElement('button');
  paste.type='button';
  paste.textContent='Вставить / импорт';
  let revision=0, pending=false;
  async function commit(panelScale) {
    const current=++revision;
    pending=paste.disabled=true;
    status.textContent='Сохранение…';
    try {
      await save({panelScale});
      if(revision!==current)return;
      pending=false;
      status.textContent='Масштаб сохранён';
    } catch (e) {
      if(revision===current)status.textContent='Не сохранено — '+e.message;
    } finally { if(revision===current)paste.disabled=false; }
  }
  const scale=sliderWithInput({name:'panelScale',label:'Масштаб виджета',unit:'×',
    value:getSettings().panelScale, min:.25, railMin:.6,railMax:1.5,step:.05,
    getDefault:()=>getSettings().userDefaults?.general?.panelScale??DEFAULTS.panelScale,
    onCommit:commit,onReset:commit});
  const copy=copySettingsControl({download,
    getSettings:()=>({...getSettings(),panelScale:scale.getValue()}),
    getStatus:()=>pending || scale.getValue()!==getSettings().panelScale?'pending':'saved'});
  paste.onclick=()=>{
    const base=getSettings();
    openSettingsSnapshotDialog({triggerBtn:paste,currentSettings:base,download,
      onApply:async parsed=>{
        const patch={...parsed.general,...(parsed.appearance?{appearance:parsed.appearance}:{})};
        for(const k of Object.keys(patch)) {
          if(JSON.stringify(base[k])!==JSON.stringify(getSettings()[k]))throw Error('Настройки изменились. Проверьте снимок заново.');
        }
        await save(patch,Object.fromEntries(Object.keys(patch).map(k=>[k,base[k]])));
        scale.setValue(getSettings().panelScale,{skipTextIfFocused:false});
        pending=false;
        status.textContent='Снимок применён';
      }
    });
  };
  const buttons=document.createElement('div');
  buttons.className='actions';
  buttons.append(copy.button,paste);
  dialog.append(h,scale.el,status,buttons,copy.status,close);
  dialog.addEventListener('close',()=>{dialog.remove();trigger.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);
  dialog.showModal();
  scale.input.focus();
  scale.input.select();
}
