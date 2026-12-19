// EMAE por sector: carga de datos y cálculos (puros) de grupos y aportes.
import * as B from './breakdown';
import { fetchAll, toNumber } from './series';

export const SECTOR_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#8e5bd6', '#c0392b', '#17a2b8', '#7f8c8d', '#b8860b', '#2c3e50', '#e84393', '#6ab04c', '#a0522d'];
export const TOTAL_COLOR = '#111111';
export const sectorColor = (code: string) => SECTOR_COLORS[Math.max(0, B.EMAE_SECTORS.findIndex(s => s.code === code)) % SECTOR_COLORS.length];

export type EmaeData = { sectors: Map<string, B.Values>; total: B.Values; first: number; last: number };

const isIndex = (tipo: unknown) => !/var|inciden|acum|desest|tendencia/.test(B.normalize(tipo));

/** Serie original de cada sector (sin impuestos netos de subsidios) y nivel general. */
export async function loadEmae(signal?: AbortSignal): Promise<EmaeData> {
  const [sectorRows, generalRows] = await Promise.all([
    fetchAll('emae-sectores', new URLSearchParams({ select: 'codigo,descripcion,periodo,tipo_de_indicador,valor', order: 'periodo,codigo,descripcion' }), 40, signal),
    fetchAll('emae', new URLSearchParams({ select: 'periodo,tipo_de_indicador,valor', order: 'periodo' }), 10, signal)
  ]);
  const sectors = new Map<string, B.Values>();
  for (const r of sectorRows.rows) {
    if (!isIndex(r.tipo_de_indicador)) continue;
    const sector = B.emaeSector(r.codigo, r.descripcion);
    const value = toNumber(r.valor);
    if (!sector || value === null) continue;
    if (!sectors.has(sector.code)) sectors.set(sector.code, new Map());
    sectors.get(sector.code)!.set(B.monthIndex(String(r.periodo)), value);
  }
  const total: B.Values = new Map();
  for (const r of generalRows.rows) {
    if (!isIndex(r.tipo_de_indicador)) continue; // solo la serie original, nunca la desestacionalizada ni la tendencia
    const value = toNumber(r.valor);
    if (value !== null) total.set(B.monthIndex(String(r.periodo)), value);
  }
  const months = Array.from(total.keys());
  if (!months.length || !sectors.size) throw new Error('INDEC no devolvió datos del EMAE por sector.');
  return { sectors, total, first: Math.min(...months), last: Math.max(...months) };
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

export type Freq = 'm_yoy' | 'm_mom' | 'q_yoy' | 'y_yoy';
export const FREQS: Record<Freq, string> = {
  m_yoy: 'Mensual · vs. mismo mes del año anterior',
  m_mom: 'Mensual · vs. mes anterior (serie original)',
  q_yoy: 'Trimestral · vs. mismo trimestre del año anterior',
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
  } else if (freq === 'q_yoy') {
    for (let q = Math.floor(from / 3); q <= Math.floor(end / 3); q++) {
      const months = [q * 3, q * 3 + 1, q * 3 + 2];
      if (months[0] < from || months[2] > end) continue; // solo trimestres completos dentro del rango
      out.push({ label: `T${(q % 4) + 1} ${Math.floor(q / 4)}`, months, lag: 12 });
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
