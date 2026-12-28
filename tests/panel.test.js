import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import {catalogEntries} from '../extension/pricing.js';
import {initial,addRuns,cleanSettings,cleanRate,modelAssignmentKey} from '../extension/core.js';
const {window,document}=parseHTML(fs.readFileSync(new URL('../extension/panel.html',import.meta.url),'utf8'));
Object.assign(globalThis,{window,document,location:new URL('https://extension.test/panel.html?tab=5')});
window.HTMLElement.prototype.showModal=function(){this.open=true;};window.HTMLElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||'';},set(value){for(const opt of this.querySelectorAll('option'))if(opt.value===value)opt.setAttribute('selected','');else opt.removeAttribute('selected');}});
const state=initial(),messages=[],listeners=[],context={fileKey:'["w","f"]',url:'https://app.weavy.ai/fixture'};
addRuns(state,[{workspaceId:'w',fileId:'f',runId:'r1',nodeId:'n1',fileName:'TEST file',nodeName:'Known node',model:'Known',status:'completed',createdAt:'2026-09-20T00:00:00Z',events:[{id:'tx1',kind:'debit',credits:100}]},{workspaceId:'w',fileId:'f',runId:'r2',nodeId:'n2',nodeName:'Unknown node',model:'Unknown',status:'completed',createdAt:'2026-09-20T00:00:00Z'},{workspaceId:'w',fileId:'f',runId:'r3',nodeId:'n3',model:'Estimated',status:'completed',createdAt:'2026-09-20T00:00:00Z'}]);
state.rates=[cleanRate({id:'t',model:'Estimated',unit:'run',rate:50,validFrom:'2026-01-01T00:00:00Z',source:'TEST ONLY',checkedAt:'2026-09-22T00:00:00Z'})];
let copied='';Object.defineProperty(globalThis,'navigator',{value:{clipboard:{writeText:async t=>{copied=t;}}},configurable:true});
globalThis.chrome={runtime:{sendMessage:async m=>{messages.push(m);if(m.type==='get')return {state:structuredClone(state),context,bytes:1234};if(m.type==='settings')state.settings=cleanSettings({...state.settings,...m.settings});if(m.type==='mapping')state.mappings[m.model]=m.target;if(m.type==='budget'){const k=JSON.stringify([...m.files].sort());if(m.amount==null)delete state.budgets[k];else state.budgets[k]=m.amount;}if(m.type==='assignModel'){const k=modelAssignmentKey(state.runs[m.key],m.scope);if(m.target)state.modelAssignments[k]=m.target;else delete state.modelAssignments[k];}if(m.type==='find')return {found:false,message:'Not rendered'};return {ok:true};},onMessage:{addListener:f=>listeners.push(f)}},storage:{session:{get:async()=>({})}},tabs:{query:async()=>[{id:5}]}};
const nativeTimeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...rest)=>{const t=nativeTimeout(fn,ms,...rest);if(ms>=1000)t.unref();return t;};
await import('../extension/panel.js');
const tick=()=>new Promise(r=>nativeTimeout(r,5));await tick();
const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
const click=async label=>{const b=button(label);assert.ok(b,'button '+label);b.click();await tick();};
test('report has one combined headline with separate evidence in collapsed details',()=>{const t=document.querySelector('main').textContent;assert.ok(t.includes('100'));assert.ok(t.includes('≈ 50'));assert.ok(t.includes('1 записей без оценки'));assert.ok(t.includes('частичная'));assert.equal(document.querySelectorAll('.money strong')[0].textContent,'1,25');assert.equal(document.querySelector('.total').firstChild.textContent,'≈ 150');assert.equal(document.querySelector('.hero .estimate'),null);assert.equal(document.querySelector('.precision').hasAttribute('open'),false);});
test('unpriced node has an immediately visible model field and saves without a dialog or apply button',async()=>{
 const box=document.querySelector('.model-fixes');assert.ok(box.textContent.includes('Unknown'));assert.equal(box.querySelector('button'),null);assert.ok(document.querySelector('#rows .row').textContent.includes('Unknown node'));
 const search=box.querySelector('[role=combobox]');search.onfocus();search.value='Estimated';search.oninput();box.querySelector('[role=option]').click();await tick();
 assert.equal(state.modelAssignments[modelAssignmentKey(state.runs['["w","r2"]'],'name')],'Estimated');assert.ok(document.querySelector('.model-fixes').textContent.includes('Оценка: 50 кр.'));assert.ok(document.querySelector('.model-fixes [role=combobox]').value==='Estimated');assert.ok(!document.querySelector('#rateDialog').open);
 assert.equal(messages.filter(m=>m.type==='assignModel').at(-1).scope,'name');
 const reset=document.querySelector('.model-fixes [role=combobox]');reset.onfocus();document.querySelector('.model-fixes [role=option]').click();await tick();assert.deepEqual(state.modelAssignments,{});
});
test('show node action is direct from run list',async()=>{await click('По запускам');await click('Показать в Weavy');assert.ok(messages.some(m=>m.type==='find'));assert.ok(document.querySelector('#message').textContent.includes('Not rendered'));});
test('individual generation model selection stays scoped to that generation',async()=>{
 const row=[...document.querySelectorAll('#rows .row')].find(r=>r.textContent.includes('Unknown node')),search=row.querySelector('[role=combobox]');search.onfocus();search.value='Estimated';search.oninput();row.querySelector('[role=option]').click();await tick();
 assert.equal(messages.filter(m=>m.type==='assignModel').at(-1).scope,'run');assert.equal(state.modelAssignments[modelAssignmentKey(state.runs['["w","r2"]'])],'Estimated');
 const updated=[...document.querySelectorAll('#rows .row')].find(r=>r.textContent.includes('Unknown node'));assert.ok(updated.textContent.includes('Выбрано вами: Estimated · для этой генерации'));updated.querySelector('[role=combobox]').onfocus();updated.querySelector('[role=option]').click();await tick();
});
test('clear file selection does not retain previous total',async()=>{await click('Сбросить выбор');assert.equal(document.querySelector('.total').firstChild.textContent,'—');await click('Только этот файл');assert.ok(document.querySelector('.total').textContent.includes('150'));});
test('summary includes currency assumptions and coverage',async()=>{await click('Копировать сводку');assert.ok(copied.includes('Средняя оценка: 150'));assert.ok(!copied.includes('Отдельная оценка:'));assert.ok(copied.includes('2/3'));assert.ok(copied.includes('1 USD = 84,0954 RUB'));});
test('summary retries only on user request and offers plain text on denial',async()=>{
 const previous=navigator.clipboard.writeText;
 let writes=0;
 navigator.clipboard.writeText=async()=>{writes++;throw Error('Denied');};
 try{
  await click('Копировать сводку');
  const dialog=document.querySelector('.diagnostics-dialog');
  assert.equal(writes,1);
  assert.match(dialog.textContent,/Скачать TXT/);
  assert.equal(dialog.querySelector('textarea').value,copied);
  assert.equal(button('Копировать сводку').querySelector('.copy-check'),null);
  navigator.clipboard.writeText=previous;
  await click('Копировать ещё раз');
  assert.ok(button('Копировать сводку').querySelector('.copy-check'));
  assert.equal(dialog.isConnected,false);
 }finally{navigator.clipboard.writeText=previous;}
});
test('theme toggles and settings contain required defaults',async()=>{document.querySelector('#theme').click();await tick();assert.ok(document.body.classList.contains('light'));await click('Настройки');assert.equal(document.querySelector('[name=fontSize]').value,'14');assert.equal(document.querySelector('[name=usdPer10k]').value,String(10000/120));assert.equal(document.querySelector('[name=rubPerUsd]').value,'84.0954');assert.ok(button('Сбросить положение панели'));});
test('data screen discloses unverified integration, supports diagnostics export',async()=>{await click('Данные');assert.ok(document.querySelector('main').textContent.includes('Для полного расхода за всё время ещё нужен источник сумм списаний'));assert.ok(button('Скачать диагностику'));assert.ok(button('Импорт JSON'));});
test('data screen presents direct diagnostic copying with its result status',()=>{const b=button('Копировать диагностику');assert.ok(b);assert.ok(b.classList.contains('primary'));assert.ok(document.querySelector('.diagnostics-copy-status[role=status]'));assert.ok(document.querySelector('main').textContent.includes('Ctrl+V'));});
test('saved history midpoint and matching currency replace the empty hero',async()=>{
 state.runs={};state.settings.usdPer10k=100;state.settings.rubPerUsd=90;
 addRuns(state,[{workspaceId:'w',fileId:'f',runId:'saved-result',nodeId:'saved-node',status:'completed',resultCount:1,native:{savedHistory:true,estimateModel:'ChatGPT Images 2.0 Edit',outputs:[]}}]);
 await click('Обновить');await click('Отчёт');
 assert.ok(document.querySelector('.total').textContent.includes('≈ 19'));
 assert.equal(document.querySelector('.money strong').textContent,'0,19');
 assert.ok(document.querySelector('main').textContent.includes('полнота истории не подтверждены'));
});
test('catalog contains built-in models, supports search and applies the chosen mapping',async()=>{
 await click('Настройки');await click('Добавить тариф');
 const search=document.querySelector('[name=catalogSearch]'),select=document.querySelector('[name=catalogModel]');
 assert.ok(select.querySelectorAll('option').length>=149);
 search.value='GPT Image 1 Edit';search.oninput();assert.ok(select.querySelectorAll('option').length>=2);
 document.querySelector('#rateBody [name=model]').value='V5.0 Pro';select.value='GPT Image 1 Edit';select.onchange();
 assert.match(document.querySelector('#rateBody').textContent,/проверено 2026-09-22/);
 await click('Использовать тарифы этой модели');assert.equal(state.mappings['V5.0 Pro'],'GPT Image 1 Edit');
});
test('manual edits switch currency presets and show automatic FX controls',async()=>{
 await click('Настройки');const starterRadio=document.querySelector('[name=creditPlan][value=starter]'),usd=document.querySelector('[name=usdPer10k]'),rub=document.querySelector('[name=rubPerUsd]');
 starterRadio.checked=true;starterRadio.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(usd.value,'100');
 usd.value='72';usd.oninput();assert.equal(document.querySelector('[name=creditPlan]:checked').value,'custom');
 rub.value='91';rub.oninput();assert.equal(document.querySelector('[name=fxMode]:checked').value,'manual');
 assert.ok(button('Обновить курс ЦБ'));
});
test('range records are visible as uncertain and excluded from the resolved progress bar',async()=>{
 await click('Отчёт');
 assert.ok(document.querySelector('main').textContent.includes('только диапазон'));
 assert.ok(button('Показать, что уточнить'));
 assert.ok(button('Скачать проверку расчёта'));
 assert.equal(document.querySelector('.progress i').style.width,'0%');
 await click('Показать, что уточнить');assert.ok(document.querySelector('#rows').textContent.includes('В истории нет: Quality'));
});
test('run report exposes the model and tariff evidence without requiring raw JSON',async()=>{
 assert.ok(document.querySelector('#rows').textContent.includes('Проверка расчёта'));
 assert.ok(document.querySelector('#rows').textContent.includes('Модель в истории: не указана'));
 assert.ok(document.querySelector('#rows').textContent.includes('Тариф: найден'));
});
test('report has no dedicated money tariff button and package conversion stays in settings',async()=>{
 await click('Отчёт');assert.equal(document.querySelector('#quick-plan'),null);assert.equal(document.querySelector('.plan-card'),null);assert.equal(button('Изменить тариф'),undefined);await click('Настройки');
 const price=document.querySelector('[name=packagePrice]'),credits=document.querySelector('[name=packageCredits]'),customRadio=document.querySelector('[name=creditPlan][value=custom]');
 customRadio.checked=true;customRadio.dispatchEvent(new window.Event('change',{bubbles:true}));price.value='25';credits.value='2500';credits.oninput();
 assert.equal(document.querySelector('[name=usdPer10k]').value,'100');
 assert.ok(document.querySelector('.money-result').textContent.includes('10 USD'));
});
test('model catalog searches aliases and has independent name and price sorting',async()=>{
 await click('Тарифы моделей');const search=document.querySelector('[name=catalogBrowse]');search.value='nano banana';search.oninput();
 assert.ok(document.querySelectorAll('.catalog-item').length>=2);
 const sort=document.querySelector('[aria-label="Сортировка"]');sort.value='name-desc';sort.onchange();
 const names=[...document.querySelectorAll('.catalog-item h3')].map(e=>e.textContent);
 assert.deepEqual(names,[...names].sort((a,b)=>b.localeCompare(a,'ru',{numeric:true,sensitivity:'base'})));
});
test('simple custom model price exposes output unit, scope and optional parameter conditions',async()=>{
 await click('Изменить');
 assert.ok(document.querySelector('[name=rate]'));assert.equal(document.querySelector('[name=unit]').value,'result');
 assert.ok(document.querySelector('[name=resolution]'));assert.ok(document.querySelector('[name=quality]'));assert.ok(document.querySelector('[name=allowUndated]'));
 document.querySelector('#rateDialog').close();
});
test('many unknown nodes stay searchable and the full model list remains available',async()=>{
 state.runs={};addRuns(state,Array.from({length:200},(_,i)=>({workspaceId:'w',fileId:'f',runId:'large-'+i,nodeId:'node-'+i,nodeName:'Unknown node '+i,model:'Imported '+i,status:'completed',resultCount:1,native:{savedHistory:true}})));
 await click('Данные');await click('Обновить');await click('Отчёт');await click('По нодам');assert.equal(document.querySelectorAll('.model-fix').length,6);assert.equal(document.querySelectorAll('#rows>.row').length,150);
 const search=document.querySelector('[name=fixesSearch]');search.value='node 199';search.oninput();assert.equal(document.querySelectorAll('.model-fix').length,1);assert.ok(document.querySelector('.model-fix').textContent.includes('Imported 199'));
 const picker=document.querySelector('.model-fix [role=combobox]');picker.onfocus();const names=[...document.querySelectorAll('.model-fix .model-option-name')].map(n=>n.textContent);assert.ok(names.length<=80);picker.value='Seedream V5 Edit';picker.oninput();assert.equal(document.querySelector('.model-fix .model-option-name').textContent,'Seedream V5 Edit');picker.onblur();search.value='';search.oninput();
});
test('background history updates do not close the inline model search while typing',async()=>{
 const search=document.querySelector('.model-fix [role=combobox]');search.onfocus();search.value='nano banana';search.oninput();listeners[0]({type:'changed'});await new Promise(r=>nativeTimeout(r,210));
 assert.ok(search.isConnected);assert.equal(search.value,'nano banana');assert.ok(document.querySelector('.model-fix [role=listbox]').textContent.includes('Nano Banana'));search.onblur();await tick();
});
test('matching names from several nodes share one visible picker and one selection recalculates the group',async()=>{
 state.runs={};state.modelAssignments={};
 addRuns(state,[{workspaceId:'w',fileId:'f',runId:'common-a',nodeId:'common-n1',nodeName:'First node',model:'Imported V5.0 Edit',status:'completed',resultCount:1},{workspaceId:'w',fileId:'f',runId:'common-b',nodeId:'common-n2',nodeName:'Second node',model:'Imported 5 Edit',status:'completed',resultCount:1},{workspaceId:'w2',fileId:'f2',runId:'common-c',nodeId:'common-n3',model:'IMPORTED V5 EDIT',status:'completed',resultCount:1}]);
 await click('Данные');await click('Обновить');await click('Отчёт');assert.equal(document.querySelectorAll('.model-fix').length,1);const box=document.querySelector('.model-fix');assert.match(box.textContent,/Нод: 2 · генераций: 2/);assert.match(box.textContent,/во всех сохранённых файлах/i);assert.match(box.textContent,/нод: 3/i);
 const search=box.querySelector('[role=combobox]');search.onfocus();search.value='Recraft V3';search.oninput();box.querySelector('[role=option]').click();await tick();assert.equal(messages.filter(m=>m.type==='assignModel').at(-1).scope,'name');assert.equal(document.querySelector('.total').firstChild.textContent,'≈ 10');assert.equal(state.modelAssignments[modelAssignmentKey(state.runs['["w2","common-c"]'],'name')],'Recraft V3');
});
test('old Seedream hint is priced while a newer observed version remains discoverable without inheriting its price',async()=>{
 state.runs={};state.modelAssignments={};addRuns(state,[{workspaceId:'w',fileId:'f',runId:'seedream-known',nodeId:'seedream-node',status:'completed',resultCount:1,native:{savedHistory:true,modelHint:'Seedream V5.0 Edit'}},{workspaceId:'w',fileId:'f',runId:'seedream-new',nodeId:'seedream-new-node',model:'Seedream V5.1 Edit',status:'completed',resultCount:1,native:{savedHistory:true}}]);
 await click('Данные');await click('Обновить');await click('Отчёт');assert.equal(document.querySelector('.total').firstChild.textContent,'≈ 4');assert.equal(document.querySelectorAll('.model-fix').length,1);const input=document.querySelector('.model-fix [role=combobox]');input.onfocus();assert.equal(document.querySelector('.model-fix .model-option-name').textContent,'Seedream V5.1 Edit');assert.match(document.querySelector('.model-fix [aria-live]').textContent,/тариф Weavy не получен/);assert.deepEqual(state.modelAssignments,{});input.onblur();
});
test('catalog finds formatted model IDs and retains derived variants in the official-source filter',async()=>{
 await click('Тарифы моделей');const search=document.querySelector('[name=catalogBrowse]');search.value='sora_2_pro';search.oninput();
 const source=document.querySelector('[aria-label="Источник тарифа"]');source.value='official-help';source.onchange();assert.equal(document.querySelector('.catalog-item h3').textContent,'Sora 2 Pro');assert.match(document.querySelector('.catalog-item').textContent,/288/);
});
test('conflicting historical model evidence asks for one generation while source-price conflicts stay visible',async()=>{
 state.runs={};state.modelAssignments={};state.mappings={};
 addRuns(state,[{workspaceId:'w',fileId:'f',runId:'model-conflict',nodeId:'conflicting-node',model:'Seedream V5 Edit',status:'completed',resultCount:1,native:{outputs:[{id:'o',model:'GPT Image 1 Edit',parameters:{}}]}},{workspaceId:'w',fileId:'f',runId:'price-conflict',nodeId:'price-node',model:'Gemini 3 Pro',status:'completed',resultCount:1,parameters:{resolution:'2K'}}]);
 await click('Данные');await click('Обновить');await click('Отчёт');assert.match(document.querySelector('main').textContent,/Источники цены расходятся/);
 const box=document.querySelector('.model-fix');assert.match(box.textContent,/Модель этой генерации/);const input=box.querySelector('[role=combobox]');input.onfocus();input.value='Recraft V3';input.oninput();box.querySelector('[role=option]').click();await tick();assert.equal(messages.filter(m=>m.type==='assignModel').at(-1).scope,'run');
 const corrected=[...document.querySelectorAll('.model-fix')].find(b=>b.textContent.includes('Модель этой генерации'));assert.ok(corrected,'the corrected conflict remains available for another choice');assert.equal(corrected.querySelector('[role=combobox]').value,'Recraft V3');assert.match(corrected.textContent,/Только эта генерация/);
});
test('catalog pagination reaches every entry and resets when searching',async()=>{
 await click('Тарифы моделей');const source=document.querySelector('[aria-label="Источник тарифа"]');source.value='all';source.onchange();const search=document.querySelector('[name=catalogBrowse]');search.value='';search.oninput();
 assert.equal(document.querySelectorAll('.catalog-item').length,150);while(document.querySelector('.catalog-list .load-more'))document.querySelector('.catalog-list .load-more').click();
 assert.ok(document.querySelectorAll('.catalog-item').length>=catalogEntries().length+state.rates.length);assert.equal(document.querySelector('.catalog-list .load-more'),null);
 search.value='seedream';search.oninput();assert.ok(document.querySelectorAll('.catalog-item').length<150);search.value='';search.oninput();assert.equal(document.querySelectorAll('.catalog-item').length,150);
});
test('report pagination exposes groups and generations beyond the first page',async()=>{
 state.runs={};state.modelAssignments={};addRuns(state,Array.from({length:310},(_,i)=>({workspaceId:'w',fileId:'f',runId:'paged-'+i,nodeId:'paged-node-'+i,nodeName:'Paged '+i,model:'Unrecognized model',status:'completed',resultCount:1})));
 await click('Данные');await click('Обновить');await click('Отчёт');await click('По нодам');assert.equal(document.querySelectorAll('#rows>.row').length,150);
 document.querySelector('#rows>.load-more').click();assert.equal(document.querySelectorAll('#rows>.row').length,300);document.querySelector('#rows>.load-more').click();assert.equal(document.querySelectorAll('#rows>.row').length,310);
 const search=document.querySelector('[name=filter]');search.value='Paged 309';search.oninput();assert.equal(document.querySelectorAll('#rows>.row').length,1);search.value='';search.oninput();assert.equal(document.querySelectorAll('#rows>.row').length,150);
 await click('По запускам');assert.equal(document.querySelectorAll('#rows>.row').length,250);document.querySelector('#rows>.load-more').click();assert.equal(document.querySelectorAll('#rows>.row').length,310);
});
test('compact disclosure controls retain calculation facts and selected file count',async()=>{
 assert.equal(document.querySelector('.calculation-details').hasAttribute('open'),false);assert.match(document.querySelector('.calculation-details').textContent,/История: частичная/);
 assert.match(document.querySelector('.file-picker summary').textContent,/1 из/);assert.ok(document.querySelector('.file-picker .file input').checked);
 await click('Настройки');for(const a of document.querySelectorAll('.settings-links a'))assert.ok(document.querySelector(a.getAttribute('href')));
});

