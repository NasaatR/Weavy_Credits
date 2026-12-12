import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {burnRate,computeDailySpend,filterRunsByPeriod} from '../extension/report-analytics.js';
import {fileSummary} from '../extension/summary.js';
import {paceHint,spendLabel,paceView} from '../extension/pace-view.js';
import {initial,cleanSettings,addRuns,key,cleanUserDefaults} from '../extension/core.js';
import {APPEARANCE} from '../extension/appearance.js';
import {parseSettingsSnapshot,buildSettingsSnapshot,resolveSnapshotPatch} from '../extension/settings-snapshot.js';
import {sliderWithInput,colorControl} from '../extension/controls.js';
const {window,document}=parseHTML('<html><body></body></html>');
Object.assign(globalThis,{window,document});
const today=new Date(2026,2,10,14,30);
const item=(back,amount,max)=>({
 createdAt:back===null?null:new Date(2026,2,10-back,12).toISOString(),
 cost:amount===null?{kind:'unknown',credits:null}:max!=null?{kind:'estimate',credits:amount,maxCredits:max}:{kind:'actual',credits:amount}
});
const run=(items,budget=100)=>burnRate(items,budget,today);
test('7 local calendar days include today across DST, with a disjoint prior 7 days',()=>{
 const p=run([item(0,40),item(6,30),item(7,70),item(13,70),item(14,150)],600);
 assert.deepEqual(p.days.map(d=>d.date.slice(8)),['04','05','06','07','08','09','10']);
 assert.equal(p.week.credits,70);assert.equal(p.previous.credits,140);assert.equal(p.change,-50);
 assert.equal(p.daily,10);assert.equal(p.remaining,240);assert.equal(p.runway,24);
});
test('late timestamps, future days and undated records do not enter pace or period filters',()=>{
 const late={...item(0,50),createdAt:new Date(2026,2,10,22).toISOString()};
 const list=[item(0,10),item(-1,20),late,item(null,40)];
 const p=run(list);
 assert.equal(p.week.credits,10);assert.equal(p.all.credits,120);assert.equal(p.future,2);assert.equal(p.undatedRuns,1);
 assert.equal(filterRunsByPeriod(list,'today',today).runs.length,1);
 assert.equal(p.runway,null);
});
test('a range contributes its midpoint to pace and its upper bound to budget risk',()=>{
 const p=run([item(0,10,60),item(3,35)],85);
 assert.equal(p.week.credits,70);assert.equal(p.daily,10);assert.equal(p.perRun,35);
 assert.equal(p.high,95);assert.equal(p.risk,'range');assert.equal(p.runway,null);
 assert.match(paceHint(p),/Верхняя/);
});
test('an unknown-only day, absent day and net-zero refund are visually distinct',()=>{
 const p=run([item(0,null),item(1,0)]);
 assert.equal(p.days[6].credits,null);assert.equal(p.days[5].credits,0);
 assert.equal(computeDailySpend([item(0,null)]).days[0].totalCredits,null);
 assert.equal(spendLabel(p.days[5]),'0 кр.');assert.equal(spendLabel(p.days[6]),'нет цены');
 assert.equal(spendLabel(p.days[4]),'нет записей');
 const view=paceView(p);
 assert.equal(view.querySelectorAll('.day-column').length,7);
 assert.equal(view.querySelectorAll('[data-state=zero]').length,1);
 assert.equal(view.querySelectorAll('[data-state=unknown]').length,1);
 assert.equal(view.querySelectorAll('[data-state=empty]').length,5);
});
test('unpriced observations stay out of cost per run and block an optimistic runway',()=>{
 const p=run([item(0,14),item(1,28),item(2,null),item(10,5)]);
 assert.equal(p.perRun,21);assert.equal(p.daily,6);assert.equal(p.runway,null);
 assert.equal(p.change,null);assert.match(spendLabel(p.week),/\?/);
});
test('empty, zero and sparse history never produce infinite or unsupported time projections',()=>{
 for(const rows of [[],[item(0,10)],[item(1,0),item(0,0)],[item(0,null)]]){
  assert.equal(run(rows).runway,null);
 }
 assert.equal(run([]).remaining,null);assert.equal(run([item(0,4),item(1,4)],0).runway,0);
 assert.equal(run([item(0,4),item(1,4)],8).risk,'spent');
 assert.equal(run([item(0,4),item(1,4)],7).risk,'over');
});
test('popup and dock aggregates exclude other workspaces and never return receipt IDs or runs',()=>{
 const s=initial(),fk=key('w','f');
 addRuns(s,['w','other'].map((workspaceId,i)=>({workspaceId,fileId:'f',runId:'private',createdAt:item(1).createdAt,
  events:[{kind:'debit',credits:i?90:8,id:'private-receipt'}]})));
 s.budgets[key(fk)]=20;
 const result=fileSummary(s,fk,today);
 assert.equal(result.total,8);assert.equal(result.pace.remaining,12);
 assert.ok(!JSON.stringify(result).includes('private'));assert.ok(!('rows' in result.sum));
 assert.equal(fileSummary(s,null,today).total,null);
});
test('System follows display preference without mutating saved colors',()=>{
 const s=cleanSettings({...initial().settings,theme:'system'}),before=structuredClone(s);
 assert.equal(APPEARANCE.effective(s,true).settingsPanelColor,'#ffffff');
 assert.equal(APPEARANCE.effective(s,false).settingsPanelColor,'#2b2b2b');
 assert.equal(APPEARANCE.effective(s,true).bgColor,'#ffffff');
 assert.deepEqual(s,before);
});
test('out-of-rail settings survive save, snapshot, import and user defaults without precision loss',()=>{
 const values={theme:'system',fontSize:102.12345678,panelScale:6.0000009};
 const s=cleanSettings({...initial().settings,...values,position:{x:1,y:2},appearance:{dockShadowDirection:-820,dockBlur:275.111111,borderRadius:3456}});
 const json=JSON.stringify(buildSettingsSnapshot(s));
 assert.ok(!json.includes('position'));
 const patch=resolveSnapshotPatch(parseSettingsSnapshot(json),initial().settings);
 for(const [k,v]of Object.entries(values)){
  assert.equal(patch[k],v);
  assert.equal(cleanUserDefaults({general:patch}).general[k],v);
 }
 assert.equal(patch.appearance.dockBlur,275.111111);
 assert.equal(patch.appearance.dockShadowDirection,-820);
 assert.equal(patch.appearance.borderRadius,3456);
});
test('color entries from old settings and snapshots become grayscale, including presets',()=>{
 const app=Object.fromEntries([...APPEARANCE.COLOR_KEYS].map(k=>[k,'#00aaff']));
 const parsed=parseSettingsSnapshot({appearance:app});
 assert.equal(parsed.warnings.length,APPEARANCE.COLOR_KEYS.size);
 const s=cleanSettings({appearance:app,customPresets:[{id:'custom-1',name:'Test',values:app}]});
 for(const k of APPEARANCE.COLOR_KEYS)for(const obj of [s.appearance,s.customPresets[0].values,parsed.appearance])
  assert.ok(APPEARANCE.isNeutralGray(obj[k]));
});
test('snapshots reject ambiguous units, fake numbers, scope escalation and empty patches',()=>{
 assert.throws(()=>parseSettingsSnapshot(' '.repeat(1024*1024+1)),/МБ/);
 for(const v of [{appearance:[],general:{dock:true}},{units:'px',general:{dock:false}},{general:{fontSize:12},units:{fontSize:'pt'}},{general:{fontSize:[]}},
  {general:{rubPerUsd:' '}},{appearance:{dockBlur:[12]}},{scope:'appearance',general:{dock:false}},
  {general:{position:{x:55}}}])assert.throws(()=>parseSettingsSnapshot(v));
});
test('a replacement with general fields alone resets appearance, merge leaves the existing dock intact',()=>{
 const before=cleanSettings({appearance:{dockBlur:34}}),p=parseSettingsSnapshot({general:{showUsd:false}});
 assert.equal(resolveSnapshotPatch(p,before,'replace').appearance.dockBlur,7);
 assert.equal(resolveSnapshotPatch(p,before,'merge').appearance,undefined);
});
const fire=(node,type,code='')=>{const e=new window.Event(type,{bubbles:true,cancelable:true});e.code=code;node.dispatchEvent(e);};
test('exact slider input survives Enter, blur, comma decimal and a tiny second edit',()=>{
 const calls=[],control=sliderWithInput({name:'x',value:1,defaultValue:1,label:'x',railMin:0,railMax:4,onCommit:v=>calls.push(v)});
 for(const value of ['12,0000011','12,0000012']){
  control.input.value=value;fire(control.input,'input');fire(control.input,'keydown','Enter');fire(control.input,'blur');
 }
 assert.deepEqual(calls,[12.0000011,12.0000012]);
 assert.equal(control.input.value,'12.0000012');
 assert.equal(control.range.max,'12.0000012');
 fire(control.range,'dblclick');assert.equal(control.getValue(),1);
});
test('Escape restores the committed value after a valid preview, even in an integer field',()=>{
 const c=sliderWithInput({name:'qty',label:'Qty',value:7,defaultValue:1,min:1,integer:true,railMin:1,railMax:10});
 c.input.value='90000';fire(c.input,'input');assert.equal(c.getValue(),90000);
 fire(c.input,'keydown','Escape');assert.equal(c.getValue(),7);
 c.input.value='1.5';fire(c.input,'input');fire(c.input,'blur');assert.equal(c.getValue(),7);
});
test('typed colors, brightness, and double-click reset are always neutral',()=>{
 const c=colorControl({name:'tone',label:'Tone',value:'#ffffff',defaultValue:'#141414'});
 c.input.value='#f00';fire(c.input,'input');fire(c.input,'change');
 assert.equal(APPEARANCE.isNeutralGray(c.getValue()),true);
 const rails=c.popover.querySelectorAll('input[type=range]');
 assert.equal(rails.length,1);fire(rails[0],'dblclick');assert.equal(c.getValue(),'#141414');
});
test('pacing distinguishes an exactly spent decimal budget from a real overrun',()=>{
 const inputs=[item(0,.1),item(1,.2)];
 const p=run(inputs,.3);
 assert.equal(p.all.credits,.3);assert.equal(p.risk,'spent');assert.equal(p.remaining,0);
 assert.equal(run(inputs,.29999999999).risk,'over');
});
