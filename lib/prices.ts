// Utilidades compartidas por las vistas de precios.
import { fetchAll, loadSeries, normalize, resolveSelection, toNumber, type Options, type Row } from './series';
import type { Dataset } from './catalog';
import * as S from './stats';

export const toInput = (t: number | undefined) => (t === undefined ? '' : `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`);
export const fromInput = (value: string) => S.parsePeriod(value.replace('-', ''))?.t;
export const period = (t: number) => `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, '0')}`;

export const text = (r: Row, field: string) => (r[field] === null || r[field] === undefined ? '' : String(r[field]));
export const unique = (rows: Row[], field: string) =>
  Array.from(new Set(rows.map(r => text(r, field)))).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
export const choose = (values: string[], chosen: string, preference: RegExp) =>
  values.includes(chosen) ? chosen : values.find(v => preference.test(normalize(v))) ?? values[0] ?? '';

const isIndex = (r: Row) => /^indice/.test(normalize(text(r, 'tipo_de_indicador'))) || /^indice/.test(normalize(text(r, 'tipo_de_indicador_descripcion')));
export const isMonthlyChange = (type: string) => /^v_m$|intermensual|variacion.*mensual/.test(normalize(type));

/** Filas publicadas como número índice; si no hay, las de variación mensual (se encadenan). */
export function usableRows(rows: Row[]) {
  const indexes = rows.filter(isIndex);
  if (indexes.length) return { rows: indexes, chained: false };
  return { rows: rows.filter(r => isMonthlyChange(text(r, 'tipo_de_indicador'))), chained: true };
}

/** Índice a partir de variaciones mensuales (%). Se corta en el primer mes faltante. */
export function chain(changes: S.TimeSeries): S.TimeSeries {
  const values = new Map<number, number>();
  const keys = S.sortedKeys(changes);
  if (!keys.length) return { freq: 12, values };
  let level = 100;
  values.set(keys[0] - 1, level);
  for (let t = keys[0]; changes.values.has(t); t++) {
    level *= 1 + changes.values.get(t)! / 100;
    values.set(t, level);
  }
  return { freq: 12, values };
}

/** Historia completa, en índice, de la serie a la que pertenece una fila. */
export async function loadIndex(ds: Dataset, options: Options, row: Row, chained: boolean, signal?: AbortSignal) {
  const chosen = Object.fromEntries(ds.dims.map(d => [d, String(row[d])]));
  const selection = {
    ...resolveSelection(ds, options, chosen).selection,
    ...Object.fromEntries(['tipo_de_indicador', 'tipo_de_indicador_descripcion'].filter(d => row[d] != null).map(d => [d, String(row[d])]))
  };
  const series = await loadSeries(ds, selection, ds.measures[0], signal);
  if (series.duplicated) throw new Error(`${text(row, 'descripcion')}: la serie devuelve varios valores por período.`);
  const s = S.toSeries(series.points);
  return chained ? chain(s) : s;
}

/** Cociente contra los precios: serie en términos reales, sin escala. */
export function relative(s: S.TimeSeries, cpi: S.TimeSeries): S.TimeSeries {
  const values = new Map<number, number>();
  for (const [t, v] of s.values) { const p = cpi.values.get(t); if (p) values.set(t, v / p); }
  return { freq: s.freq, values };
}

/** Valores de varias series en un rango, en una sola consulta. */
export async function loadRange(ds: Dataset, filters: [string, string][], periods: { in: number[] } | { from: number; to: number }, fields: string[], signal?: AbortSignal) {
  const p = new URLSearchParams({ order: ds.primaryKey.join(','), select: [...fields, 'periodo', 'valor'].join(',') });
  for (const [field, value] of filters) if (value) p.append(field, `eq.${value}`);
  if ('in' in periods) p.append('periodo', `in.(${periods.in.map(period).join(',')})`);
  else { p.append('periodo', `gte.${period(periods.from)}`); p.append('periodo', `lte.${period(periods.to)}`); }
  const all = await fetchAll(ds.id, p, 60, signal);
  if (all.truncated) throw new Error('La consulta es demasiado extensa. Acortá el período.');
  const out = new Map<string, { row: Row; series: S.TimeSeries }>();
  for (const r of all.rows) {
    const id = fields.map(f => text(r, f)).join('|');
    if (!out.has(id)) out.set(id, { row: r, series: { freq: 12, values: new Map() } });
    const t = S.parsePeriod(text(r, 'periodo'))?.t;
    const v = toNumber(r.valor);
    if (t === undefined || v === null) continue;
    const values = out.get(id)!.series.values;
    if (values.has(t) && values.get(t) !== v) throw new Error(`${text(r, 'descripcion')}: hay varios valores para un mismo período. Precisá los filtros.`);
    values.set(t, v);
  }
  return [...out.values()];
}

export type FilterDef = { field: string; label: string; preference: RegExp };
export type Cascade = { rows: Row[]; choices: { field: string; label: string; values: string[]; value: string }[] };

/** Selectores en cascada: cada uno ofrece solo lo que existe dentro de lo ya elegido. */
export function cascade(all: Row[], filters: FilterDef[], chosen: Record<string, string>): Cascade {
  let rows = all;
  const choices: Cascade['choices'] = [];
  for (const f of filters) {
    const values = unique(rows, f.field);
    if (!values.length) continue;
    let value = choose(values, chosen[f.field], f.preference);
    // El clasificador por defecto es el que contiene el nivel general.
    if (f.field === 'clasificador' && !values.includes(chosen[f.field])) {
      const general = rows.find(r => normalize(text(r, 'nivel')) === 'nivel general');
      if (general) value = text(general, 'clasificador');
    }
    rows = rows.filter(r => text(r, f.field) === value);
    choices.push({ ...f, values, value });
  }
  return { rows, choices };
}
