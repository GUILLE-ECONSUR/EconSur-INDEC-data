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
  'centros-compras': [{ dim: 'rubro', label: 'Rubro' }, { dim: 'area_geografica_nom', label: 'Área geográfica' }],
  electrodomesticos: [
    { dim: 'tipo_de_indicador', label: 'Tipo de indicador' }, { dim: 'area_geografica_nom', label: 'Área geográfica' },
    { dim: 'grupo_de_articulos', label: 'Grupo de artículos' }, { dim: 'articulo', label: 'Artículo' },
    { dim: 'canal_de_venta', label: 'Canal de venta' }, { dim: 'medio_de_pago', label: 'Medio de pago' }
  ]
};

const text = (v: unknown) => normalize(String(v ?? ''));
export const isTotal = (v: unknown) => /^(total( general| del pais| pais| nacional)?|nacional|ambos|ambas|ambos tipos|todos|todas|no aplica)$/.test(text(v));
const measureText = (r: Row) => `${text(r.tipo_de_indicador)} ${text(r.tipo_de_indicador_descripcion)} ${text(r.serie)}`;
const byCuadro = (a: Row, b: Row) => String(a.cuadro_web).localeCompare(String(b.cuadro_web), 'es', { numeric: true }) || text(a.serie).localeCompare(text(b.serie));

/** Montos de ventas a precios corrientes (ni índices ni variaciones). */
export const isNominalSales = (r: Row) => /corriente/.test(text(r.tipo_de_precios))
  && !/var|indice|desest|tendencia|implicit|cantidad/.test(measureText(r)) && !/porcentaje|indice|unidad|%/.test(text(r.unidad_de_medida));

/** Cantidades vendidas: no se ajustan por precios. */
export const isQuantity = (r: Row) => /cantidad|unidad/.test(`${measureText(r)} ${text(r.unidad_de_medida)}`)
  && !/var|indice|desest|tendencia|implicit/.test(measureText(r)) && !/porcentaje|indice|peso|%/.test(text(r.unidad_de_medida));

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

export type Measure = { key: string; label: string; money: boolean; categories: number; rows: Row[] };

/** Columnas que no se limitan al total al abrir por `dim`: cada artículo pertenece a su grupo. */
const free = (dim: string) => (dim === 'articulo' ? ['articulo', 'grupo_de_articulos'] : [dim]);

/**
 * Medidas (ventas corrientes y, si se pide, cantidades) que abren por `dim` con las demás aperturas en su total.
 * Con `tipo_de_indicador` devuelve las medidas publicadas para el total.
 */
export function measuresFor(rows: Row[], dim: string, quantities = false): Measure[] {
  const byIndicator = dim === 'tipo_de_indicador';
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!(isNominalSales(r) || (quantities && isQuantity(r)))) continue;
    if (!byIndicator && (r[dim] === undefined || isTotal(r[dim]))) continue;
    if (!BREAKDOWNS.every(d => free(dim).includes(d) || r[d] === undefined || isTotal(r[d]))) continue;
    const key = JSON.stringify([r.tipo_de_indicador_descripcion, r.unidad_de_medida]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  return [...groups].map(([key, list]) => ({
    key,
    label: `${list[0].tipo_de_indicador_descripcion} (${list[0].unidad_de_medida})`,
    money: !isQuantity(list[0]),
    categories: new Set(list.map(r => String(r[dim]))).size,
    rows: list
  })).sort((a, b) => Number(b.money) - Number(a.money) || Number(/peso/.test(text(b.rows[0].unidad_de_medida))) - Number(/peso/.test(text(a.rows[0].unidad_de_medida))) || b.categories - a.categories);
}

export type Sales = { categories: Map<string, B.Values>; total: B.Values | null; last: number };

/**
 * Valores mensuales por categoría. Con `cpi` se expresan a precios constantes (IPC Nacional, Nivel general);
 * sin él (cantidades) quedan como se publican. `inTotal` son las columnas que además deben estar en su total
 * para que una fila cuente como total.
 */
export function realSales(data: Row[], dim: string, cpi: Map<number, number> | null, inTotal: string[] = []): Sales {
  const categories = new Map<string, B.Values>();
  const total: B.Values = new Map();
  let last = -Infinity;
  for (const r of [...data].sort(byCuadro)) {
    const t = S.parsePeriod(String(r.periodo))?.t;
    const value = toNumber(r.valor);
    const price = !cpi ? 1 : t === undefined ? undefined : cpi.get(t);
    if (t === undefined || value === null || !price) continue;
    const name = String(r[dim]);
    if (isTotal(name) && !inTotal.every(d => r[d] === undefined || isTotal(r[d]))) continue;
    const target = isTotal(name) ? total : categories.get(name) ?? categories.set(name, new Map()).get(name)!;
    // La misma serie puede figurar en más de un cuadro: se toma una sola vez.
    if (!target.has(t)) target.set(t, value / price);
    last = Math.max(last, t);
  }
  return { categories, total: total.size ? total : null, last };
}