test('Any LLM models are searchable in the catalogue and their missing tariffs are never shown as zero',async()=>{
 state.runs={};state.modelAssignments={};addRuns(state,[{workspaceId:'w',fileId:'f',runId:'text-model',nodeId:'any-llm',nodeName:'Any LLM',model:'anthropic/claude-opus-5',status:'completed',resultCount:1,native:{savedHistory:true}}]);
 await click('Данные');await click('Обновить');await click('Отчёт');const box=document.querySelector('.model-fix'),picker=box.querySelector('[role=combobox]');picker.onfocus();picker.value='anthropic/claude-opus-5';picker.oninput();assert.match(box.querySelector('.model-option-name').textContent,/Claude Opus 5/);assert.match(box.querySelector('[aria-live]').textContent,/тариф Weavy не получен/);picker.onblur();
 await click('Тарифы моделей');const source=document.querySelector('[aria-label="Источник тарифа"]');source.value='llm';source.onchange();const search=document.querySelector('[name=catalogBrowse]');for(const query of ['Any LLM','AnyLLM']){search.value=query;search.oninput();assert.ok(document.querySelectorAll('.catalog-item').length>0);}search.value='anthropic/claude-opus-5';search.oninput();const row=document.querySelector('.catalog-item');assert.match(row.querySelector('h3').textContent,/Claude Opus 5/);assert.equal(row.querySelector('.catalog-price').textContent,'Цена не получена');
 [...row.querySelectorAll('button')].find(b=>b.textContent==='Изменить').click();await tick();assert.equal(document.querySelector('[name=unit]').value,'run');assert.equal(document.querySelector('[name=rate]').value,'');document.querySelector('#rateDialog').close();
});
test('catalog price sorting keeps priced models ahead of unknown-price models in both directions',async()=>{
 await click('Тарифы моделей');
 const source=document.querySelector('[aria-label="Источник тарифа"]');source.value='all';source.onchange();
 const search=document.querySelector('[name=catalogBrowse]');search.value='';search.oninput();
 const sort=document.querySelector('[aria-label="Сортировка"]');
 sort.value='price-desc';sort.onchange();
 assert.notEqual(document.querySelector('.catalog-item .catalog-price').textContent,'Цена не получена');
 sort.value='price';sort.onchange();
 assert.notEqual(document.querySelector('.catalog-item .catalog-price').textContent,'Цена не получена');
});
test('settings expose paired sliders with double-click reset, switches, color popover, and copy/paste snapshot',async()=>{
 await click('Настройки');
 const fontNum=document.querySelector('[name=fontSize]'),fontSlider=document.querySelector('[name=fontSize_slider]');
 assert.ok(fontNum&&fontSlider);
 fontNum.value='28';fontNum.dispatchEvent(new window.Event('input',{bubbles:true}));fontNum.dispatchEvent(new window.Event('change',{bubbles:true}));
 await tick();assert.equal(state.settings.fontSize,28);assert.equal(fontSlider.max,'28');
 fontNum.dispatchEvent(new window.Event('dblclick',{bubbles:true}));assert.equal(state.settings.fontSize,28);
 fontSlider.dispatchEvent(new window.Event('dblclick',{bubbles:true}));await tick();assert.equal(state.settings.fontSize,14);assert.equal(fontSlider.max,'22');
 assert.equal(document.querySelector('[name=dock]').getAttribute('role'),'switch');
 assert.ok(document.querySelector('.color-control .color-swatch'));
 await click('Копировать настройки');const snap=JSON.parse(copied);assert.equal(snap.schemaVersion,1);assert.equal(snap.general.fontSize,14);
});
test('pre-flight estimator calculates batch cost and budget meter reflects threshold alerts',async()=>{
 await click('Тарифы моделей');
 const search=document.querySelector('[name=catalogBrowse]');search.value='Recraft V3';search.oninput();
 await click('В смету');
 const countNum=document.querySelector('[name=estimatorCount]');countNum.value='6';countNum.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.ok(document.querySelector('.estimator-card .money-result').textContent.includes('30'));
 await click('+ В смету');assert.ok(document.querySelector('.estimator-plan-list').textContent.includes('Итого по смете: 30'));
 state.runs={};addRuns(state,[{workspaceId:'w',fileId:'f',runId:'b1',nodeId:'n1',model:'Recraft V3',status:'completed',resultCount:1,events:[{id:'txb',kind:'debit',credits:90}]}]);
 await click('Данные');await click('Обновить');await click('Отчёт');
 const budgetInput=document.querySelector('[name=budget]');budgetInput.value='100';await click('Сохранить бюджет');
 const meter=document.querySelector('.budget');assert.ok(meter.classList.contains('is-warn'));assert.ok(meter.textContent.includes('90%'));
});

