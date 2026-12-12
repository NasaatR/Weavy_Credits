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

export function paceView(p) {
  const box=element('div','runway');
  const metrics=element('div','runway-metrics');
  for(const [label,n] of [['В день · 7 дн.',p.daily],['За запуск',p.perRun]]) {
    const cell=element('div','runway-stat');
    cell.append(element('span','',label),element('strong','',n===null?'—':'≈ '+formatCredits(n)+' кр.'));
    metrics.append(cell);
  }
  const chart=element('div','week-chart');
  chart.setAttribute('role','list');
  chart.setAttribute('aria-label','Расход за семь календарных дней, включая сегодня');
  const peak=Math.max(0,...p.days.map(d=>d.credits??0));
  for (const d of p.days) {
    const item=element('span','day-column');
    item.setAttribute('role','listitem');
    const label=d.date.slice(8)+'.'+d.date.slice(5,7)+' · '+spendLabel(d);
    item.title=label;
    item.setAttribute('aria-label',label);
    const fill=element('i','day-fill');
    fill.style.setProperty('--level', (d.credits>0?Math.max(.09,d.credits/peak):0).toString());
    item.dataset.state=d.credits>0?'priced':d.credits===0?'zero':d.runs?'unknown':'empty';
    item.append(fill,element('small','',d.unknown?'?':d.date.slice(8)));
    chart.append(item);
  }
  box.append(metrics,chart,element('div','runway-note',paceHint(p)));
  const explain=element('details','pace-info');
  explain.append(element('summary','','Как рассчитан темп'),
    element('p','','Сумма по доступным записям за 7 календарных дней, включая сегодня, делится на 7. За запуск — среднее по записям с ценой. Для диапазонов берём середину. День без записей не подтверждает нулевой расход.'),
    element('p','','Прогноз использует остаток бюджета за весь период. Нужны два дня с ценой, положительный темп и записи без пропусков цены и даты. История Weavy может быть неполной.'));
  if(p.change!==null)explain.append(element('p','','Изменение к прошлым 7 дням — '+(p.change>0?'+':'')+formatCredits(p.change)+'%.'));
  for (const d of p.days) explain.append(element('div','day-detail',d.date.slice(8)+'.'+d.date.slice(5,7)+' · '+spendLabel(d)));
  box.append(explain);
  return box;
}
