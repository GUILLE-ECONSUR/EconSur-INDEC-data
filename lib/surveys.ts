// Encuestas de comercio: qué es "total", series principales y aperturas para los gráficos de barras.
// Los valores de cada columna los define INDEC: acá no se supone ninguno, se reconocen en las filas publicadas.
import * as B from './breakdown';
import { loadCpi } from './analysis';
import { byId, fetchAll, loadOptions, normalize, toNumber, type Options, type Row, type Selection } from './series';
import * as S from './stats';

/** Columnas que abren las ventas. Las demás describen la medida. */
export const BREAKDOWNS = ['jurisdiccion_nom', 'area_geografica_nom', 'grupo_de_articulos', 'rubro', 'articulo', 'canal_de_venta', 'medio_de_pago', 'tipo_de_comprobante'];

export const CHARTS: Record<string, { dim: string; label: string }[]> = {
  supermercados: [
    { dim: 'jurisdiccion_nom', label: 'Jurisdicción' }, { dim: 'grupo_de_articulos', label: 'Grupo de artículos' },
    { dim: 'canal_de_venta', label: 'Canal de venta' }, { dim: 'medio_de_pago', label: 'Medio de pago' }
  ],
  'autoservicios-mayoristas': [
    { dim: 'grupo_de_articulos', label: 'Grupo de artículos' }, { dim: 'canal_de_venta', label: 'Canal de venta' },
    { dim: 'medio_de_pago', label: 'Medio de pago' }, { dim: 'area_geografica_nom', label: 'Área geográfica' },
    { dim: 'tipo_de_comprobante', label: 'Tipo de comprobante' }
  ],
  'centros-compras': [{ dim: 'rubro', label: 'Rubro' }, { dim: 'area_geografica_nom', label: 'Área geográfica' }]
};

const text = (v: unknown) => normalize(String(v ?? ''));
export const isTotal = (v: unknown) => /^(total( general| del pais| pais| nacional)?|nacional|ambos|ambas|ambos tipos|todos|todas|no aplica)$/.test(text(v));
const measureText = (r: Row) => `${text(r.tipo_de_indicador)} ${text(r.tipo_de_indicador_descripcion)} ${text(r.serie)}`;
const byCuadro = (a: Row, b: Row) => String(a.cuadro_web).localeCompare(String(b.cuadro_web), 'es', { numeric: true }) || text(a.serie).localeCompare(text(b.serie));

/** Montos de ventas a precios corrientes (ni índices ni variaciones). */
export const isNominalSales = (r: Row) => /corriente/.test(text(r.tipo_de_precios))
  && !/var|indice|desest|tendencia|implicit|cantidad/.test(measureText(r)) && !/porcentaje|indice|%/.test(text(r.unidad_de_medida));

export type Headline = 'constant' | 'adjusted' | 'current';

/** Fila de la serie principal (total país, total de cada apertura). `undefined` si INDEC no la publica. */
export function headlineRow(rows: Row[], kind: Headline): Row | undefined {
  const totals = rows.filter(r => BREAKDOWNS.every(d => r[d] === undefined || isTotal(r[d]))).sort(byCuadro);
  if (kind === 'current') {
    const sales = totals.filter(isNominalSales);
    return sales.find(r => /venta/.test(measureText(r)) && /peso/.test(text(r.unidad_de_medida))) ?? sales.find(r => /venta/.test(measureText(r))) ?? sales[0];
  }
  const constant = totals.filter(r => /constante/.test(text(r.tipo_de_precios)) && !/var|tendencia/.test(measureText(r)) && !/porcentaje|%/.test(text(r.unidad_de_medida))
    && /desest/.test(measureText(r)) === (kind === 'adjusted'));
  return constant.find(r => /indice/.test(measureText(r))) ?? constant[0];
}

export const selectionOf = (datasetId: string, row: Row): Selection => Object.fromEntries(byId(datasetId).dims.map(d => [d, String(row[d])]));

export type Measure = { key: string; label: string; categories: number; rows: Row[] };

/** Medidas de ventas corrientes que abren por `dim`, con todas las demás aperturas en su total. */
export function measuresFor(rows: Row[], dim: string): Measure[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!isNominalSales(r) || r[dim] === undefined || isTotal(r[dim])) continue;
    if (!BREAKDOWNS.every(d => d === dim || r[d] === undefined || isTotal(r[d]))) continue;
    const key = JSON.stringify([r.tipo_de_indicador_descripcion, r.unidad_de_medida]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const money = (m: Measure) => (/peso/.test(text(m.rows[0].unidad_de_medida)) ? 1 : 0);
  return [...groups].map(([key, list]) => ({
    key,
    label: `${list[0].tipo_de_indicador_descripcion} (${list[0].unidad_de_medida})`,
    categories: new Set(list.map(r => String(r[dim]))).size,
    rows: list
  })).sort((a, b) => money(b) - money(a) || b.categories - a.categories);
}

export type Sales = { categories: Map<string, B.Values>; total: B.Values | null; last: number };

/** Ventas mensuales por categoría, a precios constantes (deflactadas por IPC Nacional, Nivel general). */
export function realSales(data: Row[], dim: string, cpi: Map<number, number>): Sales {
  const categories = new Map<string, B.Values>();
  const total: B.Values = new Map();
  let last = -Infinity;
  for (const r of [...data].sort(byCuadro)) {
    const t = S.parsePeriod(String(r.periodo))?.t;
    const value = toNumber(r.valor);
    const price = t === undefined ? undefined : cpi.get(t);
    if (t === undefined || value === null || !price) continue;
    const name = String(r[dim]);
    const target = isTotal(name) ? total : categories.get(name) ?? categories.set(name, new Map()).get(name)!;
    // La misma serie puede figurar en más de un cuadro: se toma una sola vez.
    if (!target.has(t)) target.set(t, value / price);
    last = Math.max(last, t);
  }
  return { categories, total: total.size ? total : null, last };
}

export async function loadSales(datasetId: string, dim: string, measure: Measure, signal?: AbortSignal): Promise<Sales> {
  const ds = byId(datasetId);
  const p = new URLSearchParams({ select: [ds.dateField, dim, 'serie', 'cuadro_web', 'valor'].filter(f => ds.fields.includes(f)).join(',') });
  const first = measure.rows[0];
  p.set('tipo_de_indicador_descripcion', `eq.${first.tipo_de_indicador_descripcion}`);
  p.set('unidad_de_medida', `eq.${first.unidad_de_medida}`);
  // El resto de las columnas se limita a los valores vistos en las filas elegidas.
  for (const column of ['tipo_de_precios', 'tipo_de_indicador', 'serie', ...BREAKDOWNS.filter(d => d !== dim)]) {
    if (!ds.fields.includes(column)) continue;
    const values = Array.from(new Set(measure.rows.map(r => String(r[column]))));
    p.set(column, values.length === 1 ? `eq.${values[0]}` : `in.(${values.join(',')})`);
  }
  p.set('order', ds.primaryKey.join(','));
  const [{ rows, truncated }, cpi] = await Promise.all([fetchAll(datasetId, p, 40, signal), loadCpi(signal)]);
  if (truncated) throw new Error('La consulta es demasiado extensa y quedó incompleta.');
  return realSales(rows, dim, cpi.values);
}

export const surveyOptions = (datasetId: string, signal?: AbortSignal): Promise<Options> => loadOptions(byId(datasetId), signal);
