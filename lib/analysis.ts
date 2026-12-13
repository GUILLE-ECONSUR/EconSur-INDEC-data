// Armado de las series del laboratorio: consulta + cadena de transformaciones.
import { datasets, type Dataset } from './catalog';
import { byId, isRate, loadOptions, loadSeries, optionLabel, resolveSelection, type Preferences, type Selection } from './series';
import * as S from './stats';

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
};
export type Settings = { base: string; frequency: 0 | 4 | 1; cpiRegion: string; rebase?: boolean };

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

/** IPC índice nivel general de la región elegida, usado como deflactor. */
export async function loadCpi(region: string, signal?: AbortSignal) {
  const spec: Spec = { key: 'cpi', dataset: 'ipc', chosen: { region }, measure: 'valor', deflate: false, average: 0, calc: 'level', axis: 'left' };
  return (await loadRaw(spec, signal, { tipo_de_indicador: [/^indice/] })).raw;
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

export type Result = { loaded: Loaded; series: S.TimeSeries; label: string; unit: string; warning: string };

/** `indexFrom`: mes usado como base cuando el usuario deja la base en automático. */

export function transform(loaded: Loaded, settings: Settings, cpi: S.TimeSeries | undefined, indexFrom?: number): Result {
  const { spec, ds, rate } = loaded;
  const measure = ds.measures.find(m => m.field === spec.measure) ?? ds.measures[0];
  let s = loaded.raw;
  let warning = spec.adjusted && !/desestacionalizad/i.test(loaded.detail) ? 'No se encontró la serie desestacionalizada: se muestra la indicada en el detalle.' : '';
  const notes: string[] = [];

  const real = spec.deflate && canDeflate(ds) && !rate && !!cpi;
  if (real) {
    const last = S.sortedKeys(cpi!).at(-1)!;
    const base = monthKey(settings.base) ?? last;
    s = S.deflate(s, cpi!, base);
    notes.push(`real, a precios de ${S.formatPeriod(base, 12)}`);
    if (!s.values.size) warning = 'No hay IPC para deflactar en el período base elegido.';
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