test('Wave 2: estimator templates, search filter, item steppers, budget guardrail, and negative budget validation work end-to-end',async()=>{
 const budgetInput=document.querySelector('[name=budget]');
 budgetInput.value='-25';await click('Сохранить бюджет');
 assert.equal(budgetInput.getAttribute('aria-invalid'),'true');
 assert.equal(state.budgets['["[\\"w\\",\\"f\\"]"]'],100);

 await click('Тарифы моделей');
 // Quick project chips include Recraft V3 from active file
 const quickRow=document.querySelector('.estimator-quick-row');
 assert.ok(quickRow && quickRow.textContent.includes('Recraft V3'));

 // Budget guardrail inside estimator shows projected over-budget warning (90 spent + 30 planned = 120 / 100)
 const estBudget=document.querySelector('.estimator-budget-wrap .budget');
 assert.ok(estBudget && estBudget.classList.contains('is-over'));
 assert.match(estBudget.textContent,/120 \/ 100/);

 // Stepper increments item count cleanly and updates total + guardrail
 const plusBtn=document.querySelector('.plan-item-controls button[aria-label^="Увеличить"]');
 assert.ok(plusBtn);
 plusBtn.click();await tick();
 assert.ok(document.querySelector('.estimator-plan-list').textContent.includes('Итого по смете: 35'));

 // Filter narrows estimator model select
 const estSearch=document.querySelector('[name=estimatorSearch]');
 estSearch.value='seedream v5 edit';estSearch.oninput();
 assert.ok([...document.querySelectorAll('[name=estimatorModel] option')].some(o=>o.value==='Seedream V5 Edit'));

 // Load built-in workflow template and save custom template
 await click('Раскадровка (12 кадр.)');
 assert.ok(document.querySelectorAll('.plan-item').length===2);
 const tplInput=document.querySelector('[name=estimatorTplName]');
 tplInput.value='Мой пайплайн';
 await click('+ Шаблон');
 assert.equal(state.settings.estimatorTemplates.length,1);
 assert.equal(state.settings.estimatorTemplates[0].name,'Мой пайплайн');
 const remove=document.querySelector('.estimator-templates .preset-del-btn');
 const original=chrome.runtime.sendMessage;
 let deletes=0;
 chrome.runtime.sendMessage=async m=>{
  if(m.settings?.estimatorTemplates){
   deletes++;
   assert.deepEqual(m.expected.estimatorTemplates,state.settings.estimatorTemplates);
   return {error:'Template changed'};
  }
  return original(m);
 };
 try{
  remove.click();remove.click();await tick();
  assert.equal(deletes,1);
  assert.equal(remove.disabled,false);
  assert.match(document.querySelector('#message').textContent,/Template changed/);
  assert.equal(state.settings.estimatorTemplates.length,1);
 }finally{chrome.runtime.sendMessage=original;}
});

