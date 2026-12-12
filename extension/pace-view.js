import {capLevel} from './budget.js';
const numbers = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:2});
export const formatCredits = n => !Number.isFinite(n) ? '—' :
  (n > 0 && n < 0.01 ? '<0,01' : numbers.format(n));
export function spendLabel(b) {
  if (!b.runs) return 'нет записей';
  if (!Number.isFinite(b.credits)) return 'нет цены';
  return (b.hasEstimate ? '≈ ' : '') + formatCredits(b.credits) + ' кр.' + (b.unknown ? ' + ?' : '');
}
export function paceHint(p) {
  if (p.risk === 'over') return 'Сверх бюджета на ' + formatCredits(-p.remaining) + ' кр.';
  if (p.risk === 'range') return 'Верхняя оценка выше бюджета';
  if (p.risk === 'spent') return 'Бюджет исчерпан';
  if (p.runway !== null) return 'Остатка хватит ≈ на ' + formatCredits(p.runway) + ' дн.';
  if (p.partial) return [p.all.unknown && 'без цены ' + p.all.unknown, p.undatedRuns && 'без даты ' + p.undatedRuns, p.future && 'будущих ' + p.future].filter(Boolean).join(' · ');
  if (p.remaining !== null && p.measuredDays < 2) return 'Для прогноза нужны расходы за два дня';
  if (p.change !== null) return (p.change>0 ? '+' : '') + formatCredits(p.change) + '% к предыдущим 7 дням';
  return 'Дней с расчётом за неделю — ' + p.measuredDays;
}

const element = (tag, cls, label) => {
  const node=document.createElement(tag);
  node.className=cls;
  if(label!=null) node.textContent=label;
  return node;
};

const svgElement = (tag,attrs) => {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v));
  return node;
};

const shortDate = date => date.slice(8)+'.'+date.slice(5,7);
const dateText = d => d.label ? d.label+'–'+d.end : shortDate(d.date)+(d.endDate?'–'+shortDate(d.endDate):'');
const dayText = d => dateText(d)+' · '+spendLabel(d);

