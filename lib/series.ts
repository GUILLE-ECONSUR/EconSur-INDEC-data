// Lógica de consulta y armado de series. Una "serie" queda definida por un valor
// en cada dimensión; nunca se mezclan regiones, rubros o tipos de indicador.
import { datasets, type Dataset, type Measure } from './catalog';
import { freshBucket } from './validate';

export type Row = Record<string, unknown>;
export type Selection = Record<string, string>;
export type Point = { period: string; value: number | null; note: string };
/** Preferencias de valor por dimensión, de mayor a menor prioridad. */
export type Preferences = Record<string, RegExp[]>;

const PAGE = 1000;
const MAX_OPTION_PAGES = 30;
export const NULL_VALUE = '\u0000null';

export class ApiError extends Error {
  constructor(message: string, public status: number, public retryAfter = 0) { super(message); }
}
export type QueryResult = { rows: Row[]; total: number | null };

// Caché en el navegador: las vistas comparten las consultas y no se repiten las que están en curso.
const CACHE_TTL = 10 * 60 * 1000;
const CACHE_SIZE = 500;
const cache = new Map<string, { at: number; result: Promise<QueryResult> }>();
let refreshed = -1;
let fetchedAt = '';
const listeners = new Set<() => void>();
export const subscribeFetchedAt = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getFetchedAt = () => fetchedAt;

/** Vacía la caché y pide al servidor datos nuevos (botón "Actualizar"). */
export function refreshData(manual = true) {
  cache.clear();
  fetchedAt = '';
  if (manual) refreshed = freshBucket(Date.now());
  listeners.forEach(fn => fn());
}

async function request(url: string): Promise<QueryResult> {
  const response = await fetch(url);
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(payload?.error || `Error HTTP ${response.status}`, response.status, Number(response.headers.get('retry-after')) || 0);
  if (!Array.isArray(payload)) throw new Error('La API devolvió un formato inesperado.');
  // Se muestra la consulta más antigua de las que están en pantalla.
  const at = response.headers.get('x-fetched-at');
  if (at && (!fetchedAt || at < fetchedAt)) { fetchedAt = at; listeners.forEach(fn => fn()); }
  const total = response.headers.get('content-range')?.split('/')[1];
  return { rows: payload as Row[], total: total && total !== '*' ? Number(total) : null };
}

/** `cached: false` para recorridos enormes (base completa), que no conviene guardar en memoria. */
export async function query(id: string, params: URLSearchParams, signal?: AbortSignal, { cached = true } = {}): Promise<QueryResult> {
  signal?.throwIfAborted();
  const fresh = refreshed === freshBucket(Date.now()) ? `&fresh=${refreshed}` : '';
  const url = `/api/indec/${id}?${params}${fresh}`;
  let hit = cached ? cache.get(url) : undefined;
  if (!hit || Date.now() - hit.at > CACHE_TTL) {
    // La consulta compartida no se cancela: la puede estar esperando otra vista.
    const entry = { at: Date.now(), result: request(url) };
    hit = entry;
    if (cached) {
      if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
      cache.set(url, entry);
      entry.result.catch(() => { if (cache.get(url) === entry) cache.delete(url); });
    }
  }
  const result = await hit.result;
  signal?.throwIfAborted();
  return result;
}

