// EMAE por sector: carga de datos y cálculos (puros) de grupos y aportes.
import * as B from './breakdown';
import { fetchAll, toNumber } from './series';
import { X13_DEFAULTS, type X13Response } from './x13-config';

export const SECTOR_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#8e5bd6', '#c0392b', '#17a2b8', '#7f8c8d', '#b8860b', '#2c3e50', '#e84393', '#6ab04c', '#a0522d'];
export const TOTAL_COLOR = '#111111';
export const sectorColor = (code: string) => SECTOR_COLORS[Math.max(0, B.EMAE_SECTORS.findIndex(s => s.code === code)) % SECTOR_COLORS.length];

export type EmaeData = {
  sectors: Map<string, B.Values>; total: B.Values; first: number; last: number;
  /** Series desestacionalizada y tendencia-ciclo publicadas por INDEC, si la API las trae (clave: código de sector o 'total'). */
  published: { sa: Map<string, B.Values>; tc: Map<string, B.Values> };
};

const kindOf = (tipo: unknown): 'original' | 'sa' | 'tc' | null => {
  const t = B.normalize(tipo);
  if (/var|inciden|acum/.test(t)) return null;
  if (/tendencia/.test(t)) return 'tc';
  if (/desest/.test(t)) return 'sa';
  return 'original';
};


/** Serie original de cada sector (sin impuestos netos de subsidios) y nivel general. */
export async function loadEmae(signal?: AbortSignal): Promise<EmaeData> {
  const [sectorRows, generalRows] = await Promise.all([
    fetchAll('emae-sectores', new URLSearchParams({ select: 'codigo,descripcion,periodo,tipo_de_indicador,valor', order: 'periodo,codigo,descripcion' }), 60, signal),
    fetchAll('emae', new URLSearchParams({ select: 'periodo,tipo_de_indicador,valor', order: 'periodo' }), 10, signal)
  ]);
  const sectors = new Map<string, B.Values>();
  const published = { sa: new Map<string, B.Values>(), tc: new Map<string, B.Values>() };
  const put = (map: Map<string, B.Values>, key: string, period: unknown, value: number) => {
    if (!map.has(key)) map.set(key, new Map());
    map.get(key)!.set(B.monthIndex(String(period)), value);
  };
  for (const r of sectorRows.rows) {
    const kind = kindOf(r.tipo_de_indicador);
    const sector = B.emaeSector(r.codigo, r.descripcion);
    const value = toNumber(r.valor);
    if (!kind || !sector || value === null) continue;
    put(kind === 'original' ? sectors : published[kind], sector.code, r.periodo, value);
  }
  const total: B.Values = new Map();
  for (const r of generalRows.rows) {
    const kind = kindOf(r.tipo_de_indicador);
    const value = toNumber(r.valor);
    if (!kind || value === null) continue; // la original nunca se mezcla con la desestacionalizada ni la tendencia
    if (kind === 'original') total.set(B.monthIndex(String(r.periodo)), value);
    else put(published[kind], 'total', r.periodo, value);
  }
  const months = Array.from(total.keys());
  if (!months.length || !sectors.size) throw new Error('INDEC no devolvió datos del EMAE por sector.');
  return { sectors, total, first: Math.min(...months), last: Math.max(...months), published };
}

/** Lleva la serie a base 100 en el mes indicado. */
export function rebaseAt(values: B.Values, base: number) {
  const b = values.get(base);
  return (t: number) => { const v = values.get(t); return v === undefined || !b ? null : (v / b) * 100; };
}

export type Group = 'winners' | 'average' | 'losers';
export const GROUPS: Record<Group, { label: string; color: string }> = {
  winners: { label: 'Ganadores', color: '#008a17' },
  average: { label: 'Promedio', color: '#f2a600' },
  losers: { label: 'Perdedores', color: '#d63031' }
};

export type Classified = { code: string; name: string; growth: number; z: number; group: Group };

/**
 * Clasifica sectores por su distancia a la media de los crecimientos acumulados:
 * más de `k` desvíos por encima → ganadores; más de `k` por debajo → perdedores; el resto, promedio.
 */
export function classify(growth: { code: string; name: string; growth: number }[], k: number): { items: Classified[]; mean: number; sd: number } {
  const n = growth.length;
  const mean = growth.reduce((a, g) => a + g.growth, 0) / n;
  const sd = n > 1 ? Math.sqrt(growth.reduce((a, g) => a + (g.growth - mean) ** 2, 0) / (n - 1)) : 0;
  const items = growth.map(g => {
    const z = sd ? (g.growth - mean) / sd : 0;
    return { ...g, z, group: (z > k ? 'winners' : z < -k ? 'losers' : 'average') as Group };
  });
  return { items, mean, sd };
}

