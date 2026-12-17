// Armado de las series del laboratorio: consulta + cadena de transformaciones.
import { datasets, type Dataset } from './catalog';
import { byId, isRate, loadOptions, loadSeries, normalize, optionLabel, resolveSelection, type Options, type Preferences, type Selection } from './series';
import * as S from './stats';
import { X13_DEFAULTS, type X13Config, type X13Response } from './x13-config';

export type Calc = 'level' | 'mom' | 'yoy' | 'ytd' | 'cumulative' | 'index';
export type Spec = {
  key: string;
  dataset: string;
  chosen: Selection;
  measure: string;
  deflate: boolean;
  average: number; // 0 = sin promedio móvil
  calc: Calc;
  axis: 'left' | 'right';
  /** Pide la serie desestacionalizada que publica INDEC. */
  adjusted?: boolean;
  /** Desestacionalización propia con X-13: serie ajustada o tendencia-ciclo. */
  x13?: 'sa' | 'tc';
};
export type Settings = { base: string; frequency: 0 | 4 | 1; rebase?: boolean; x13?: X13Config };

/** Series en pesos o índices de precios: tiene sentido dividirlas por el IPC. */
const DEFLATABLE = ['salarios', 'canastas', 'crianza', 'icc', 'redeterminacion', 'sipm', 'ipc'];
export const canDeflate = (ds: Dataset) => DEFLATABLE.includes(ds.id);
export const labDatasets = datasets.filter(d => d.measures.length);

export type Loaded = { spec: Spec; ds: Dataset; name: string; detail: string; rate: boolean; raw: S.TimeSeries };

export async function loadRaw(spec: Spec, signal?: AbortSignal, preferences: Preferences = {}): Promise<Loaded> {
  const ds = byId(spec.dataset);
  const measure = ds.measures.find(m => m.field === spec.measure) ?? ds.measures[0];
  const options = await loadOptions(ds, signal);
  const adjusted: Preferences = spec.adjusted
    ? { tipo_de_indicador: [/^indice/], tipo_de_indicador_descripcion: [/^indice.*desestacionalizada/], serie: [/desestacionalizada/] }
    : {};
  const { selection } = resolveSelection(ds, options, spec.chosen, { ...adjusted, ...preferences });
  const series = await loadSeries(ds, selection, measure, signal);
  if (series.duplicated) throw new Error(`${ds.title}: la selección devuelve varios valores por período. Elegí más filtros.`);
  const detail = [ds.measures.length > 1 ? measure.label : '', ...Object.entries(selection).map(([d, v]) => optionLabel(v, options.labels[d]))]
    .filter(Boolean).join(' · ');
  return { spec, ds, name: ds.title, detail, rate: isRate(selection, measure), raw: S.toSeries(series.points) };
}

/**
 * Dimensiones del IPC Nacional, Nivel general, en número índice. La coincidencia es estricta:
 * si la API no publica esa serie se informa un error, nunca se reemplaza por otra.
 */
export function headlineCpi(options: Options): Selection {
  const text = (value: unknown) => normalize(String(value ?? ''));
  const row = options.rows.find(r => text(r.region) === 'nacional' && text(r.nivel) === 'nivel general'
    && (text(r.descripcion) === 'nivel general' || text(r.codigo) === '0') && text(r.tipo_de_indicador) === 'indice');
  if (!row) throw new Error('INDEC no devolvió la serie IPC Nacional · Nivel general en número índice.');
  return Object.fromEntries(byId('ipc').dims.map(dim => [dim, String(row[dim])]));
}

/** Deflactor de la app: IPC Nacional, Nivel general, número índice. */
export async function loadCpi(signal?: AbortSignal) {
  const ds = byId('ipc');
  const options = await loadOptions(ds, signal);
  const { selection } = resolveSelection(ds, options, headlineCpi(options));
  const series = await loadSeries(ds, selection, ds.measures[0], signal);
  if (series.duplicated) throw new Error('El IPC Nacional · Nivel general devolvió varios valores por período.');
  return S.toSeries(series.points);
}

export const monthKey = (yyyymm: string) => S.parsePeriod(yyyymm)?.t;

export const calcLabel = (calc: Calc, freq: S.Frequency, rate: boolean) => {
  const previous = freq === 12 ? 'intermensual' : freq === 4 ? 'intertrimestral' : freq === 2 ? 'intersemestral' : 'anual';
  return {
    level: 'Nivel',
    mom: rate ? `Cambio ${previous} (p.p.)` : `Variación ${previous} (%)`,
    yoy: rate ? 'Cambio interanual (p.p.)' : 'Variación interanual (%)',
    ytd: 'Acumulada contra diciembre (%)',
    cumulative: 'Acumulado del año vs. año anterior (%)',
    index: 'Índice base = 100'
  }[calc];
};

/** Serie a precios constantes, si se pidió deflactar; si no, la original. */
export function deflated(loaded: Loaded, settings: Settings, cpi: S.TimeSeries | undefined) {
  const { spec, ds, rate, raw } = loaded;
  if (!(spec.deflate && canDeflate(ds) && !rate && cpi)) return { series: raw, base: undefined };
  const base = monthKey(settings.base) ?? S.sortedKeys(cpi).at(-1)!;
  return { series: S.deflate(raw, cpi, base), base };
}

export type X13Outcome = { sa: S.TimeSeries; tc: S.TimeSeries; model: string; transform: string } | { error: string };

