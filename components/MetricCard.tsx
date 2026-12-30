'use client';
import { useAsync } from '@/lib/hooks';
import { headlineCpi, loadCpi, loadRaw, type Spec } from '@/lib/analysis';
import { byId, fmt, loadOptions, type Options, type Preferences, type Selection } from '@/lib/series';
import * as S from '@/lib/stats';

// `points`: indicadores de opinión, que se comparan por diferencia.
type Kind = 'index' | 'inflation' | 'rate' | 'points';
export type Card = {
  dataset: string;
  title: string;
  kind: Kind;
  measure?: string;
  prefs?: Preferences;
  /** Serie para mostrar el nivel y la variación mensual desestacionalizada. */
  adjusted?: Preferences;
  real?: boolean;
  flow?: boolean;
  /** Elige la serie mirando las filas publicadas; si no está, informa el motivo en lugar de tomar otra. */
  choose?: (options: Options) => Selection;
  chooseAdjusted?: (options: Options) => Selection;
};

export const cards: Card[] = [
  { dataset: 'ipc', title: 'Inflación (IPC)', kind: 'inflation' },
  { dataset: 'emae', title: 'Actividad (EMAE)', kind: 'index', prefs: { tipo_de_indicador: [/^indice/], tipo_de_indicador_descripcion: [/^indice.*original/] }, adjusted: { tipo_de_indicador: [/^indice/], tipo_de_indicador_descripcion: [/^indice.*desestacionalizada/] } },
  { dataset: 'ipi-manufacturero', title: 'Industria (IPI)', kind: 'index', prefs: { serie: [/original/], descripcion: [/nivel general/, /ipi manufacturero/] }, adjusted: { serie: [/desestacionalizada/], descripcion: [/nivel general/, /ipi manufacturero/] } },
  { dataset: 'salarios', title: 'Salarios', kind: 'index', real: true },
  { dataset: 'canastas', title: 'Canasta básica total', kind: 'index', prefs: { descripcion: [/canasta basica total/] } },
  { dataset: 'exportaciones', title: 'Exportaciones (USD)', kind: 'index', flow: true },
  { dataset: 'mercado-trabajo', title: 'Desocupación', kind: 'rate', measure: 'tasa_de_desocupacion' },
  { dataset: 'pobreza', title: 'Pobreza (personas)', kind: 'rate', measure: 'tasa_pobreza_personas' }
];

type Line = { label: string; value: number | undefined; unit: string };
type Data = { value: string; period: string; detail: string; lines: Line[]; freq: S.Frequency; endMonth: number };

const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });
const short = (n: number) => (Math.abs(n) >= 1e6 ? compact.format(n) : fmt(n));
const last = (s: S.TimeSeries) => S.sortedKeys(s).at(-1);