/** Índice del grupo: promedio de los índices de sus sectores ponderado por su participación en el PIB. */
export function groupIndex(members: string[], sectors: Map<string, B.Values>, t: number) {
  let sum = 0;
  let weights = 0;
  for (const code of members) {
    const v = sectors.get(code)?.get(t);
    const w = B.EMAE_SECTORS.find(s => s.code === code)!.weight;
    if (v === undefined) return null;
    sum += v * w;
    weights += w;
  }
  return weights ? sum / weights : null;
}

export type Freq = 'm_yoy' | 'm_mom' | 'q_yoy' | 'q_qoq' | 'y_yoy';
export const FREQS: Record<Freq, string> = {
  m_yoy: 'Mensual · vs. mismo mes del año anterior',
  m_mom: 'Mensual · vs. mes anterior (serie original)',
  q_yoy: 'Trimestral · vs. mismo trimestre del año anterior',
  q_qoq: 'Trimestral · vs. trimestre anterior (serie original)',
  y_yoy: 'Anual · vs. año anterior (último año: acumulado a la fecha)'
};

export type Bucket = { label: string; months: number[]; lag: number };

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Períodos a graficar entre `from` y `to` (meses), sin pasar del último dato disponible. */
export function buckets(freq: Freq, from: number, to: number, last: number): Bucket[] {
  const end = Math.min(to, last);
  const out: Bucket[] = [];
  if (freq === 'm_yoy' || freq === 'm_mom') {
    for (let t = from; t <= end; t++) out.push({ label: `${MONTHS[t % 12]} ${Math.floor(t / 12)}`, months: [t], lag: freq === 'm_yoy' ? 12 : 1 });
  } else if (freq === 'q_yoy' || freq === 'q_qoq') {
    for (let q = Math.floor(from / 3); q <= Math.floor(end / 3); q++) {
      const months = [q * 3, q * 3 + 1, q * 3 + 2];
      if (months[0] < from || months[2] > end) continue; // solo trimestres completos dentro del rango
      out.push({ label: `T${(q % 4) + 1} ${Math.floor(q / 4)}`, months, lag: freq === 'q_qoq' ? 3 : 12 });
    }
  } else {
    for (let y = Math.floor(from / 12); y <= Math.floor(end / 12); y++) {
      const stop = Math.min(y * 12 + 11, end);
      if (y * 12 < from && y !== Math.floor(from / 12)) continue;
      const months = Array.from({ length: stop - y * 12 + 1 }, (_, i) => y * 12 + i);
      out.push({ label: stop === y * 12 + 11 ? String(y) : `ene–${MONTHS[stop % 12]} ${y}`, months, lag: 12 });
    }
  }
  return out;
}

const sum = (values: B.Values, months: number[], lag: number) => {
  let cur = 0;
  let prev = 0;
  for (const t of months) {
    const a = values.get(t);
    const b = values.get(t - lag);
    if (a === undefined || b === undefined) return null;
    cur += a;
    prev += b;
  }
  return { cur, prev };
};

/** Aporte de un sector (p.p.) y variación del nivel general (%) en un período. */
export function bucketContribution(sector: B.Values, general: B.Values, weight: number, b: Bucket) {
  const s = sum(sector, b.months, b.lag);
  const g = sum(general, b.months, b.lag);
  return s && g && g.prev ? ((weight / 100) * (s.cur - s.prev) / g.prev) * 100 : null;
}
export function bucketGrowth(general: B.Values, b: Bucket) {
  const g = sum(general, b.months, b.lag);
  return g && g.prev ? (g.cur / g.prev - 1) * 100 : null;
}

// ---------------------------------------------------------------------------------------------
// Serie desestacionalizada y tendencia-ciclo.
// Se usan las publicadas por INDEC si la API las trae completas; si no, se estiman con X-13ARIMA-SEATS.

export type Seasonal = { sa: Map<string, B.Values>; tc: Map<string, B.Values>; source: Map<string, 'INDEC' | 'X-13'>; failed: string[] };
const cache = new WeakMap<EmaeData, Promise<Seasonal>>();