test('Wave 2: command palette opens via topbar button or Ctrl+K, filters presets/views, and executes',async()=>{
 const cmdBtn=document.querySelector('#commandPaletteBtn');
 assert.ok(cmdBtn);
 cmdBtn.click();await tick();
 let dlg=document.querySelector('dialog.cmd-dialog');
 assert.ok(dlg && dlg.open);
 const input=dlg.querySelector('.cmd-input');
 input.value='Glass';input.dispatchEvent(new window.Event('input',{bubbles:true}));
 const enterEv=new window.Event('keydown',{bubbles:true});
 enterEv.key=enterEv.code='Enter';enterEv.preventDefault=()=>{};
 input.dispatchEvent(enterEv);
 await tick();
 assert.equal(state.settings.appearance.dockBlur,18);
 assert.equal(document.querySelector('dialog.cmd-dialog'),null);

 // Ctrl+K opens palette and switches to Settings
 const ctrlK=new window.Event('keydown',{bubbles:true});
 ctrlK.key='k';ctrlK.code='KeyK';ctrlK.ctrlKey=true;ctrlK.preventDefault=()=>{};
 document.dispatchEvent(ctrlK);await tick();
 dlg=document.querySelector('dialog.cmd-dialog');
 assert.ok(dlg && dlg.open);
 const i2=dlg.querySelector('.cmd-input');
 i2.value='Настройки и оформление';i2.dispatchEvent(new window.Event('input',{bubbles:true}));
 i2.dispatchEvent(enterEv);
 await tick();
 assert.ok(document.querySelector('#general-settings'));
});

