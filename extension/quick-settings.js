import {sliderWithInput} from './controls.js';
import {DEFAULTS} from './core.js';
import {copySettingsControl,openSettingsSnapshotDialog} from './settings-snapshot.js';
import {tr,settingsLanguage,setSettingsLanguage,languagePicker} from './settings-language.js';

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
  function render() {
    dialog.lang = settingsLanguage();
    const header = document.createElement('div');
    header.className='dialoghead';
    const h=document.createElement('h2');
    h.id='quick-title';
    h.textContent=tr('Быстрые настройки','Quick settings');
    const status=document.createElement('p');
    status.className='quick-status';
    status.setAttribute('role','status');
    const message = (state,text) => { status.dataset.state=state; status.textContent=text; };
    message('idle',tr('Двойной клик по шкале сбрасывает масштаб.','Double-click the slider to reset the scale.'));
    const close=document.createElement('button');
    close.type='button';
    close.textContent=tr('Готово','Done');
    close.onclick=()=>dialog.close();
    const paste=document.createElement('button');
    paste.type='button';
    paste.textContent=tr('Вставить / импорт','Paste / import');
    paste.setAttribute('aria-haspopup','dialog');
    const retry = document.createElement('button');
    retry.type='button';
    retry.hidden=true;
    retry.textContent=tr('Повторить сохранение','Retry save');
    let revision=0, pending=false;
    const lang=languagePicker(next=>{
      if (pending || copy.button.disabled || scale.input.getAttribute('aria-invalid')==='true') return false;
      setSettingsLanguage(next);
      render();
      dialog.querySelector('.settings-language')?.focus?.();
      return true;
    });
    header.append(h,lang);
    async function commit(panelScale) {
      const current=++revision;
      pending=paste.disabled=lang.disabled=true;
      retry.hidden=true;
      message('saving',tr('Сохранение…','Saving…'));
      try {
        await save({panelScale});
        if(revision!==current)return;
        pending=false;
        message('ok',tr('Масштаб сохранён','Scale saved'));
      } catch (e) {
        if(revision===current) {
          retry.hidden=false;
          message('error',tr('Не сохранено — ','Could not save — ')+e.message);
        }
      } finally {
        if(revision===current) paste.disabled=lang.disabled=pending;
      }
    }
    const scale=sliderWithInput({name:'panelScale',label:tr('Масштаб виджета','Widget scale'),unit:'×',
      value:getSettings().panelScale, min:.25, railMin:.6,railMax:1.5,step:.05,
      getDefault:()=>getSettings().userDefaults?.general?.panelScale??DEFAULTS.panelScale,
      onCommit:commit,onReset:commit});
    retry.onclick=()=>commit(scale.getValue());
    const copy=copySettingsControl({download,
      getSettings:()=>({...getSettings(),panelScale:scale.getValue()}),
      getStatus:()=>pending || scale.getValue()!==getSettings().panelScale?'pending':'saved'});
    paste.onclick=()=>{
      const base=getSettings();
      openSettingsSnapshotDialog({triggerBtn:paste,currentSettings:base,download,
        onApply:async parsed=>{
          const patch={...parsed.general,...(parsed.appearance?{appearance:parsed.appearance}:{})};
          for(const k of Object.keys(patch)) {
            if(JSON.stringify(base[k])!==JSON.stringify(getSettings()[k]))throw Error(tr('Настройки изменились. Проверьте снимок заново.','Settings changed. Review the snapshot again.'));
          }
          await save(patch,Object.fromEntries(Object.keys(patch).map(k=>[k,base[k]])));
          scale.setValue(getSettings().panelScale,{skipTextIfFocused:false});
          message('ok',tr('Снимок применён','Snapshot applied'));
        }
      });
    };
    const buttons=document.createElement('div');
    buttons.className='actions';
    buttons.append(copy.button,paste);
    const help=document.createElement('p');
    help.className='quick-help';
    help.textContent=tr('Снимок JSON без проектов, лимитов и названий.','Settings JSON excludes projects, caps and names.');
    dialog.replaceChildren(header,scale.el,status,retry,buttons,help,copy.status,close);
    return scale;
  }
  const scale=render();
  dialog.addEventListener('close',()=>{dialog.remove();trigger.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);
  dialog.showModal();
  scale.input.focus();
  scale.input.select?.();
}