export async function loadCard(card: Card, signal: AbortSignal): Promise<Data> {
  const spec: Spec = { key: card.dataset, dataset: card.dataset, chosen: {}, measure: card.measure ?? byId(card.dataset).measures[0].field, deflate: false, average: 0, calc: 'level', axis: 'left' };
  const get = async (prefs?: Preferences, choose = card.choose) =>
    loadRaw(choose ? { ...spec, chosen: choose(await loadOptions(byId(card.dataset), signal)) } : spec, signal, prefs);

  if (card.kind === 'inflation') {
    // Siempre Nacional · Nivel general: se fijan región, clasificador, nivel y apertura.
    const { region, clasificador, nivel, descripcion, codigo, ...rest } = headlineCpi(await loadOptions(byId('ipc'), signal));
    const headline = { region, clasificador, nivel, descripcion, codigo };
    const index = await loadRaw({ ...spec, chosen: { ...headline, ...rest } }, signal);
    const t = last(index.raw);
    if (t === undefined) throw new Error('Sin datos');
    const mom = S.percentChange(index.raw, 1);
    // Se prefiere la variación publicada por INDEC; si no está, se calcula sobre el índice.
    const published = await loadRaw({ ...spec, chosen: headline }, signal, { tipo_de_indicador: [/^v_m$/] });
    const monthly = /(^|· )v_m($| ·)/i.test(published.detail) ? published.raw.values.get(t) : undefined;
    return {
      value: `${fmt(monthly ?? mom.values.get(t))}%`, period: S.formatPeriod(t, index.raw.freq), detail: 'mensual', freq: index.raw.freq, endMonth: S.endMonth(t, index.raw.freq),
      lines: [
        { label: 'Interanual', value: S.percentChange(index.raw, 12).values.get(t), unit: '%' },
        { label: 'Acum. año', value: S.sinceDecember(index.raw).values.get(t), unit: '%' }
      ]
    };
  }

  const main = await get(card.prefs);
  const s = main.raw;
  const t = last(s);
  if (t === undefined) throw new Error('Sin datos');
  const period = S.formatPeriod(t, s.freq);

  const when = { freq: s.freq, endMonth: S.endMonth(t, s.freq) };

  if (card.kind === 'points') {
    return {
      ...when,
      value: fmt(s.values.get(t)), period, detail: main.detail,
      lines: [
        { label: 'Mensual', value: S.difference(s, 1).values.get(t), unit: ' pts' },
        { label: 'Interanual', value: S.difference(s, s.freq).values.get(t), unit: ' pts' }
      ]
    };
  }

  if (card.kind === 'rate') {
    return {
      ...when,
      value: `${fmt(s.values.get(t))}%`, period, detail: main.detail,
      lines: [
        { label: s.freq === 4 ? 'vs. trim. ant.' : 'vs. sem. ant.', value: S.difference(s, 1).values.get(t), unit: ' p.p.' },
        { label: 'Interanual', value: S.difference(s, s.freq).values.get(t), unit: ' p.p.' }
      ]
    };
  }

  const lines: Line[] = [];
  const data: Data = { ...when, value: short(s.values.get(t)!), period, detail: main.detail, lines };
  const adjusted = card.adjusted || card.chooseAdjusted
    ? await get(card.adjusted, card.chooseAdjusted).catch(() => undefined) : undefined;
  // Solo se rotula "desestacionalizada" si la API devolvió efectivamente esa serie.
  if (adjusted && /desestacionalizad/i.test(adjusted.detail) && last(adjusted.raw) === t) {
    data.value = short(adjusted.raw.values.get(t)!);
    data.detail = adjusted.detail;
    lines.push({ label: 'Mensual s.e.', value: S.percentChange(adjusted.raw, 1).values.get(t), unit: '%' });
  } else {
    lines.push({ label: 'Mensual', value: S.percentChange(s, 1).values.get(t), unit: '%' });
  }
  lines.push({ label: 'Interanual', value: S.percentChange(s, s.freq).values.get(t), unit: '%' });
  if (card.flow) lines.push({ label: 'Acum. año', value: S.cumulativeChange(s).values.get(t), unit: '%' });
  if (card.real) {
    const cpi = await loadCpi(signal).catch(() => undefined);
    if (cpi) {
      const real = S.deflate(s, cpi, last(cpi)!);
      lines.push({ label: 'i.a. real', value: S.percentChange(real, 12).values.get(t), unit: '%' });
    }
  }
  return data;
}

export default function MetricCard({ card, version }: { card: Card; version: number }) {
  const { data, error, loading } = useAsync(`card:${card.dataset}:${version}`, signal => loadCard(card, signal));
  return (
    <article className="metric-card" title={data?.detail}>
      <div className="metric-top"><span>{card.title}</span><small>{data?.period}</small></div>
      <div className="metric-value">{loading ? '…' : data?.value ?? '—'}</div>
      {error ? <div className="metric-error" title={error}>No se pudo consultar</div> : (
        <dl className="metric-changes">
          {data?.lines.map(l => (
            <div key={l.label}>
              <dt>{l.label}</dt>
              <dd>{l.value === undefined ? '—' : `${l.value > 0 ? '▲ +' : l.value < 0 ? '▼ ' : ''}${fmt(l.value)}${l.unit}`}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}