export async function loadSales(datasetId: string, dim: string, measure: Measure, signal?: AbortSignal): Promise<Sales> {
  const ds = byId(datasetId);
  const open = free(dim);
  const p = new URLSearchParams({ select: Array.from(new Set([ds.dateField, ...open, 'serie', 'cuadro_web', 'valor'])).filter(f => ds.fields.includes(f)).join(',') });
  const first = measure.rows[0];
  p.set('tipo_de_indicador_descripcion', `eq.${first.tipo_de_indicador_descripcion}`);
  p.set('unidad_de_medida', `eq.${first.unidad_de_medida}`);
  // El resto de las columnas se limita a los valores vistos en las filas elegidas.
  for (const column of ['tipo_de_precios', 'tipo_de_indicador', 'serie', ...BREAKDOWNS]) {
    if (!ds.fields.includes(column) || open.includes(column)) continue;
    const values = Array.from(new Set(measure.rows.map(r => String(r[column]))));
    p.set(column, values.length === 1 ? `eq.${values[0]}` : `in.(${values.join(',')})`);
  }
  p.set('order', ds.primaryKey.join(','));
  const [{ rows, truncated }, cpi] = await Promise.all([fetchAll(datasetId, p, 40, signal), measure.money ? loadCpi(signal) : null]);
  if (truncated) throw new Error('La consulta es demasiado extensa y quedó incompleta.');
  return realSales(rows, dim, cpi && cpi.values, open.slice(1));
}

/** Una categoría por medida publicada para el total (ventas reales, cantidades…). */
export async function loadByIndicator(datasetId: string, measures: Measure[], signal?: AbortSignal): Promise<Sales> {
  const loaded = await Promise.all(measures.map(m => loadSales(datasetId, 'tipo_de_indicador', m, signal)));
  const categories = new Map<string, B.Values>();
  loaded.forEach((s, i) => { const values = s.categories.values().next().value; if (values) categories.set(measures[i].label, values); });
  // Se compara hasta el último mes que todas las medidas tienen.
  return { categories, total: null, last: Math.min(...loaded.map(s => s.last)) };
}

export const surveyOptions = (datasetId: string, signal?: AbortSignal): Promise<Options> => loadOptions(byId(datasetId), signal);

// Encuesta de tendencia de negocios: distribución de las respuestas.
const ETN = 'tendencia-comercio';
export const isShare = (r: Row) => /porcentaje|%/.test(`${measureText(r)} ${text(r.unidad_de_medida)}`)
  && !/no aplica|balance|saldo/.test(text(r.respuesta_seleccionada));

export type Answer = { label: string; value: number };

/** Respuestas de una pregunta, por mes. */
export function answersByMonth(rows: Row[], question: string) {
  const months = new Map<number, { answers: Map<string, number>; reference: string }>();
  for (const r of [...rows].sort(byCuadro)) {
    const t = S.parsePeriod(String(r.periodo))?.t;
    const value = toNumber(r.valor);
    if (t === undefined || value === null || String(r.pregunta_respondida) !== question || !isShare(r)) continue;
    const month = months.get(t) ?? months.set(t, { answers: new Map(), reference: String(r.periodo_referencia ?? '') }).get(t)!;
    const label = String(r.respuesta_seleccionada);
    if (!month.answers.has(label)) month.answers.set(label, value);
  }
  return months;
}

export async function loadAnswers(sector: string, sample: Row, signal?: AbortSignal): Promise<Row[]> {
  const p = new URLSearchParams({ select: 'periodo,periodo_referencia,pregunta_respondida,respuesta_seleccionada,unidad_de_medida,tipo_de_indicador,cuadro_web,valor' });
  p.set('sector_encuestado', `eq.${sector}`);
  p.set('tipo_de_indicador', `eq.${sample.tipo_de_indicador}`);
  p.set('order', byId(ETN).primaryKey.join(','));
  const { rows, truncated } = await fetchAll(ETN, p, 40, signal);
  if (truncated) throw new Error('La consulta es demasiado extensa y quedó incompleta.');
  return rows;
}