test('Wave 3: layout-independent KeyboardEvent.code shortcuts work on Russian layout and pending settings flush on tab switch',async()=>{
 await click('Отчёт');
 // Ctrl+KeyK with Russian key 'л' opens Command Palette
 const ruCtrlK=new window.Event('keydown',{bubbles:true,cancelable:true});
 ruCtrlK.key='л';ruCtrlK.code='KeyK';ruCtrlK.ctrlKey=true;
 document.dispatchEvent(ruCtrlK);await tick();
 const dlg=document.querySelector('dialog.cmd-dialog');
 assert.ok(dlg && dlg.open);
 dlg.close();await tick();

 // Slash ('/' or Russian '.') focuses active search input
 const search=document.querySelector('[name=filter]');
 let focused=false;search.focus=()=>{focused=true;};search.select=()=>{};
 const ruSlash=new window.Event('keydown',{bubbles:true,cancelable:true});
 ruSlash.key='.';ruSlash.code='Slash';
 document.dispatchEvent(ruSlash);
 assert.equal(focused,true);

 // Typing title in Settings and immediately switching tabs flushes pending patch
 await click('Настройки');
 const titleInput=document.querySelector('[name=title]');
 titleInput.value='WEAVY PRO';
 titleInput.dispatchEvent(new window.Event('input',{bubbles:true}));
 await click('Отчёт');
 await tick();
 assert.equal(state.settings.title,'WEAVY PRO');
});

