const decimal = new Intl.NumberFormat('es-EC', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const decimalShort = new Intl.NumberFormat('es-EC', {
  maximumFractionDigits: 0,
});

const dateTime = new Intl.DateTimeFormat('es-EC', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const dateOnly = new Intl.DateTimeFormat('es-EC', {
  day: '2-digit',
  month: 'short',
});

const SYMBOLS = { USD: '$', EUR: '€', COP: '$', MXN: '$', ARS: '$', CLP: '$', PEN: 'S/', BRL: 'R$' };

export function currencySymbol(currency = 'USD') {
  return SYMBOLS[currency] || `${currency} `;
}

export function fmtMoney(cents, currency = 'USD') {
  const value = Number(cents) || 0;
  const body = decimal.format(Math.abs(value) / 100);
  return `${value < 0 ? '−' : ''}${currencySymbol(currency)}${body}`;
}

export function fmtMoneySigned(cents, currency = 'USD') {
  const value = Number(cents) || 0;
  if (value === 0) return fmtMoney(0, currency);
  return `${value > 0 ? '+' : '−'}${currencySymbol(currency)}${decimal.format(Math.abs(value) / 100)}`;
}

export function fmtMoneyShort(cents, currency = 'USD') {
  const value = (Number(cents) || 0) / 100;
  if (Math.abs(value) >= 100000) return `${currencySymbol(currency)}${decimalShort.format(value / 1000)}k`;
  return fmtMoney(cents, currency);
}

export function fmtPct(value, digits = 0) {
  const n = Number(value) || 0;
  const fixed = digits ? n.toFixed(digits).replace('.', ',') : String(Math.round(n));
  return `${fixed}%`;
}

/** Porcentajes pequeños conservan un decimal: 0,7% en vez de 0%. */
export function fmtPctSmart(value) {
  const n = Number(value) || 0;
  if (n === 0) return '0%';
  if (Math.abs(n) < 1) return `${n.toFixed(1).replace('.', ',')}%`;
  if (Math.abs(n) < 10) return `${n.toFixed(1).replace('.', ',')}%`;
  return `${Math.round(n)}%`;
}

export function centsToInput(cents) {
  if (cents == null || cents === '' || Number.isNaN(Number(cents))) return '';
  return (Number(cents) / 100).toFixed(2).replace('.', ',');
}

export function percentToInput(value) {
  if (value == null || value === '') return '';
  return String(value).replace('.', ',');
}

/** Acepta "1.234,56", "1234.56", "1,5", "$ 1 234" y devuelve centavos. */
export function parseMoneyToCents(text) {
  if (text == null) return null;
  let raw = String(text).trim();
  if (!raw) return null;
  const negative = raw.includes('-');
  raw = raw.replace(/[^\d.,]/g, '');
  if (!raw) return null;

  const hasComma = raw.includes(',');
  const hasDot = raw.includes('.');

  if (hasComma && hasDot) {
    if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (hasComma) {
    raw = raw.replace(/\./g, '').replace(',', '.');
  } else if (hasDot) {
    const parts = raw.split('.');
    if (parts.length > 2) raw = parts.join('');
    else if (parts[1].length === 3) raw = parts.join('');
  }

  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) * (negative ? -1 : 1);
}

export function parsePercent(text) {
  if (text == null || text === '') return null;
  const value = Number(String(text).replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  return Math.min(1000, Math.max(0, value));
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTime.format(date).replace(',', ' ·');
}

export function fmtDay(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const today = new Date();
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(date)) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return dateOnly.format(date);
}

export function fmtTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit' }).format(date);
}

export function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `hace ${days} d`;
  return fmtDay(iso);
}

export function statusLabel(status) {
  return {
    open: 'Abierta',
    won: 'Ganada',
    exhausted: 'Sin pasos',
    abandoned: 'Cerrada',
  }[status] || status;
}

export function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
