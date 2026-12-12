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

const dateText = d => d.label ? d.label+'–'+d.end : d.date.slice(8)+'.'+d.date.slice(5,7);
const dayText = d => dateText(d)+' · '+spendLabel(d);

export function sparkline(days, note, caption) {
  const chart=element('div','week-chart');
  chart.setAttribute('role','group');
  chart.setAttribute('aria-label',caption);
  const svg=svgElement('svg',{class:'burn-line',viewBox:'0 0 280 42','aria-hidden':'true',focusable:'false'});
  chart.append(svg);
  svg.append(svgElement('path',{class:'burn-base',d:'M20 36 H260'}));
  const peak=Math.max(0,...days.map(d=>Number.isFinite(d.credits)?d.credits:0));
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
    note.textContent=days[index]?dayText(days[index]):fallback;
  }
  days.forEach((d,i)=>{
    const x=20+i*40, priced=Number.isFinite(d.credits);
    const y=priced && peak?36-30*(d.credits/peak):36;
    const state=priced?(d.credits===0?'zero':'priced'):d.runs?'unknown':'empty';
    let dot;
    if (priced) {
      path+=(connected?' L':' M')+x+' '+y.toFixed(3);
      dot=svgElement('circle',{cx:x,cy:y,r:2.6,class:'burn-dot'+(d.hasEstimate?' is-estimate':'')});
      svg.append(dot);
    }
    connected=priced;
    const button=element('button','day-column');
    button.type='button';
    button.dataset.state=state;
    button.setAttribute('aria-label',dayText(d));
    const label=d.label||d.date.slice(8);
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

export function paceView(p,trend=null) {
  const box=element('div','runway');
  const days=trend?.days||p.days;
  const caption=trend?'Расход за интервалы по '+trend.minutes+' мин.':'Расход за семь календарных дней, включая сегодня';
  if (!trend) {
    const metrics=element('div','runway-metrics');
    for(const [label,n] of [['В день · 7 дн.',p.daily],['За запуск',p.perRun]]) {
      const cell=element('div','runway-stat');
      cell.append(element('span','',label),element('strong','',n===null?'—':'≈ '+formatCredits(n)+' кр.'));
      metrics.append(cell);
    }
    box.append(metrics);
  } else box.classList.add('session-trend');
  const note=element('div','runway-note',trend?caption:paceHint(p));
  box.append(sparkline(days,note,caption),note);
  const explain=element('details','pace-info');
  if (trend) {
    explain.append(element('summary','','Как считается сессия'),
      element('p','','Учитываются новые запуски с датой, впервые замеченные в проекте после подключения вкладки. Если запуск виден в нескольких вкладках, он относится к первой. Импорт и старая история не добавляют расход сессии.'),
      element('p','','При закрытии вкладки её затраты остаются в сессии до перезапуска браузера или перезагрузки расширения. График разбит на семь интервалов до текущего момента.'));
  } else {
    explain.append(element('summary','','Как рассчитан темп'),
      element('p','','Сумма по доступным записям за 7 календарных дней, включая сегодня, делится на 7. За запуск — среднее по записям с ценой. Для диапазонов берём середину. День без записей не подтверждает нулевой расход.'),
      element('p','','Прогноз использует остаток бюджета за весь период. Нужны два дня с ценой, положительный темп и записи без пропусков цены и даты. История Weavy может быть неполной.'));
    if(p.change!==null)explain.append(element('p','','Изменение к прошлым 7 дням — '+(p.change>0?'+':'')+formatCredits(p.change)+'%.'));
  }
  explain.append(element('p','','Закрашенная точка — факт, контур — оценка. Пропуск означает отсутствие цены или записей. Стрелки ← → показывают значения.'));
  for (const d of days) explain.append(element('div','day-detail',dayText(d)));
  box.append(explain);
  return box;
}