test('Wave 3.2: negative currency inputs mark aria-invalid without overwriting valid settings',async()=>{
 await click('Настройки');
 const prevUsd=state.settings.usdPer10k;
 const usdInput=document.querySelector('[name=usdPer10k]');
 usdInput.value='-10';
 usdInput.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.equal(usdInput.getAttribute('aria-invalid'),'true');
 usdInput.dispatchEvent(new window.Event('change',{bubbles:true}));
 await tick();
 assert.equal(state.settings.usdPer10k,prevUsd);
 usdInput.value='95';
 usdInput.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.equal(usdInput.hasAttribute('aria-invalid'),false);
 usdInput.dispatchEvent(new window.Event('change',{bubbles:true}));
 await tick();
 assert.equal(state.settings.usdPer10k,95);
});

test('Wave 4: time-window & status quick-filter chips, pace strip, daily breakdown, and command palette filters work end-to-end',async()=>{
 const todayIso=new Date().toISOString();
 const weekIso=new Date(Date.now()-3*86400000).toISOString();
 const oldIso=new Date(Date.now()-45*86400000).toISOString();
 state.runs={};state.modelAssignments={};state.rates=[];
 addRuns(state,[
  {workspaceId:'w',fileId:'f',runId:'w4-today',nodeId:'n1',nodeName:'Today Node',model:'Recraft V3',status:'completed',createdAt:todayIso,events:[{id:'tx-t1',kind:'debit',credits:25}]},
  {workspaceId:'w',fileId:'f',runId:'w4-week',nodeId:'n2',nodeName:'Week Node',model:'Seedream V5 Edit',status:'completed',createdAt:weekIso,resultCount:1},
  {workspaceId:'w',fileId:'f',runId:'w4-old',nodeId:'n3',nodeName:'Old Node',model:'Unknown Custom',status:'completed',createdAt:oldIso,resultCount:1}
 ]);
 await click('Данные');await click('Обновить');await click('Отчёт');

 // Pace strip shows Today & 7d metrics in Hero; daily breakdown renders in details
 const pace=document.querySelector('.pace-strip');
 assert.ok(pace&&pace.textContent.includes('Сегодня: 25 кр.')&&pace.textContent.includes('7 дн.: ≈ 29 кр.'));
 assert.ok(document.querySelector('.daily-spend')&&document.querySelectorAll('.daily-row').length>=2);

 // Clicking 'Сегодня' chip & 'По моделям' tab preserves focus on the re-rendered control
 const prevFocus=window.HTMLElement.prototype.focus;
 let activeEl=document.body;
 const prevDesc=Object.getOwnPropertyDescriptor(document,'activeElement');
 Object.defineProperty(document,'activeElement',{get:()=>activeEl,configurable:true});
 window.HTMLElement.prototype.focus=function(){activeEl=this;};
 try{
  const todayChip=button('Сегодня');
  todayChip.focus();
  assert.equal(activeEl?.dataset?.periodId,'today');
  todayChip.click();await tick();
  assert.equal(activeEl?.dataset?.periodId,'today');
  assert.ok(activeEl!==todayChip,'new re-rendered chip receives focus');
  assert.equal(document.querySelector('.total').firstChild.textContent,'25');
  assert.ok(document.querySelector('.hero').textContent.includes('сегодня'));

  const modelTab=button('По моделям');
  modelTab.focus();
  modelTab.click();await tick();
  assert.equal(activeEl?.dataset?.groupId,'models');
  assert.ok(activeEl!==modelTab,'new re-rendered tab receives focus');
  const nodeTab=button('По нодам');
  nodeTab.click();await tick();
 }finally{
  window.HTMLElement.prototype.focus=prevFocus;
  if(prevDesc)Object.defineProperty(document,'activeElement',prevDesc);
  else delete document.activeElement;
 }

 // Clicking '7 дн.' chip shows 29 (25 actual + 4 Seedream estimate)
 await click('7 дн.');
 assert.equal(document.querySelector('.total').firstChild.textContent,'≈ 29');

 // Reset back to 'Всё время' via Command Palette filter command
 document.querySelector('#commandPaletteBtn').click();await tick();
 const dlg=document.querySelector('dialog.cmd-dialog');
 assert.ok(dlg&&dlg.open);
 const inp=dlg.querySelector('.cmd-input');
 inp.value='за всё время';inp.dispatchEvent(new window.Event('input',{bubbles:true}));
 const enterEv=new window.Event('keydown',{bubbles:true});enterEv.key=enterEv.code='Enter';enterEv.preventDefault=()=>{};
 inp.dispatchEvent(enterEv);await tick();
 assert.equal(document.querySelector('.total').firstChild.textContent,'≈ 29');
 assert.ok(document.querySelector('.hero').textContent.includes('сохранённая история'));
 assert.ok(document.querySelector('.hero').textContent.includes('1 записей без оценки'));

 // Status chip 'Списания (1)' filters rows cleanly to actual debit runs only
 const actualChip=[...document.querySelectorAll('.filter-chip')].find(b=>b.textContent.startsWith('Списания'));
 assert.ok(actualChip);
 actualChip.click();await tick();
 const rowsText=document.querySelector('#rows').textContent;
 assert.ok(rowsText.includes('Today Node'));
 assert.ok(!rowsText.includes('Old Node'));
});