export async function runX13(values: B.Values, signal?: AbortSignal) {
  const keys = Array.from(values.keys()).sort((a, b) => a - b);
  let start = keys.length - 1; // tramo continuo más reciente
  while (start > 0 && keys[start - 1] === keys[start] - 1) start--;
  const used = keys.slice(start).slice(-780); // X-13 admite hasta 780 observaciones: se conservan las más recientes
  if (used.length < 36) throw new Error('Muy pocas observaciones.');
  const call = async (days: 'ar' | 'none', model: 'auto' | 'airline') => {
    const response = await fetch('/api/x13', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ freq: 12, start: used[0], values: used.map(t => values.get(t)), config: { ...X13_DEFAULTS, days, model } })
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new Error(payload?.error || `Error HTTP ${response.status}`);
    return payload as X13Response;
  };
  // Si X-13 no converge con la configuración habitual, se reintenta sin calendario y luego con el modelo Aerolínea.
  let r: X13Response | undefined;
  let failure: unknown;
  for (const [days, model] of [['ar', 'auto'], ['none', 'auto'], ['none', 'airline']] as const) {
    try { r = await call(days, model); break; } catch (e) { if (signal?.aborted) throw e; failure = e; }
  }
  if (!r) throw failure;
  const out = (list: number[]) => new Map<number, number>(used.map((t, i) => [t, list[i]]));
  return { sa: out(r.sa), tc: out(r.tc) };
}

export function loadSeasonal(data: EmaeData, signal?: AbortSignal): Promise<Seasonal> {
  const hit = cache.get(data);
  if (hit) return hit;
  const result: Seasonal = { sa: new Map(), tc: new Map(), source: new Map(), failed: [] };
  const todo: string[] = [];
  const entries: [string, B.Values][] = [['total', data.total], ...Array.from(data.sectors.entries())];
  for (const [key] of entries) {
    const sa = data.published.sa.get(key);
    const tc = data.published.tc.get(key);
    if (sa && tc && sa.size >= 36 && tc.size >= 36) { result.sa.set(key, sa); result.tc.set(key, tc); result.source.set(key, 'INDEC'); }
    else todo.push(key);
  }
  const queue = [...todo];
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      try {
        const r = await runX13(entries.find(e => e[0] === key)![1], signal);
        result.sa.set(key, r.sa); result.tc.set(key, r.tc); result.source.set(key, 'X-13');
      } catch (e) {
        if (signal?.aborted) throw e;
        result.failed.push(`${key}: ${e instanceof Error ? e.message : 'error'}`);
      }
    }
  };
  const promise = Promise.all([worker(), worker(), worker()]).then(() => result);
  promise.catch(() => cache.delete(data));
  cache.set(data, promise);
  return promise;
}

// ---------------------------------------------------------------------------------------------
// Transformaciones de una serie mensual.

export type Kind = 'original' | 'sa' | 'tc' | 'sa_mom' | 'sa_q' | 'sa_avg';
export const KINDS: Record<Kind, string> = {
  original: 'Serie original',
  sa: 'Serie desestacionalizada',
  tc: 'Tendencia-ciclo',
  sa_mom: 'Variación mensual desestacionalizada (%)',
  sa_q: 'Variación trimestral móvil desestacionalizada (%, vs. 3 meses atrás)',
  sa_avg: 'Variación del promedio del período vs. promedio del período anterior (desest., %)'
};
export const needsSeasonal = (k: Kind) => k !== 'original';
export const isLevel = (k: Kind) => k === 'original' || k === 'sa' || k === 'tc';

/** Valor del mes `t` según la transformación; `null` si falta algún dato necesario. */
export function transformAt(values: B.Values, kind: Kind, t: number, n = 3): number | null {
  const get = (m: number) => values.get(m);
  if (kind === 'original' || kind === 'sa' || kind === 'tc') return get(t) ?? null;
  const ratio = (a?: number, b?: number) => (a === undefined || b === undefined || !b ? null : (a / b - 1) * 100);
  if (kind === 'sa_mom') return ratio(get(t), get(t - 1));
  if (kind === 'sa_q') return ratio(get(t), get(t - 3));
  const mean = (from: number) => {
    let sum = 0;
    for (let m = from; m < from + n; m++) { const v = get(m); if (v === undefined) return undefined; sum += v; }
    return sum / n;
  };
  return ratio(mean(t - n + 1), mean(t - 2 * n + 1));
}

/** Índice del grupo encadenado mes a mes (base 100 en el primer mes): la variación de cada mes pondera a los sectores por su valor del mes anterior. */
export function chainedGroup(members: string[], sectors: Map<string, B.Values>, months: number[]): (number | null)[] {
  const out: (number | null)[] = [];
  let level: number | null = 100;
  months.forEach((t, i) => {
    if (i === 0) { out.push(100); return; }
    if (level === null) { out.push(null); return; }
    let now = 0;
    let before = 0;
    for (const code of members) {
      const w = B.EMAE_SECTORS.find(s => s.code === code)!.weight;
      const a = sectors.get(code)?.get(t);
      const b = sectors.get(code)?.get(months[i - 1]);
      if (a === undefined || b === undefined) { level = null; out.push(null); return; }
      now += w * a;
      before += w * b;
    }
    level = before ? level * (now / before) : null;
    out.push(level);
  });
  return out;
}
