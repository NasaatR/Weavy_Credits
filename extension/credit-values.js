// Deliberately separate source parsing from validators for normalized records.
export function readAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || value.length > 80) return null;
  const raw = value.trim();
  // Group spaces and decimal dots/commas are explicit. Reject currency, signs,
  // exponent syntax, partial numbers, and ambiguous mixed separators.
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/.test(raw)) return null;
  const amount = Number(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(amount) && amount <= Number.MAX_SAFE_INTEGER ? amount : null;
}

export function previewPrice(label) {
  if (typeof label !== 'string' || label.length > 600 ||
      !/(?:^|[^\p{L}])(?:run|rerun|generate|regenerate|запуст\p{L}*|(?:с|пере)?генер\p{L}*)(?!\p{L})/iu.test(label) ||
      /(?:balance|remaining|осталось|баланс|[0-9]\s*[-–—/]\s*\d)/iu.test(label)) return null;
  const hits = [...label.matchAll(/(?:^|[^\p{L}\d.,+\-−])(\d+(?:[ \u00a0\u202f]\d+)*(?:[.,]\d+)?)\s*(?:credits?|кредит(?:а|ов)?)(?!\p{L})/giu)];
  if (hits.length !== 1 || /(?:\.|,)\d{3}$/.test(hits[0][1]) && !/^0[.,]/.test(hits[0][1])) return null;
  return readAmount(hits[0][1]);
}

export function stableReceipt(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id && id.length <= 300 && !['__proto__', 'constructor', 'prototype'].includes(id) ? id : null;
}

// Decimal digits, rather than a fixed epsilon, keep very small valid amounts
// and distinguish real over-refunds from 0.1 + 0.2 floating point noise.
export function decimal(n) {
  const [mantissa, exponent = '0'] = String(n).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

export function ledgerTotals(events) {
  if (events.length === 1 && events[0].kind === 'debit') return {debit: events[0].credits, refund: 0, credits: events[0].credits};
  const items = events.map(e => ({...decimal(e.credits), kind: e.kind}));
  const scale = Math.max(0, ...items.map(e => e.scale));
  let debit = 0n, refund = 0n;
  for (const e of items) {
    const value = e.digits * 10n ** BigInt(scale - e.scale);
    if (e.kind === 'debit') debit += value;
    else refund += value;
  }
  const amount = n => Number(n + 'e-' + scale);
  return {debit: amount(debit), refund: amount(refund), credits: amount(debit - refund)};
}

export function billableUnits(units, step) {
  if (step === 1) return Math.ceil(units);
  const a = decimal(units), b = decimal(step);
  const scale = Math.max(a.scale, b.scale);
  const n = a.digits * 10n ** BigInt(scale - a.scale);
  const d = b.digits * 10n ** BigInt(scale - b.scale);
  return Number(String(((n + d - 1n) / d) * b.digits) + 'e' + (-b.scale));
}

// Work in base ten for fractional credit arithmetic. Integer tariffs stay on
// the common numeric path. Never compensate with a blanket rounding epsilon.
function align(a,b) {
  const x=decimal(a), y=decimal(b), scale=Math.max(x.scale,y.scale);
  return [x.digits*10n**BigInt(scale-x.scale),y.digits*10n**BigInt(scale-y.scale),scale];
}
export function creditSum(a,b) {
  if (!Number.isFinite(a)||!Number.isFinite(b)||Number.isInteger(a)&&Number.isInteger(b)) return a+b;
  if (!a||!b) return a+b;
  const [x,y,scale]=align(a,b);
  return Number(String(x+y)+'e'+(-scale));
}
export function creditProduct(a,b) {
  if (!Number.isFinite(a)||!Number.isFinite(b)||Number.isInteger(a)&&Number.isInteger(b)||a===1||b===1) return a*b;
  const x=decimal(a), y=decimal(b);
  return Number(String(x.digits*y.digits)+'e'+(-x.scale-y.scale));
}
export function affordableUnits(available,unit) {
  if(!Number.isFinite(available)||!Number.isFinite(unit)||unit<=0)return null;
  if(available<=0)return 0;
  const [a,b]=align(available,unit);
  const count=Number(a/b);
  return Number.isSafeInteger(count)?count:null;
}