test('Catalog Slash shortcut focuses visible catalogBrowse when estimator is closed and skips shortcuts while color popover is open',async()=>{
 await click('Тарифы моделей');
 const est=document.querySelector('.estimator-card');
 assert.ok(est);
 est.removeAttribute('open');
 const browse=document.querySelector('[name=catalogBrowse]');
 const estSearch=document.querySelector('[name=estimatorSearch]');
 let focusedName=null;
 browse.focus=()=>{focusedName='catalogBrowse';};browse.select=()=>{};
 estSearch.focus=()=>{focusedName='estimatorSearch';};estSearch.select=()=>{};
 const slashClosed=new window.Event('keydown',{bubbles:true,cancelable:true});
 slashClosed.key='.';slashClosed.code='Slash';
 document.dispatchEvent(slashClosed);
 assert.equal(focusedName,'catalogBrowse');

 // When estimator <details> is open ([open] attribute), Slash focuses the first visible search input.
 est.setAttribute('open','');
 focusedName=null;
 const slashOpen=new window.Event('keydown',{bubbles:true,cancelable:true});
 slashOpen.key='/';slashOpen.code='Slash';
 document.dispatchEvent(slashOpen);
 assert.equal(focusedName,'estimatorSearch');
 est.removeAttribute('open');

 // The open picker owns the keyboard, including Ctrl+K.
 await click('Настройки');
 const swatch=document.querySelector('#dock-appearance .color-swatch');
 assert.ok(swatch);
 swatch.click();await tick();
 const pop=document.querySelector('.color-popover:not([hidden])');
 assert.ok(pop);
 const pill=pop.querySelector('.mini-pill');
 const d1=new window.Event('keydown',{bubbles:true,cancelable:true});
 d1.key='1';d1.code='Digit1';
 pill.dispatchEvent(d1);await tick();
 assert.equal(document.querySelector('button[data-view][aria-current=page]')?.dataset?.view,'settings');
 assert.ok(document.querySelector('.color-popover:not([hidden])'));

 const keyI=new window.Event('keydown',{bubbles:true,cancelable:true});
 keyI.key='i';keyI.code='KeyI';
 pill.dispatchEvent(keyI);await tick();
 assert.equal(document.querySelector('dialog[open]'),null);

 const ctrlK=new window.Event('keydown',{bubbles:true,cancelable:true});
 ctrlK.key='л';ctrlK.code='KeyK';ctrlK.ctrlKey=true;
 pill.dispatchEvent(ctrlK);await tick();
 assert.equal(ctrlK.defaultPrevented,false);
 assert.equal(document.querySelector('dialog.cmd-dialog'),null);
 assert.equal(pop.hidden,false);
 pill.dispatchEvent(Object.assign(new window.Event('keydown',{bubbles:true,cancelable:true}),{code:'Escape'}));
 assert.equal(document.querySelector('.color-popover:not([hidden])'),null);
});

