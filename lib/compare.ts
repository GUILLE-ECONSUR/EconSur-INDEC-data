// Series del comparador: la serie principal de cada conjunto y algunas series reales (deflactadas por IPC).
import { loadCpi } from './analysis';
import { datasets } from './catalog';
import { byId, loadOptions, loadSeries, normalize, optionLabel, resolveSelection, type Options, type Row, type Selection } from './series';
import * as S from './stats';

export type CompareOption = {
  id: string;
  title: string;
  category: string;
  dataset: string;
  /** Solo en series reales: la fila del conjunto que identifica la serie nominal. */
  match?: { description: RegExp; index?: boolean };
};

/** Conjuntos que no se ofrecen en el comparador. */
const EXCLUDED = ['emae-sectores', 'crianza', 'redeterminacion'];

const REAL: CompareOption[] = [
  { id: 'salarios-privados-reales', title: 'Salarios privados registrados reales', category: 'Series reales', dataset: 'salarios', match: { description: /^sector privado registrado$/, index: true } },
  { id: 'salarios-publicos-reales', title: 'Salarios públicos reales', category: 'Series reales', dataset: 'salarios', match: { description: /^sector publico$/, index: true } },
  { id: 'icc-mano-obra-real', title: 'Costo de la construcción · Mano de obra real', category: 'Series reales', dataset: 'icc', match: { description: /^mano de obra$/, index: true } },
  { id: 'mayoristas-real', title: 'Precios mayoristas reales (IPIM)', category: 'Series reales', dataset: 'sipm', match: { description: /^nivel general$/, index: true } },
  { id: 'cbt-real', title: 'Canasta básica total real', category: 'Series reales', dataset: 'canastas', match: { description: /canasta basica total/ } }
];

export const COMPARE_OPTIONS: CompareOption[] = [
  ...datasets.filter(d => d.comparable && !EXCLUDED.includes(d.id)).map(d => ({ id: d.id, title: d.title, category: d.category, dataset: d.id })),
  ...REAL
];
export const compareOption = (id: string) => COMPARE_OPTIONS.find(o => o.id === id);

/** Fila publicada que corresponde a la serie pedida. Nunca se reemplaza por otra. */
export function findRow(options: Options, option: CompareOption): Row {
  const text = (v: unknown) => normalize(String(v ?? ''));
  const rows = options.rows.filter(r => option.match!.description.test(text(r.descripcion))
    && (!option.match!.index || /^indice/.test(text(r.tipo_de_indicador)) || /^indice/.test(text(r.tipo_de_indicador_descripcion)))
    // En mayoristas hay varios índices: se toma el IPIM.
    && (option.dataset !== 'sipm' || text(r.indicador) === 'ipim'));
  if (!rows.length) throw new Error(`INDEC no devolvió la serie para "${option.title}".`);
  return rows.find(r => text(r.region) === 'gba' || text(r.region) === 'nacional') ?? rows[0];
}

export type Compared = { id: string; description: string; values: Map<string, number> };

export async function loadCompare(ids: string[], signal?: AbortSignal): Promise<Compared[]> {
  const chosen = ids.map(id => compareOption(id)!);
  const cpi = chosen.some(o => o.match) ? await loadCpi(signal) : undefined;
  return Promise.all(chosen.map(async option => {
    const ds = byId(option.dataset);
    const options = await loadOptions(ds, signal);
    let wanted: Selection = {};
    if (option.match) {
      const row = findRow(options, option);
      wanted = Object.fromEntries(ds.dims.map(d => [d, String(row[d])]));
    }
    const { selection } = resolveSelection(ds, options, wanted);
    const series = await loadSeries(ds, selection, ds.measures[0], signal);
    if (series.duplicated) throw new Error(`No se pudo aislar una serie única de ${option.title}.`);
    const values = new Map<string, number>();
    // Solo las series "reales" se deflactan: las demás quedan en sus valores publicados.
    const deflator = option.match ? cpi : undefined;
    for (const p of series.points) {
      if (p.value === null) continue;
      if (!deflator) { values.set(p.period, p.value); continue; }
      const t = S.parsePeriod(p.period)?.t;
      const price = t === undefined ? undefined : deflator.values.get(t);
      if (price) values.set(p.period, p.value / price);
    }
    const description = [
      ds.measures[0].label,
      ...Object.entries(selection).map(([d, v]) => optionLabel(v, options.labels[d])),
      ...(option.match ? ['deflactado por IPC Nacional, Nivel general'] : [])
    ].join(' · ');
    return { id: option.id, description, values };
  }));
}