export function sparkline(days, note, caption, prior=[], cap=null, threshold=80) {
  const chart=element('div','week-chart');
  chart.setAttribute('role','group');
  chart.setAttribute('aria-label',caption);
  const svg=svgElement('svg',{class:'burn-line',viewBox:'0 0 280 42','aria-hidden':'true',focusable:'false'});
  chart.append(svg);
  chart.style.gridTemplateColumns='repeat('+days.length+',minmax(0,1fr))';
  const position = i => (i+.5)*280/days.length;
  svg.append(svgElement('path',{class:'burn-base',d:'M'+position(0)+' 36 H'+position(days.length-1)}));
  const peak=Math.max(0,...[...days,...prior].map(d=>Number.isFinite(d.credits)?d.credits:0));
  const height = d => peak ? 36-30*(d.credits/peak) : 36;
  let previousPath='', join=false;
  prior.forEach((d,i)=>{
    if (!Number.isFinite(d.credits)) { join=false; return; }
    const x=position(i), y=height(d);
    previousPath+=(join?' L':' M')+x+' '+y.toFixed(3);
    svg.append(svgElement('rect',{x:x-2,y:y-2,width:4,height:4,class:'burn-prior-dot'}));
    join=true;
  });
  if(previousPath)svg.append(svgElement('path',{class:'burn-prior',d:previousPath.trim()}));
  const comparison = i => dayText(days[i])+(prior[i]?' / '+dayText(prior[i]):'');
  const line=svgElement('path',{class:'burn-path'});
  svg.append(line);
  let path='', connected=false;
  const nodes=[];
  const fallback=note.textContent;
  function show(index) {
    nodes.forEach(({button,dot},i)=>{
      button.classList.toggle('is-current',i===index);
      dot?.setAttribute('r',i===index?'4.2':'2.6');
    });
    note.textContent=days[index]?comparison(index):fallback;
  }
  days.forEach((d,i)=>{
    const x=position(i), priced=Number.isFinite(d.credits);
    const y=priced ? height(d) : 36;
    const c=d.cumulative;
    const level=c && capLevel(cap,c.credits,c.high,c.unknown,threshold);
    const state=priced?(d.credits===0?'zero':'priced'):d.runs?'unknown':'empty';
    let dot;
    if (priced) {
      path+=(connected?' L':' M')+x+' '+y.toFixed(3);
      dot=svgElement('circle',{cx:x,cy:y,r:2.6,class:'burn-dot'+(d.hasEstimate?' is-estimate':'')});
      if(level)dot.setAttribute('data-level',level);
      svg.append(dot);
    }
    connected=priced;
    const button=element('button','day-column');
    button.type='button';
    button.dataset.state=state;
    const status=level && priced ? ' · '+({ok:'в пределах бюджета',warn:'риск по бюджету',over:'лимит достигнут'})[level] : '';
    button.setAttribute('aria-label',comparison(i)+status);
    const label=d.label||d.date.slice(8)+(d.endDate?'–'+d.endDate.slice(8):'');
    button.append(element('small','',label+(d.unknown?' ?':'')));
    button.tabIndex=i===days.length-1?0:-1;
    nodes.push({button,dot});
    const select=()=>{
      for (const n of nodes) n.button.tabIndex=n.button===button?0:-1;
      show(i);
    };
    button.addEventListener('focus',select);
    button.addEventListener('click',select);
    button.addEventListener('pointerenter',()=>show(i));
    button.addEventListener('keydown',e=>{
      if (e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing) return;
      const next={ArrowLeft:Math.max(i-1,0),ArrowRight:Math.min(i+1,days.length-1),Home:0,End:days.length-1}[e.code||e.key];
      if (!Number.isInteger(next)) return;
      e.preventDefault();
      nodes[next].button.focus();
    });
    chart.append(button);
  });
  line.setAttribute('d',path.trim());
  chart.addEventListener('pointerleave',()=>show(nodes.findIndex(n=>n.button===document.activeElement)));
  chart.addEventListener('focusout',e=>{ if (!chart.contains(e.relatedTarget)) show(-1); });
  return chart;
}

// Local to the open document. Switching the chart never changes the
// underlying project selection, report period, session or export scope.
let period = 7;

function changeLabel(value) {
  if (!Number.isFinite(value)) return '';
  if (!value) return '0%';
  return (value>0?'+':'−')+formatCredits(Math.abs(value))+'%';
}

export function paceView(p,trend=null,threshold=80) {
  const box=element('div','runway');
  if (trend) {
    box.classList.add('session-trend');
    const caption='Расход за интервалы по '+trend.minutes+' мин.';
    const note=element('div','runway-note',caption);
    box.append(sparkline(trend.days,note,caption),note,details(trend.days,true));
    return box;
  }
  const header=element('div','trend-head');
  const controls=element('div','trend-period');
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','Период сравнения расходов');
  const buttons=[7,30].map(n=>{
    const button=element('button','',n+' дней');
    button.type='button';
    button.setAttribute('aria-label','Сравнить два периода по '+n+' дней');
    button.dataset.reportAction='trend'+n;
    button.addEventListener('click',()=>{period=n;draw();});
    button.addEventListener('keydown',e=>{
      if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowRight','ArrowLeft'].includes(e.code))return;
      e.preventDefault();
      const other=buttons[n===7?1:0];
      other.focus();other.click();
    });
    controls.append(button);
    return button;
  });
  const metrics=element('div','runway-metrics');
  const graph=element('div','trend-plot');
  header.append(controls,metrics);
  box.append(header,graph);
  function draw(){
    const monthly=period===30;
    const days=monthly?p.monthDays:p.days, prior=monthly?p.priorMonthDays:p.priorDays;
    const current=monthly?p.month:p.week, previous=monthly?p.priorMonth:p.previous;
    const caption='Последние '+period+' дн. и предыдущие '+period+' дн.';
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(monthly===!!i)));
    metrics.replaceChildren();
    for(const [label,n] of [['В день',current.priced?current.credits/period:null],
      ['За запуск',current.priced?current.credits/current.priced:null]]) {
      const cell=element('div','runway-stat');
      cell.append(element('span','',label),element('strong','',n===null?'—':'≈ '+formatCredits(n)+' кр.'));
      metrics.append(cell);
    }
    const legend=element('div','trend-legend');
    legend.setAttribute('aria-live','polite');
    legend.append(element('strong','',spendLabel(current)),element('span','','ранее '+spendLabel(previous)));
    const delta=changeLabel(monthly?p.monthChange:p.change);
    if (delta)legend.append(element('b','trend-change',delta));
    const note=element('div','runway-note',monthly?'По 5 дней · последние 30 дн. и предыдущие 30 дн.':paceHint(p));
    const expanded=graph.querySelector('details')?.open;
    const explain=details(days,false,prior,p,threshold);
    if(expanded)explain.open=true;
    graph.replaceChildren(legend,sparkline(days,note,caption,prior,p.cap,threshold),note,explain);
  }
  draw();
  return box;
}

