import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {key} from '../extension/core.js';
import {budgetAlert,capLevel,projectAlerts} from '../extension/budget.js';
import {burnRate} from '../extension/report-analytics.js';
import {budgetLabel,paceView} from '../extension/pace-view.js';
const {window,document}=parseHTML('<html><body></body></html>');
Object.assign(globalThis,{window,document});
const today=new Date(2026,2,10,14,30);
const item=(back,amount,max)=>({
  createdAt:back===null?null:new Date(2026,2,10-back,12).toISOString(),
  cost:amount===null?{kind:'unknown',credits:null}:max!=null?{kind:'estimate',credits:amount,maxCredits:max}:{kind:'actual',credits:amount}
});
const actual=n=>({actual:n,actualCount:1,estimateCount:0,estimateCentral:0,estimateMax:0,unknown:0});

test('budget warnings use the exact user threshold, not rounded percentages',()=>{
  assert.equal(budgetAlert(null,actual(10)),null);
  assert.equal(budgetAlert(100,actual(79.9999)).level,'ok');
  assert.equal(budgetAlert(100,actual(80)).level,'warn');
  assert.equal(budgetAlert(100,actual(80),81).level,'ok');
  assert.equal(budgetAlert(0.7,actual(0.56)).level,'warn');
  assert.equal(budgetAlert(100,actual(100),100).reason,'spent');
  assert.equal(budgetAlert(100,actual(100),100).level,'over');
  assert.equal(budgetAlert(100,actual(110)).remaining,-10);
  const a=budgetAlert(0,actual(0)),b=budgetAlert(0,actual(1));
  assert.equal(a.reason,'spent');assert.equal(b.reason,'over');
  assert.equal(a.pct,null);assert.equal(b.fill,100);
  assert.doesNotMatch(budgetLabel(a)+budgetLabel(b),/NaN|Infinity|%/);
});
test('unknowns cannot silently turn a project green and estimates retain upper risk',()=>{
  const uncertain=budgetAlert(100,{...actual(1),unknown:1});
  assert.equal(uncertain.level,'warn');assert.equal(uncertain.reason,'partial');
  const unknown=budgetAlert(100,{...actual(0),unknown:2,actualCount:0});
  assert.equal(unknown.spent,null);assert.equal(unknown.fill,null);
  assert.equal(unknown.reason,'unpriced');
  const range=budgetAlert(100,{...actual(30),estimateCount:1,estimateCentral:35,estimateMax:70});
  assert.equal(range.spent,65);assert.equal(range.level,'warn');assert.equal(range.reason,'range');
});
test('multi-select keeps independent caps by workspace, with the most urgent first',()=>{
  const a=key('one','f'),b=key('two','f'),c=key('three','f');
  const caps={[key(a)]:30,[key(b)]:50,[key(c)]:75,[key(a,b)]:999};
  const rows=['one','two','three','four'].map((workspaceId,i)=>({
    workspaceId,fileId:'f',...item(0,[20,55,null,50][i])
  }));
  rows.push({...rows[0],cost:{kind:'ignored'}});
  const result=projectAlerts([a,b,c],caps,rows,80);
  assert.deepEqual(result.map(x=>[x.fk,x.level,x.spent]),[[b,'over',55],[c,'warn',null],[a,'ok',20]]);
  assert.equal(projectAlerts([a,b],{[key(a,b)]:20},rows,80).length,0);
});
test('30 day windows are local, disjoint, and cross prior months and DST',()=>{
  const data=burnRate([item(0,1),item(1,1,3),item(29,7),item(30,8),item(59,12),item(60,4)],100,today);
  assert.equal(data.month.credits,10);assert.equal(data.priorMonth.credits,20);
  assert.equal(data.monthChange,-50);
  assert.equal(data.monthDays.length,6);
  assert.equal(data.monthDays[0].date,'2026-02-09');
  assert.equal(data.priorMonthDays.at(-1).endDate,'2026-02-08');
  assert.equal(data.monthDays.at(-1).credits,3);
  assert.equal(data.monthDays.at(-1).hasEstimate,true);
  assert.equal(data.monthDays.at(-1).cumulative.credits,34);
});
test('unknown, missing and future amounts and zero baselines do not produce invented deltas',()=>{
  for(const rows of [[item(0,4),item(30,0)],[item(0,4)],[item(0,null),item(32,3)],
    [item(0,3),item(30,3),item(null,1)],[item(0,3),item(30,3),item(-1,1)]]) {
    const data=burnRate(rows,100,today);
    assert.equal(data.monthChange,null);
    if(data.undatedRuns||data.future)assert.equal(data.days.at(-1).cumulative,undefined);
  }
  assert.equal(burnRate([item(0,0),item(30,1)],100,today).monthChange,-100);
});
test('trend points reflect cumulative spend from earlier history, retain gaps and compare on a common scale',()=>{
  const p=burnRate([item(60,5),item(9,5),item(6,60),item(2,10),item(0,20)],100,today);
  const levels=p.days.filter(d=>d.priced).map(d=>capLevel(100,d.cumulative.credits,d.cumulative.high,d.cumulative.unknown));
  assert.deepEqual(levels,['ok','warn','over']);
  const view=paceView(p);
  assert.deepEqual([...view.querySelectorAll('.burn-dot')].map(e=>e.getAttribute('data-level')),levels);
  assert.equal(view.querySelectorAll('.burn-prior-dot').length,1);
  assert.equal(view.querySelectorAll('.day-column').length,7);
  view.querySelector('details').open=true;
  view.querySelector('[data-report-action=trend30]').click();
  assert.equal(view.querySelector('details').open,true);
  assert.equal(view.querySelectorAll('.day-column').length,6);
  assert.match(view.querySelector('.trend-legend').textContent,/95 кр\./);
  assert.match(view.querySelector('.trend-legend').textContent,/ранее нет записей/);
  view.querySelector('.day-column').click();
  assert.match(view.querySelector('.runway-note').textContent,/09\.02–13\.02/);
  assert.equal(view.querySelectorAll('.day-column[tabindex="0"]').length,1);
  view.querySelector('[data-report-action=trend7]').click();
});
test('semantic cap palette is deliberate and shared between light, dark and dock',()=>{
  const css=file=>readFileSync(new URL('../extension/'+file,import.meta.url),'utf8');
  const colorTokens=s=>[...s.matchAll(/--cap-(ok|warn|over):\s*(#[0-9a-f]{6})/gi)].map(m=>m.slice(1));
  const dark=[['ok','#50dc9a'],['warn','#ffc257'],['over','#ff8088']];
  const light=[['ok','#006c43'],['warn','#885000'],['over','#b51a36']];
  assert.deepEqual(colorTokens(css('pace.css')),dark.concat(light));
  assert.deepEqual(colorTokens(css('dock.css')),dark);
  for(const [name] of dark){
    assert.ok(css('pace.css').includes('var(--cap-'+name+')'));
    assert.ok(css('dock.css').includes('var(--cap-'+name+')'));
  }
});