export async function fetchAll(id: string, base: URLSearchParams, maxPages: number, signal?: AbortSignal) {
  const rows: Row[] = [];
  for (let page = 0; page < maxPages; page++) {
    const p = new URLSearchParams(base);
    p.set('limit', String(PAGE));
    p.set('offset', String(page * PAGE));
    const chunk = (await query(id, p, signal)).rows;
    rows.push(...chunk);
    if (chunk.length < PAGE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

export const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const numberFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
export const fmt = (v: unknown) => { const n = toNumber(v); return n === null ? '—' : numberFormat.format(n); };

export function periodLabel(value: unknown) {
  const s = String(value ?? '');
  let m;
  if ((m = s.match(/^(\d{4})(\d{2})$/))) return `${m[2]}/${m[1]}`;
  if ((m = s.match(/^(\d{4})([12])S$/))) return `${m[2]}º sem. ${m[1]}`;
  if ((m = s.match(/^(\d{4})([1-4])T$/))) return `${m[2]}º trim. ${m[1]}`;
  return s;
}

export const conventionalSignsOf = (row: Row) => (typeof row.observaciones === 'string' ? row.observaciones.trim() : '');

export const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const DEFAULTS: Preferences = {
  area_geografica_nom: [/t_31_a/, /31/],
  region: [/^nacional$/, /nacional/, /^gba$/],
  nivel: [/nivel general/],
  descripcion: [/^nivel general$/, /nivel general/, /canasta basica total/],
  codigo: [/^0$/],
  indicador: [/^ipim$/],
  tipo_de_indicador: [/^indice/, /^cbt$/],
  tipo_de_indicador_descripcion: [/^indice.*original/, /^indice/],
  serie: [/original/],
  sexo_nom: [/ambos|total/],
  jurisdiccion_nom: [/buenos aires/],
  edad_nom: [/total/]
};

function pick(options: string[], preferences: RegExp[] = []) {
  for (const re of preferences) {
    const found = options.find(o => re.test(normalize(o)));
    if (found !== undefined) return found;
  }
  return options[0];
}

/**
 * Clasificador que contiene la serie "Nivel general". Sin esto se tomaría el primero en
 * orden alfabético, que en el IPC es el de bienes y servicios (y devuelve "Bienes").
 */
function generalClassifier(rows: Row[]) {
  const is = (value: unknown) => normalize(String(value ?? '')) === 'nivel general';
  const row = rows.find(r => is(r.nivel) && is(r.descripcion)) ?? rows.find(r => is(r.descripcion)) ?? rows.find(r => is(r.nivel));
  return row ? String(row.clasificador) : undefined;
}

export type Options = { rows: Row[]; labels: Record<string, Record<string, string>>; latest: string; truncated: boolean };

/** Combinaciones de dimensiones publicadas en el último período, o en `at` (series discontinuadas). */
export async function loadOptions(ds: Dataset, signal?: AbortSignal, at = ''): Promise<Options> {
  const empty: Options = { rows: [], labels: {}, latest: '', truncated: false };
  if (ds.aggregate) {
    // Los códigos se traducen con el diccionario oficial.
    const p = new URLSearchParams({ order: 'nombre_columna,codigo' });
    const { rows } = await fetchAll('nomenclaturas', p, MAX_OPTION_PAGES, signal);
    const labels: Options['labels'] = {};
    for (const r of rows) {
      const column = ds.dims.find(d => normalize(String(r.nombre_columna)) === normalize(d));
      if (column) (labels[column] ??= {})[String(r.codigo)] = String(r.codigo_descripcion ?? r.codigo);
    }
    return { ...empty, labels };
  }
  if (!ds.dims.length) return empty;
  let latest = at;
  if (!latest) {
    const last = await query(ds.id, new URLSearchParams({ select: ds.dateField, order: `${ds.dateField}.desc`, limit: '1' }), signal);
    if (!last.rows.length) return empty;
    latest = String(last.rows[0][ds.dateField]);
  }
  const p = new URLSearchParams({ select: ds.dims.join(','), [ds.dateField]: `eq.${latest}`, order: ds.primaryKey.join(',') });
  const { rows, truncated } = await fetchAll(ds.id, p, MAX_OPTION_PAGES, signal);
  return { rows, latest, truncated, labels: {} };
}

export type Resolved = { selection: Selection; choices: { dim: string; options: string[] }[] };

/** Completa la selección en cascada: respeta lo elegido y, si no es válido, usa la preferencia. */
export function resolveSelection(ds: Dataset, options: Options, chosen: Selection, preferences: Preferences = {}): Resolved {
  if (ds.aggregate) {
    return {
      selection: Object.fromEntries(Object.entries(chosen).filter(([, v]) => v)),
      choices: ds.dims.map(dim => ({ dim, options: Object.keys(options.labels[dim] ?? {}).sort((a, b) => options.labels[dim][a].localeCompare(options.labels[dim][b], 'es')) }))
    };
  }
  let rows = options.rows;
  const selection: Selection = {};
  const choices: Resolved['choices'] = [];
  for (const dim of ds.dims) {
    const text = (r: Row) => (r[dim] === null || r[dim] === undefined ? NULL_VALUE : String(r[dim]));
    const values = Array.from(new Set(rows.map(text))).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    if (!values.length) continue;
    const value = values.includes(chosen[dim]) ? chosen[dim]
      : (dim === 'clasificador' ? generalClassifier(rows) : undefined)
        ?? pick(values, [...(preferences[dim] ?? []), ...(ds.defaults?.[dim] ?? []), ...(DEFAULTS[dim] ?? [])]);
    rows = rows.filter(r => text(r) === value);
    // Solo se filtra por las dimensiones que realmente distinguen series.
    if (values.length > 1) {
      selection[dim] = value;
      choices.push({ dim, options: values });
    }
  }
  return { selection, choices };
}

export function selectionParams(ds: Dataset, selection: Selection) {
  const p = new URLSearchParams();
  for (const [dim, value] of Object.entries(selection)) {
    if (ds.fields.includes(dim)) p.append(dim, value === NULL_VALUE ? 'is.null' : `eq.${value}`);
  }
  return p;
}

export type Series = { points: Point[]; duplicated: boolean; suppressed: number };

export async function loadSeries(ds: Dataset, selection: Selection, measure: Measure, signal?: AbortSignal): Promise<Series> {
  const p = selectionParams(ds, selection);
  if (ds.aggregate) p.set('select', `${ds.dateField},total:${measure.field}.sum(),filas:count(),con_dato:${measure.field}.count()`);
  else p.set('select', [ds.dateField, measure.field, ...(ds.fields.includes('observaciones') ? ['observaciones'] : [])].join(','));
  // Descendente: si hubiera más de 1.000 puntos se conservan los más recientes.
  p.set('order', `${ds.dateField}.desc`);
  p.set('limit', String(PAGE));
  const { rows } = await query(ds.id, p, signal);
  const points = rows
    .map(r => ({ period: String(r[ds.dateField]), value: toNumber(ds.aggregate ? r.total : r[measure.field]), note: conventionalSignsOf(r) }))
    .sort((a, b) => a.period.localeCompare(b.period));
  return {
    points,
    duplicated: new Set(points.map(x => x.period)).size !== points.length,
    suppressed: ds.aggregate ? rows.reduce((n, r) => n + (Number(r.filas) - Number(r.con_dato)), 0) : 0
  };
}

export const isRate = (selection: Selection, measure: Measure) =>
  measure.unit === '%' || Object.values(selection).some(v => /^v_|^var|incidencia|^porcentaje|^balance/.test(normalize(v)));

export const optionLabel = (value: string, labels?: Record<string, string>) =>
  value === NULL_VALUE ? '(sin dato)' : value === 'T_31_A' ? 'Total 31 aglomerados urbanos' : labels?.[value] ?? value;

export const byId = (id: string) => datasets.find(d => d.id === id)!;