/** Envía la serie (ya deflactada si corresponde) al servidor para correr X-13. */
export async function loadX13(loaded: Loaded, settings: Settings, cpi: S.TimeSeries | undefined, signal?: AbortSignal): Promise<X13Outcome> {
  const { series } = deflated(loaded, settings, cpi);
  if (series.freq !== 12 && series.freq !== 4) return { error: 'X-13 solo admite series mensuales o trimestrales.' };
  const keys = S.sortedKeys(series);
  if (!keys.length) return { error: 'La serie no tiene datos.' };
  if (keys[keys.length - 1] - keys[0] + 1 !== keys.length) return { error: 'La serie tiene períodos faltantes y X-13 no lo admite.' };
  const used = keys.slice(-780);
  const response = await fetch('/api/x13', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freq: series.freq, start: used[0], values: used.map(t => series.values.get(t)), config: settings.x13 ?? X13_DEFAULTS })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) return { error: payload?.error || `Error HTTP ${response.status} al desestacionalizar.` };
  const result = payload as X13Response;
  const toSeries = (values: number[]): S.TimeSeries => ({ freq: series.freq, values: new Map(used.map((t, i) => [t, values[i]])) });
  return { sa: toSeries(result.sa), tc: toSeries(result.tc), model: result.model, transform: result.transform };
}

export type Result = { loaded: Loaded; series: S.TimeSeries; label: string; unit: string; warning: string };

/** `indexFrom`: mes usado como base cuando el usuario deja la base en automático. */

export function transform(loaded: Loaded, settings: Settings, cpi: S.TimeSeries | undefined, indexFrom?: number, x13?: X13Outcome): Result {
  const { spec, ds, rate } = loaded;
  const measure = ds.measures.find(m => m.field === spec.measure) ?? ds.measures[0];
  let s = loaded.raw;
  let warning = spec.adjusted && !/desestacionalizad/i.test(loaded.detail) ? 'No se encontró la serie desestacionalizada: se muestra la indicada en el detalle.' : '';
  const notes: string[] = [];

  const real = spec.deflate && canDeflate(ds) && !rate && !!cpi;
  if (real) {
    const { series, base } = deflated(loaded, settings, cpi);
    s = series;
    notes.push(`real, a precios de ${S.formatPeriod(base!, 12)}`);
    if (!s.values.size) warning = 'No hay IPC para deflactar en el período base elegido.';
  }
  if (spec.x13 && x13) {
    if ('error' in x13) warning = `${x13.error} Se muestra sin desestacionalizar.`;
    else {
      s = x13[spec.x13];
      notes.push(`${spec.x13 === 'sa' ? 'desestacionalizada' : 'tendencia-ciclo'} con X-13 (cálculo propio; ${x13.transform}, modelo ${x13.model})`);
      if (/desestacionalizad|tendencia/i.test(loaded.detail)) warning = 'La serie elegida ya viene ajustada por INDEC: aplicar X-13 encima no es recomendable. Elegí la serie original.';
    }
  }
  if (settings.frequency && settings.frequency < s.freq) {
    if (rate && spec.dataset !== 'pobreza' && spec.dataset !== 'mercado-trabajo') warning = 'Promediar tasas de variación no equivale a la variación del período.';
    s = S.toFrequency(s, settings.frequency, ds.aggregate ? 'sum' : 'mean');
    notes.push(ds.aggregate ? 'suma del período' : 'promedio del período');
  }
  if (spec.average > 1) {
    s = S.movingAverage(s, spec.average);
    notes.push(`promedio móvil ${spec.average}`);
  }

  // En series que ya son tasas solo tienen sentido el nivel y las diferencias.
  let calc: Calc = rate && !['level', 'mom', 'yoy'].includes(spec.calc) ? 'level' : spec.calc;
  // "Base 100" general: se aplica a los niveles; una tasa no se puede indexar.
  if (settings.rebase) {
    if (rate) warning = 'Es una tasa: no se lleva a base 100.';
    else calc = 'index';
  }
  if (calc === 'mom') s = rate ? S.difference(s, 1) : S.percentChange(s, 1);
  if (calc === 'yoy') s = rate ? S.difference(s, s.freq) : S.percentChange(s, s.freq);
  if (calc === 'ytd') s = S.sinceDecember(s);
  if (calc === 'cumulative') s = S.cumulativeChange(s);
  let baseText = '';
  if (calc === 'index') {
    const month = monthKey(settings.base) ?? indexFrom;
    const keys = S.sortedKeys(s);
    const base = (month !== undefined && keys.find(t => S.endMonth(t, s.freq) >= month)) || keys[0];
    if (month !== undefined && base !== undefined && S.endMonth(base, s.freq) - month >= 12 / s.freq) {
      warning = `No hay dato en la fecha base elegida: se usa ${S.formatPeriod(base, s.freq)}.`;
    } else if (month !== undefined && keys.length && !keys.some(t => S.endMonth(t, s.freq) >= month)) {
      warning = `La serie termina antes de la fecha base: se usa ${S.formatPeriod(base!, s.freq)}.`;
    }
    if (base !== undefined) {
      baseText = ` (${S.formatPeriod(base, s.freq)} = 100)`;
      s = S.rebase(s, [base]);
    }
  }

  const unit = calc === 'level' ? (rate ? '%' : measure.unit ?? 'índice') : calc === 'index' ? 'base 100' : rate ? 'p.p.' : '%';
  if (real && calc !== 'level' && calc !== 'index') notes.push('variación real');
  const label = [calc === 'level' ? '' : calcLabel(calc, s.freq, rate) + baseText, ...notes].filter(Boolean).join(' · ') || 'Nivel';
  return { loaded, series: s, label, unit, warning };
}
