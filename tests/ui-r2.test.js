import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {initial,fileKey,runKey} from '../extension/core.js';
import {sliderWithInput} from '../extension/controls.js';
import {sparkline} from '../extension/pace-view.js';
import {reportKey,scopeBar,pitchBar,tabBreakdown} from '../extension/report-actions.js';
import {buildSettingsSnapshot,parseSettingsSnapshot,resolveSnapshotPatch,promoteToUserDefaults} from '../extension/settings-snapshot.js';

const {window,document}=parseHTML('<html><body></body></html>');
Object.assign(globalThis,{window,document});
const fire=(el,type,props={})=>el.dispatchEvent(Object.assign(new window.Event(type,{cancelable:true}),props));

test('SVG stops at gaps, represents a confirmed zero, and provides a textual cost per bucket',()=>{
  const days=[0,5,null,null,9,7,null].map((credits,i)=>({
    credits,runs:i===2||i===6?0:1,unknown:i===3?1:0,hasEstimate:i===4,date:'2026-01-0'+(i+1)
  }));
  const note=document.createElement('span');
  const chart=sparkline(days,note,'7 дней');
  document.body.replaceChildren(chart,note);
  assert.equal(chart.querySelectorAll('svg circle').length,4);
  assert.equal(chart.querySelectorAll('svg .is-estimate').length,1);
  assert.equal(chart.querySelector('.burn-path').getAttribute('d').replace(/[^ML]/g,''),'MLML');
  const buttons=[...chart.querySelectorAll('button')];
  assert.deepEqual(buttons.map(b=>b.dataset.state),['zero','priced','empty','unknown','priced','priced','empty']);
  buttons[0].click(); assert.match(note.textContent,/0 кр\./);
  buttons[2].click(); assert.match(note.textContent,/нет записей/);
  buttons[3].click(); assert.match(note.textContent,/нет цены/);
  buttons[4].click(); assert.match(note.textContent,/≈ 9 кр\./);
  assert.equal(buttons.filter(b=>b.getAttribute('tabindex')==='0').length,1);
});

test('physical report keys work in RU and EN without hijacking typing, IME, shortcuts, repeats or dialogs',()=>{
  const calls=[], act=id=>calls.push(id);
  document.body.replaceChildren(scopeBar('history',{current:4},act),pitchBar(act));
  const key=(code,key,params={})=>reportKey({code,key,target:document.body,preventDefault(){},...params});
  for (const [code,k] of [['KeyH','р'],['KeyE','у'],['KeyW','ц'],['KeyM','ь'],['KeyX','ч'],['KeyX','x']])
    assert.equal(key(code,k),true);
  assert.deepEqual(calls,['history','session','tab','md','csv','csv']);
  for (const prop of ['ctrlKey','metaKey','altKey','shiftKey','isComposing','repeat','defaultPrevented'])
    assert.equal(key('KeyM','ь',{[prop]:true}),false);
  assert.equal(key('KeyM','ь',{keyCode:229}),false);
  const popover=document.createElement('div');
  popover.className='color-popover';
  document.body.append(popover);
  assert.equal(key('KeyM','ь'),false);
  popover.remove();
  for (const tag of ['input','select','textarea'])
    assert.equal(key('KeyM','m',{target:document.createElement(tag)}),false);
  const dlg=document.createElement('dialog');
  dlg.setAttribute('open','');
  document.body.append(dlg);
  assert.equal(key('KeyX','ч'),false);
  assert.equal(calls.length,6);
});

test('arrow controls wrap and skip unavailable source tabs',()=>{
  const calls=[], bar=scopeBar('history',{},id=>calls.push(id));
  document.body.replaceChildren(bar);
  const [history,session,tab]=bar.querySelectorAll('button');
  assert.equal(tab.disabled,true);
  fire(history,'keydown',{code:'ArrowLeft'});
  fire(session,'keydown',{code:'ArrowRight'});
  assert.deepEqual(calls,['session','history']);
});

test('project subtotal includes closed tabs and flags the remaining unknown portion',()=>{
  const rows=[7,12,null].map((n,i)=>({workspaceId:'a',fileId:'b',runId:'r'+i,
    cost:n===null?{kind:'unknown'}:{kind:'actual',credits:n}}));
  const view={owners:Object.fromEntries(rows.map((r,i)=>[runKey(r),i===0?1:2])),current:1,open:[1]};
  const box=tabBreakdown(rows,view,{[fileKey(rows[0])]:{name:'Проект А'}});
  assert.equal(box.querySelector('.session-file').textContent,'Проект А · 19 кр. + ?');
  assert.equal(box.querySelectorAll('.session-line').length,2);
  assert.match(box.textContent,/Вкладка 2 · закрыта/);
});

test('exact slider input accepts comma decimals outside the rail and Delete fences late change',async()=>{
  const commits=[];
  const ctl=sliderWithInput({name:'scale',label:'Scale',value:1,defaultValue:1,railMin:.6,railMax:1.5,min:.25,
    step:.05,onCommit:v=>commits.push(v)});
  document.body.replaceChildren(ctl.el);
  ctl.input.value='243,1234567';
  fire(ctl.input,'input');
  fire(ctl.input,'keydown',{code:'NumpadEnter'});
  fire(ctl.input,'blur');
  assert.deepEqual(commits,[243.1234567]);
  fire(ctl.range,'keydown',{code:'Delete',isComposing:true});
  assert.equal(ctl.getValue(),243.1234567);
  fire(ctl.range,'keydown',{code:'Delete'});
  await Promise.resolve();
  ctl.range.value='1.5';
  fire(ctl.range,'change');
  assert.equal(ctl.getValue(),1);
  assert.deepEqual(commits,[243.1234567,1]);
  ctl.input.value='1e-999';
  fire(ctl.input,'input');
  assert.equal(ctl.input.getAttribute('aria-invalid'),'true');
});

test('portable snapshot omits arbitrary titles while replace, local defaults and old imports stay compatible',()=>{
  const settings=initial().settings;
  settings.title='name@private.test';
  settings.dock=false;
  settings.appearance.dockBlur=0;
  const snapshot=buildSettingsSnapshot(settings);
  assert.doesNotMatch(JSON.stringify(snapshot),/private\.test/);
  const parsed=parseSettingsSnapshot(JSON.stringify(snapshot));
  const replacement=resolveSnapshotPatch(parsed,settings,'replace');
  assert.equal(Object.hasOwn(replacement,'title'),false);
  assert.equal(replacement.dock,false);
  assert.equal(replacement.appearance.dockBlur,0);
  assert.equal(promoteToUserDefaults(settings,parsed).general.title,settings.title);
  assert.equal(parseSettingsSnapshot({schemaVersion:1,general:{title:'Custom'}}).general.title,'Custom');
});