function details(days, trend, prior, p, threshold) {
  const explain=element('details','pace-info');
  if (trend) {
    explain.append(element('summary','','Как считается сессия'),
      element('p','','Учитываются новые запуски с датой, впервые замеченные в проекте после подключения вкладки. Если запуск виден в нескольких вкладках, он относится к первой. Импорт и старая история не добавляют расход сессии.'),
      element('p','','При закрытии вкладки её затраты остаются в сессии до перезапуска браузера или перезагрузки расширения. График разбит на семь интервалов до текущего момента.'));
  } else {
    explain.append(element('summary','','Как рассчитан темп'),
      element('p','','Расход за '+period+' календарных дней, включая сегодня, делится на '+period+'. За запуск — среднее по записям с ценой. Для диапазонов берём середину. День без записей не подтверждает нулевой расход.'),
      element('p','','Пунктир и квадраты показывают предыдущие '+period+' дней в том же масштабе. Сегодняшний день ещё не завершён. Процент скрыт при неполных данных или нулевой базе.'),
      element('p','','Прогноз использует остаток бюджета за весь период. Нужны два дня с ценой, положительный темп и записи без пропусков цены и даты. История Weavy может быть неполной.'));
    if(p.cap!=null)explain.append(element('p','',p.undatedRuns||p.future?'Цвет лимита отключён из-за пропусков или будущих дат.':
      'Цвет точки учитывает весь расход на конец интервала. Зелёный — ниже порога, жёлтый — от '+formatCredits(threshold)+'%, при риске или неизвестной цене, красный — лимит достигнут.'));
  }
  explain.append(element('p','','Закрашенная точка — факт, контур — оценка. Пропуск означает отсутствие цены или записей. Стрелки ← → показывают значения.'));
  days.forEach((d,i)=>explain.append(element('div','day-detail',dayText(d)+(prior?.[i]?' / '+dayText(prior[i]):''))));
  return explain;
}

export function budgetLabel(a,compact=false) {
  const amount=formatCredits(Math.abs(a.remaining));
  const percent=a.pct===null?'':formatCredits(a.pct)+'%';
  const label={
    unpriced:'Нет расчёта',
    spent:'Лимит исчерпан',
    over:(compact?'Сверх ':'Сверх бюджета ')+amount+' кр.',
    range:compact?'Риск':'Верхняя граница достигает лимита',
    partial:'Без цены · '+a.unknown,
    threshold:compact?'Порог':'Достигнут порог '+formatCredits(a.threshold)+'%',
    safe:compact?'Остаток '+amount:'Остаток '+amount+' кр.'
  }[a.reason];
  return [label,percent].filter(Boolean).join(' · ');
}