test('panel shortcuts leave IME, editable targets and open model pickers alone',async()=>{
 const press=(target,fields)=>{
  const e=Object.assign(new window.Event('keydown',{bubbles:true,cancelable:true}),fields);
  target.dispatchEvent(e);
  assert.equal(e.defaultPrevented,false);
  assert.equal(document.querySelector('dialog.cmd-dialog'),null);
 };
 const ctrlK={key:'л',code:'KeyK',ctrlKey:true};
 await click('Настройки');
 for(const props of [{keyCode:229},{isComposing:true},{repeat:true},{code:''}])press(document.body,{...ctrlK,...props});
 press(document.querySelector('input[name=title]'),ctrlK);
 for(const attr of ['contenteditable','role']){
  const field=document.createElement('div'),child=document.createElement('span');
  field.setAttribute(attr,attr==='role'?'textbox':'plaintext-only');
  field.append(child);document.body.append(field);
  press(child,ctrlK);
  press(child,{code:'Digit1'});
  field.remove();
 }
 press(document.body,{keyCode:229,code:'Digit1'});
 assert.ok(document.querySelector('#general-settings'));
 const picker=document.createElement('div');
 picker.className='model-options';document.body.append(picker);
 press(document.body,ctrlK);press(document.body,{code:'Digit1'});picker.remove();
});

test('manual project selection survives background changes without a tab context',async()=>{
 const original=chrome.runtime.sendMessage;
 chrome.runtime.sendMessage=async m=>m.type==='get'?{...await original(m),context:null}:original(m);
 try{
  await click('Отчёт');
  const refresh=async()=>{listeners[0]({type:'changed'});await new Promise(r=>nativeTimeout(r,240));};
  await refresh();
  const file=document.querySelector('.files input');
  file.checked=true;file.onchange();
  assert.ok(document.querySelector('.files input').checked);
  await refresh();
  assert.ok(document.querySelector('.files input').checked);
 }finally{chrome.runtime.sendMessage=original;}
});

test('a late report refresh cannot rebuild a newly opened settings form',async()=>{
 await click('Отчёт');
 const original=chrome.runtime.sendMessage;
 const started=Promise.withResolvers(),reply=Promise.withResolvers();
 chrome.runtime.sendMessage=async m=>{
  if(m.type!=='get')return original(m);
  const result=await original(m);
  started.resolve();
  await reply.promise;
  return result;
 };
 try{
  listeners[0]({type:'changed'});
  await started.promise;
  await click('Настройки');
  const input=document.querySelector('[name=fontSize]');
  input.value='-';input.dispatchEvent(new window.Event('input'));
  reply.resolve();await tick();
  assert.ok(input.isConnected);
  assert.equal(document.querySelector('[name=fontSize]').value,'-');
 }finally{reply.resolve();chrome.runtime.sendMessage=original;}
});

test('switching themes during a dock edit keeps the final pending geometry',async()=>{
 await click('Настройки');
 const slider=document.querySelector('[name=borderRadius_slider]');
 const radius=state.settings.appearance.borderRadius===17?19:17;
 slider.value=String(radius);
 slider.dispatchEvent(new window.Event('input'));
 document.querySelector('#theme').click();
 await tick();
 assert.equal(state.settings.appearance.borderRadius,radius);
 assert.equal(document.querySelector('[name=borderRadius]').value,String(radius));
});

test('preset changes appear only after acknowledgement and never evict a saved style at capacity',async()=>{
 const previous=state.settings.customPresets,original=chrome.runtime.sendMessage;
 const refresh=async()=>{listeners[0]({type:'changed'});await new Promise(r=>nativeTimeout(r,240));await click('Настройки');};
 try{
  state.settings.customPresets=[];
  await refresh();
  chrome.runtime.sendMessage=async m=>m.settings?.customPresets?{error:'Storage unavailable'}:original(m);
  await click('+ В пресеты');
  assert.ok(!document.querySelector('#dock-appearance .custom-preset-chip'));
  assert.match(document.querySelector('#message').textContent,/Storage unavailable/);
  chrome.runtime.sendMessage=original;
  await click('+ В пресеты');
  assert.equal(state.settings.customPresets.length,1);
  assert.deepEqual(messages.filter(m=>m.settings?.customPresets).at(-1).expected.customPresets,[]);
  chrome.runtime.sendMessage=async m=>m.settings?.customPresets?{error:'Storage unavailable'}:original(m);
  document.querySelector('#dock-appearance .preset-del-btn').click();await tick();
  assert.ok(document.querySelector('#dock-appearance .custom-preset-chip'));
  chrome.runtime.sendMessage=original;
  state.settings.customPresets=Array.from({length:20},(_,i)=>({id:'custom-'+i,name:'Test '+i,values:state.settings.appearance}));
  await refresh();
  const count=messages.filter(m=>m.settings?.customPresets).length;
  await click('+ В пресеты');
  assert.match(document.querySelector('#message').textContent,/20/);
  assert.equal(messages.filter(m=>m.settings?.customPresets).length,count);
  assert.equal(state.settings.customPresets[0].id,'custom-0');
 }finally{chrome.runtime.sendMessage=original;state.settings.customPresets=previous;await refresh();}
});

test('a late appearance reply cannot delay the last write across pagehide',async()=>{
 await click('Настройки');
 const original=chrome.runtime.sendMessage;
 const writes=[];
 let release;
 chrome.runtime.sendMessage=async m=>{
  if(m.settings?.appearance){
   writes.push(m.settings.appearance.borderRadius);
   if(writes.length===1)await new Promise(r=>release=r);
  }
  return {ok:true};
 };
 try{
  const slider=document.querySelector('[name=borderRadius_slider]');
  slider.value='12';slider.dispatchEvent(new window.Event('change'));
  slider.value='13';slider.dispatchEvent(new window.Event('input'));
  window.dispatchEvent(Object.assign(new window.Event('pagehide'),{persisted:true}));
  assert.deepEqual(writes,[12,13]);
  release();await tick();
  slider.value='15';slider.dispatchEvent(new window.Event('input'));
  window.dispatchEvent(Object.assign(new window.Event('pagehide'),{persisted:true}));
  assert.deepEqual(writes,[12,13,15]);
 }finally{release?.();chrome.runtime.sendMessage=original;}
});
