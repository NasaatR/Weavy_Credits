import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {initial,cleanSettings} from '../extension/core.js';
import {setSettingsLanguage,settingsLanguage} from '../extension/settings-language.js';
import {
  buildSettingsSnapshot, parseSettingsSnapshot, resolveSnapshotPatch,
  diffSnapshotDetails, openSettingsSnapshotDialog
} from '../extension/settings-snapshot.js';
import {openQuickSettings} from '../extension/quick-settings.js';

const {window,document}=parseHTML('<html><body></body></html>');
Object.assign(globalThis,{window,document});
const proto=Object.getPrototypeOf(document.createElement('dialog'));
proto.showModal=function(){ this.setAttribute('open',''); };
proto.close=function(){ this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const enter=(area,value)=>{
  area.value=value;
  area.dispatchEvent(new window.Event('input'));
};
const button=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);

test('portable snapshot preserves the target title even if source uses the factory title',()=>{
  const source=initial().settings;
  source.showRub=false;
  source.appearance.dockBlur=0;
  source.customPresets=[{id:'secret-id', name:'alice@example.invalid'}];
  const portable=buildSettingsSnapshot(source);
  assert.ok(!('title' in portable.general));
  assert.doesNotMatch(JSON.stringify(portable),/secret-id|alice@|customPresets|language|budgets/);
  const destination={...initial().settings,title:'Local',position:{x:1,y:5}};
  const patch=resolveSnapshotPatch(parseSettingsSnapshot(portable),destination,'replace');
  const merged=cleanSettings({...destination,...patch});
  assert.equal(merged.title,'Local');
  assert.equal(merged.showRub,false);
  assert.equal(merged.appearance.dockBlur,0);
  assert.deepEqual(merged.position,destination.position);
});

test('preview includes derived plan and FX mode, validates calendar dates, units and byte limit',()=>{
  const s=initial().settings;
  const patch=parseSettingsSnapshot({general:{usdPer10k:0,rubPerUsd:0,fxDate:'2024-02-29'}});
  assert.deepEqual(resolveSnapshotPatch(patch,s),{
    creditPlan:'custom',fxMode:'manual',usdPer10k:0,rubPerUsd:0,fxDate:'2024-02-29'
  });
  assert.equal(resolveSnapshotPatch(parseSettingsSnapshot({general:{creditPlan:'starter',usdPer10k:1}}),s).usdPer10k,100);
  for (const raw of [
    {general:{fxDate:'2023-02-29'}},
    {general:{fontSize:14},status:'failed'},
    {general:{panelScale:2},units:{panelScale:'%'}},
    {appearance:{dockBorderColor:['#112233']}},
    JSON.stringify({general:{title:'я'.repeat(540000)}})
  ]) assert.throws(()=>parseSettingsSnapshot(raw));
  assert.equal(parseSettingsSnapshot({status:'pending',general:{showUsd:false}}).warnings.length,1);
});

test('English snapshot preview describes booleans and leaves current values untouched until apply',async()=>{
  assert.equal(setSettingsLanguage('unknown'),false);
  assert.equal(settingsLanguage(),'ru');
  setSettingsLanguage('en');
  const currentSettings=initial().settings;
  const parsed=parseSettingsSnapshot({general:{dock:false}});
  const [detail]=diffSnapshotDetails(parsed,currentSettings);
  assert.equal(detail.to,'Off');
  assert.equal(detail.label,'Weavy widget');
  const writes=[];
  const dlg=openSettingsSnapshotDialog({currentSettings,onApply:async p=>{writes.push(p);throw Error('Conflict');}});
  const area=dlg.querySelector('textarea');
  const apply=button(dlg,'Apply now');
  enter(area,'{"general":{"dock":"false"}}');
  assert.equal(apply.disabled,true);
  assert.match(dlg.textContent,/must be true or false/);
  enter(area,'{"general":{"dock":false}}');
  assert.equal(apply.disabled,false);
  assert.equal(writes.length,0);
  assert.match(dlg.textContent,/On → Off/);
  apply.click(); apply.click();
  await tick();
  assert.equal(writes.length,1);
  assert.equal(currentSettings.dock,true);
  assert.equal(area.value,'{"general":{"dock":false}}');
  assert.match(dlg.textContent,/Conflict/);
  assert.match(dlg.textContent,/On → Off/);
  assert.equal(apply.disabled,false);
  dlg.close();
  setSettingsLanguage('ru');
});

test('a pending file read invalidates the previous snapshot and cannot replace a newer paste',async()=>{
  const writes=[];
  const dlg=openSettingsSnapshotDialog({currentSettings:initial().settings,onApply:async p=>writes.push(p)});
  const area=dlg.querySelector('textarea'),apply=button(dlg,'Применить сейчас');
  enter(area,'{"general":{"dock":false}}');
  assert.equal(apply.disabled,false);
  const create=document.createElement.bind(document);
  let input,finish;
  document.createElement=(...args)=>{
    const node=create(...args);
    if(args[0]==='input')input=node;
    return node;
  };
  try{button(dlg,'Загрузить .json').click();}
  finally{delete document.createElement;}
  await tick();
  input.files=[{size:25,text:()=>new Promise(r=>finish=r)}];
  const pending=input.onchange();
  assert.equal(apply.disabled,true);
  apply.click();await tick();
  assert.equal(writes.length,0);
  enter(area,'{"general":{"fontSize":18}}');
  finish('{"general":{"dock":false}}');await pending;
  assert.equal(area.value,'{"general":{"fontSize":18}}');
  assert.equal(apply.disabled,false);
  dlg.close();
});

test('quick language selector switches both directions without writing project settings',()=>{
  const trigger=document.createElement('button');
  document.body.replaceChildren(trigger);
  const writes=[];
  openQuickSettings({trigger,getSettings:()=>initial().settings,save:p=>writes.push(p)});
  const dlg=document.querySelector('.quick-dialog');
  assert.ok(button(dlg,'Копировать настройки'));
  const change=value=>{
    const picker=dlg.querySelector('.settings-language');
    picker.querySelector('[value='+value+']').selected=true;
    picker.onchange();
  };
  change('en');
  assert.ok(button(dlg,'Copy settings'));
  assert.ok(button(dlg,'Paste / import'));
  assert.equal(settingsLanguage(),'en');
  change('ru');
  assert.equal(settingsLanguage(),'ru');
  assert.ok(button(dlg,'Готово'));
  assert.deepEqual(writes,[]);
  dlg.close();
});
