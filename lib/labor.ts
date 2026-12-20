// Mercado de trabajo (EPH): carga trimestral por área geográfica, desestacionalización y promedios anuales.
import { fetchAll, toNumber } from './series';
import { X13_DEFAULTS, type X13Response } from './x13-config';
import { formatPeriod } from './stats';

export const MEASURES = {
  tasa_de_desocupacion: 'Desocupación',
  tasa_de_actividad: 'Actividad',
  tasa_de_empleo: 'Empleo',
  tasa_de_empleo_formal: 'Empleo formal',
  tasa_de_empleo_informal: 'Empleo informal',
  tasa_de_ocupacion_demandante: 'Ocupados demandantes',
  tasa_de_subocupacion: 'Subocupación',
  tasa_de_subocupacion_demandante: 'Subocupación demandante',
  tasa_de_subocupacion_no_demandante: 'Subocupación no demandante'
} as const;
export type Measure = keyof typeof MEASURES;

export type Quarterly = Map<number, number>;
export type Labor = { areas: string[]; data: Map<string, Map<Measure, Quarterly>>; first: number; last: number };

/** Trimestre como entero consecutivo: año × 4 + (trimestre − 1). */
export const quarterOf = (year: unknown, quarter: unknown) => Number(year) * 4 + Number(quarter) - 1;
export const quarterLabel = (t: number) => formatPeriod(t, 4);

export async function loadLabor(signal?: AbortSignal): Promise<Labor> {
  const fields = Object.keys(MEASURES).join(',');
  const { rows } = await fetchAll('mercado-trabajo', new URLSearchParams({ select: `area_geografica_nom,anio,trimestre,${fields}`, order: 'anio,trimestre' }), 20, signal);
  const data = new Map<string, Map<Measure, Quarterly>>();
  let first = Infinity;
  let last = -Infinity;
  for (const r of rows) {
    const area = String(r.area_geografica_nom ?? '').trim();
    const t = quarterOf(r.anio, r.trimestre);
    if (!area || !Number.isFinite(t)) continue;
    if (!data.has(area)) data.set(area, new Map());
    for (const m of Object.keys(MEASURES) as Measure[]) {
      const v = toNumber(r[m]);
      if (v === null) continue;
      const map = data.get(area)!;
      if (!map.has(m)) map.set(m, new Map());
      map.get(m)!.set(t, v);
      first = Math.min(first, t); last = Math.max(last, t);
    }
  }
  if (!data.size) throw new Error('INDEC no devolvió datos del mercado de trabajo.');
  const areas = Array.from(data.keys()).sort((a, b) => (/total/i.test(a) === /total/i.test(b) ? a.localeCompare(b, 'es') : /total/i.test(a) ? -1 : 1));
  return { areas, data, first, last };
}

/** Tasa sin estacionalidad (X-13 trimestral, configuración del Laboratorio, sin efecto calendario). */
export async function adjustQuarterly(values: Quarterly, signal?: AbortSignal): Promise<Quarterly> {
  const keys = Array.from(values.keys()).sort((a, b) => a - b);
  let start = keys.length - 1; // tramo continuo más reciente
  while (start > 0 && keys[start - 1] === keys[start] - 1) start--;
  const used = keys.slice(start);
  if (used.length < 20) throw new Error(`Muy pocas observaciones trimestrales (${used.length}): X-13 necesita al menos 20.`);
  let r: X13Response | undefined;
  let failure: unknown;
  for (const model of ['auto', 'airline'] as const) {
    try {
      const response = await fetch('/api/x13', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ freq: 4, start: used[0], values: used.map(t => values.get(t)), config: { ...X13_DEFAULTS, days: 'none', model } })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) throw new Error(payload?.error || `Error HTTP ${response.status} al desestacionalizar.`);
      r = payload as X13Response;
      break;
    } catch (e) { if (signal?.aborted) throw e; failure = e; }
  }
  if (!r) throw failure;
  return new Map(used.map((t, i) => [t, r.sa[i]]));
}

/** Promedio anual de los cuatro trimestres; solo años completos. Clave: año. */
export function annualMean(values: Quarterly, from: number, to: number): Map<number, number> {
  const out = new Map<number, number>();
  for (let y = Math.floor(from / 4); y <= Math.floor(to / 4); y++) {
    const qs = [0, 1, 2, 3].map(i => y * 4 + i);
    if (qs[0] < from || qs[3] > to) continue;
    const v = qs.map(t => values.get(t));
    if (v.every((x): x is number => x !== undefined)) out.set(y, v.reduce((a, b) => a + b, 0) / 4);
  }
  return out;
}
