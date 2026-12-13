// Cálculos del laboratorio. Funciones puras: no consultan la API.
// Los rezagos se miden en el calendario, no en posiciones: si falta un dato, el resultado queda vacío.

export type Frequency = 1 | 2 | 4 | 12; // períodos por año
export type TimeSeries = { freq: Frequency; values: Map<number, number> };

/** Posición en el calendario: año * frecuencia + (subperíodo - 1). */
export const indexOf = (year: number, sub: number, freq: Frequency) => year * freq + (sub - 1);
export const yearOf = (t: number, freq: Frequency) => Math.floor(t / freq);
const subOf = (t: number, freq: Frequency) => (((t % freq) + freq) % freq) + 1;

export function parsePeriod(period: string): { freq: Frequency; t: number } | null {
  let m;
  if ((m = period.match(/^(\d{4})(\d{2})$/))) return +m[2] >= 1 && +m[2] <= 12 ? { freq: 12, t: indexOf(+m[1], +m[2], 12) } : null;
  if ((m = period.match(/^(\d{4})([1-4])T$/))) return { freq: 4, t: indexOf(+m[1], +m[2], 4) };
  if ((m = period.match(/^(\d{4})([12])S$/))) return { freq: 2, t: indexOf(+m[1], +m[2], 2) };
  if ((m = period.match(/^(\d{4})$/))) return { freq: 1, t: +m[1] };
  return null;
}

export function formatPeriod(t: number, freq: Frequency) {
  const y = yearOf(t, freq);
  const s = subOf(t, freq);
  if (freq === 12) return `${String(s).padStart(2, '0')}/${y}`;
  if (freq === 4) return `${s}º trim. ${y}`;
  if (freq === 2) return `${s}º sem. ${y}`;
  return String(y);
}

/** Último mes que cubre el período: permite graficar frecuencias distintas en un mismo eje. */
export const endMonth = (t: number, freq: Frequency) => yearOf(t, freq) * 12 + subOf(t, freq) * (12 / freq) - 1;

export function toSeries(points: { period: string; value: number | null }[]): TimeSeries {
  let freq: Frequency = 12;
  const values = new Map<number, number>();
  for (const p of points) {
    const parsed = parsePeriod(p.period);
    if (!parsed || p.value === null) continue;
    freq = parsed.freq;
    values.set(parsed.t, p.value);
  }
  return { freq, values };
}

export const sortedKeys = (s: TimeSeries) => Array.from(s.values.keys()).sort((a, b) => a - b);

function map(s: TimeSeries, fn: (value: number, t: number) => number | null): TimeSeries {
  const values = new Map<number, number>();
  for (const t of sortedKeys(s)) {
    const v = fn(s.values.get(t)!, t);
    if (v !== null && Number.isFinite(v)) values.set(t, v);
  }
  return { freq: s.freq, values };
}

const ratio = (a: number, b: number | undefined) => (b === undefined || b === 0 ? null : (a / b - 1) * 100);

/** Variación porcentual contra `lag` períodos atrás. */
export const percentChange = (s: TimeSeries, lag: number) => map(s, (v, t) => ratio(v, s.values.get(t - lag)));

/** Diferencia contra `lag` períodos atrás (para series que ya son tasas). */
export const difference = (s: TimeSeries, lag: number) =>
  map(s, (v, t) => (s.values.has(t - lag) ? v - s.values.get(t - lag)! : null));

/** Variación acumulada contra el último período del año anterior (criterio de precios). */
export const sinceDecember = (s: TimeSeries) =>
  map(s, (v, t) => ratio(v, s.values.get(yearOf(t, s.freq) * s.freq - 1)));

/** Suma del año hasta t contra igual tramo del año anterior (criterio de flujos). */
export function cumulativeChange(s: TimeSeries) {
  return map(s, (_, t) => {
    let current = 0;
    let previous = 0;
    for (let k = yearOf(t, s.freq) * s.freq; k <= t; k++) {
      const a = s.values.get(k);
      const b = s.values.get(k - s.freq);
      if (a === undefined || b === undefined) return null;
      current += a;
      previous += b;
    }
    return ratio(current, previous);
  });
}

export function movingAverage(s: TimeSeries, window: number) {
  return map(s, (_, t) => {
    let sum = 0;
    for (let k = t - window + 1; k <= t; k++) {
      const v = s.values.get(k);
      if (v === undefined) return null;
      sum += v;
    }
    return sum / window;
  });
}

/** Índice = 100 en el promedio de los períodos de base que tengan dato. */
export function rebase(s: TimeSeries, baseKeys: number[]) {
  const base = baseKeys.map(t => s.values.get(t)).filter((v): v is number => v !== undefined);
  if (!base.length) return { freq: s.freq, values: new Map<number, number>() };
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  return map(s, v => (mean === 0 ? null : (v / mean) * 100));
}

/** Baja de frecuencia. Solo conserva períodos completos. */
export function toFrequency(s: TimeSeries, target: Frequency, method: 'mean' | 'sum'): TimeSeries {
  if (target >= s.freq) return s;
  const size = s.freq / target;
  const groups = new Map<number, number[]>();
  for (const t of sortedKeys(s)) {
    const key = indexOf(yearOf(t, s.freq), Math.floor((subOf(t, s.freq) - 1) / size) + 1, target);
    groups.set(key, [...(groups.get(key) ?? []), s.values.get(t)!]);
  }
  const values = new Map<number, number>();
  for (const [key, list] of groups) {
    if (list.length !== size) continue;
    const sum = list.reduce((a, b) => a + b, 0);
    values.set(key, method === 'sum' ? sum : sum / size);
  }
  return { freq: target, values };
}

/**
 * Valores reales a precios del período `base` (mensual):
 * real = nominal × IPC(base) / IPC(t).
 */
export function deflate(s: TimeSeries, cpi: TimeSeries, base: number): TimeSeries {
  const prices = toFrequency(cpi, s.freq, 'mean');
  const baseYear = Math.floor(base / 12);
  const baseKey = indexOf(baseYear, Math.floor((base - baseYear * 12) / (12 / s.freq)) + 1, s.freq);
  const reference = prices.values.get(baseKey);
  if (reference === undefined) return { freq: s.freq, values: new Map() };
  return map(s, (v, t) => {
    const p = prices.values.get(t);
    return p ? (v * reference) / p : null;
  });
}
