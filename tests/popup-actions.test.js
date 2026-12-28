import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import {initial,addRuns} from '../extension/core.js';
import {fileSummary} from '../extension/summary.js';

const {window,document}=parseHTML(fs.readFileSync(new URL('../extension/popup.html',import.meta.url),'utf8'));
const $=id=>document.getElementById(id);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const state=initial(),created=[];
const files=['a','b'].map(id=>({id:JSON.stringify(['w',id]),name:'Project '+id,workspace:'w'}));
addRuns(state,files.map((f,i)=>({
  workspaceId:'w',fileId:JSON.parse(f.id)[1],runId:'r'+i,status:'completed',createdAt:new Date().toISOString(),
  events:[{id:'tx'+i,kind:'debit',credits:20+i}]
})));
Object.assign(globalThis,{window,document,location:new URL('chrome-extension://fixture/popup.html'),
  matchMedia:()=>({addEventListener(){},removeEventListener(){}}),
  Option:function(label,value){
    const option=document.createElement('option');
    option.textContent=label;option.value=value;return option;
  }
});
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{
  get(){return this.dataset.value;},set(v){this.dataset.value=v;}
});
let listener;
globalThis.chrome={
  runtime:{
    getURL:name=>'chrome-extension://fixture/'+name,
    onMessage:{addListener:fn=>listener=fn,removeListener:fn=>{if(listener===fn)listener=null;}},
    sendMessage:async m=>{
      assert.equal(m.type,'quick');
      const fk=m.fileKey||files[0].id;
      return {files,fk,active:files[0].id,scope:m.scope,settings:state.settings,...fileSummary(state,fk)};
    }
  },
  tabs:{query:async()=>[{id:9,url:'https://app.weavy.ai/demo'}],create:async opts=>created.push(opts)},
  storage:{session:{}},sidePanel:{}
};
const clipboard=writeText=>Object.defineProperty(globalThis,'navigator',{value:{clipboard:{writeText}},configurable:true});
await import('../extension/popup.js');

test('a fast side panel rejection is caught even when session storage is slower',async()=>{
  let release,opens=0;
  chrome.sidePanel.open=()=>{opens++;return Promise.reject(Error('Panel unavailable'));};
  chrome.storage.session.set=()=>new Promise(r=>release=r);
  const pending=$('report').onclick();
  assert.equal(opens,1);
  await tick();
  assert.equal(created.length,1);
  assert.match(created[0].url,/panel\.html\?view=report/);
  release();await pending;
  assert.equal(created.length,1);
});

test('physical copy shortcut ignores IME, repeat, fields and concurrent writes',async()=>{
  let complete,writes=0;
  clipboard(()=>{writes++;return new Promise(r=>complete=r);});
  const press=(target,fields={})=>{
    const event=Object.assign(new window.Event('keydown',{bubbles:true,cancelable:true}),{code:'KeyC',key:'с'},fields);
    target.dispatchEvent(event);return event.defaultPrevented;
  };
  for(const flags of [{repeat:true},{keyCode:229},{isComposing:true},{ctrlKey:true},{code:''}]){
    assert.equal(press(document.body,flags),false);
  }
  assert.equal(press($('files')),false);
  assert.equal(writes,0);
  assert.equal(press(document.body),true);
  await $('copy').onclick();
  assert.equal(writes,1);
  assert.equal($('copy').querySelector('.copy-check'),null);
  complete();await tick();
  assert.ok($('copy').querySelector('.copy-check[aria-hidden=true]'));
  assert.equal($('copy').textContent,'Копировать');
  assert.match($('currency').textContent,/\d ₽$/);
});

test('a failed tab creation for a manually selected file is reported once',async()=>{
  $('files').value=files[1].id;$('files').onchange();await tick();
  const original=chrome.tabs.create;
  let calls=0;
  chrome.tabs.create=async()=>{calls++;throw Error('Tab unavailable');};
  try{
    await $('report').onclick();
    assert.equal(calls,1);
    assert.equal($('status').textContent,'Tab unavailable');
  }finally{
    chrome.tabs.create=original;
    $('files').value=files[0].id;$('files').onchange();await tick();
  }
});

test('stale denied copy cannot expose a previous project after a switch',async()=>{
  let reject;
  clipboard(()=>new Promise((_,fail)=>reject=fail));
  const pending=$('copy').onclick();
  $('files').value=files[1].id;$('files').onchange();await tick();
  reject(Error('Denied'));await pending;
  assert.equal($('fallback').hidden,true);
  assert.equal($('copy').disabled,false);
  assert.equal($('copy').querySelector('.copy-check'),null);
  let selected=false;
  $('fallback').select=()=>{selected=true;};
  clipboard(async()=>{throw Error('Denied');});
  await $('copy').onclick();
  assert.ok(selected);
  assert.match($('fallback').value,/^Project b/);
  assert.equal($('fallback').hidden,false);
  window.dispatchEvent(new window.Event('pagehide'));
  assert.equal(listener,null);
});
