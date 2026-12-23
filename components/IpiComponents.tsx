'use client';
import { useUrlState } from '@/lib/url-state';
import BarChart from './BarChart';
import PeriodRange, { rangeError, resolveRange } from './PeriodRange';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { fetchAll, loadOptions, toNumber, type Row } from '@/lib/series';
import type { Dataset } from '@/lib/catalog';
import type { Bar } from '@/lib/draw-bars';

const text = (r: Row, f: string) => (r[f] === null || r[f] === undefined ? '' : String(r[f]));
const unique = (rows: Row[], field: string) => Array.from(new Set(rows.map(r => text(r, field)))).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
const choose = (values: string[], chosen: string, preference: RegExp) =>
  values.includes(chosen) ? chosen : values.find(v => preference.test(B.normalize(v))) ?? values[0] ?? '';

/** Todos los componentes del índice de producción industrial (manufacturero o minero). */
export default function IpiComponents({ ds, version }: { ds: Dataset; version: number }) {
  const [chosen, setChosen] = useUrlState<Record<string, string>>('ipi.chosen', {});
  const [fromText, setFrom] = useUrlState('ipi.fromText', '');
  const [toText, setTo] = useUrlState('ipi.toText', '');
  const [mode, setMode] = useUrlState<B.Mode>('ipi.mode', 'yoy');
  const codes = ds.fields.filter(f => /^codigo/i.test(f));

  const options = useAsync(`ipi-options:${ds.id}:${version}`, signal => loadOptions(ds, signal));
  const rows = options.data?.rows ?? [];

  // Solo índices: las variaciones publicadas no se pueden volver a variar.
  const types = unique(rows, 'tipo_de_indicador').filter(t => !/var|inciden|acum/.test(B.normalize(t)));
  const type = choose(types, chosen.tipo_de_indicador, /indice/);
  const ofType = rows.filter(r => text(r, 'tipo_de_indicador') === type);
  const indicators = unique(ofType, 'indicador');
  const indicator = choose(indicators, chosen.indicador, /ipi/);
  const ofIndicator = ofType.filter(r => text(r, 'indicador') === indicator);
  const seriesList = unique(ofIndicator, 'serie');
  const serie = choose(seriesList, chosen.serie, /original/);
  const cuadros = unique(ofIndicator.filter(r => text(r, 'serie') === serie), 'cuadro_web');
  const cuadro = cuadros.includes(chosen.cuadro_web) ? chosen.cuadro_web : '';

  const latest = options.data?.latest ? B.monthIndex(options.data.latest) : undefined;
  const range = latest === undefined ? undefined : resolveRange(latest, fromText, toText, mode);
  const invalid = range ? rangeError(range) : '';

  const key = range && !invalid ? `ipi:${ds.id}:${version}:${type}:${indicator}:${serie}:${cuadro}:${range.from}:${range.to}:${range.mode}` : '';
  const data = useAsync(key, async signal => {
    const p = new URLSearchParams({ order: ds.primaryKey.join(',') });
    p.set('select', ['periodo', 'descripcion', ...codes, 'valor'].join(','));
    for (const [field, value] of [['tipo_de_indicador', type], ['indicador', indicator], ['serie', serie], ['cuadro_web', cuadro]]) {
      if (value) p.append(field, `eq.${value}`);
    }
    p.append('periodo', `gte.${B.periodOf(B.firstNeeded(range!.from, range!.mode))}`);
    p.append('periodo', `lte.${B.periodOf(range!.to)}`);
    const all = await fetchAll(ds.id, p, 40, signal);
    const components = new Map<string, { name: string; code: string; values: B.Values }>();
    for (const r of all.rows) {
      const code = codes.map(c => text(r, c)).filter(Boolean).join(' / ');
      const id = `${code}|${B.normalize(r.descripcion)}`;
      if (!components.has(id)) components.set(id, { name: text(r, 'descripcion'), code, values: new Map() });
      const value = toNumber(r.valor);
      if (value !== null) components.get(id)!.values.set(B.monthIndex(text(r, 'periodo')), value);
    }
    return { components: [...components.values()], truncated: all.truncated };
  });

  let bars: Bar[] = [];
  let omitted = 0;
  if (range && data.data) {
    const names = new Map<string, number>();
    data.data.components.forEach(c => names.set(c.name, (names.get(c.name) ?? 0) + 1));
    const general: Bar[] = [];
    for (const c of data.data.components) {
      const value = B.variation(c.values, range.from, range.to, range.mode);
      if (value === null) { omitted++; continue; }
      // Si dos componentes comparten nombre, se distinguen por su código.
      const label = names.get(c.name)! > 1 && c.code ? `${c.name} (${c.code})` : c.name;
      if (/nivel general/.test(B.normalize(c.name))) general.push({ label, value, kind: 'total' });
      else bars.push({ label, value });
    }
    bars = [...bars.sort((a, b) => b.value - a.value), ...general];
  }

  const select = (field: string, label: string, values: string[], value: string, all?: string) => values.length > 1 && (
    <label className="dim">{label}
      <select value={value} onChange={e => setChosen(c => ({ ...c, [field]: e.target.value }))}>
        {all && <option value="">{all}</option>}
        {values.map(v => <option key={v} value={v}>{v}</option>)}
      </select>
    </label>
  );
  const error = options.error || data.error;
  const caption = !range ? '' : `Variación acumulada (%) · ${ds.title}, ${serie ? (/^serie/i.test(serie) ? serie.toLowerCase() : `serie ${serie.toLowerCase()}`) : 'serie publicada'}${cuadro ? `, ${cuadro}` : ''} · ${B.rangeLabel(range.from, range.to)}${range.mode === 'yoy' ? ` vs. ${B.rangeLabel(range.from - 12, range.to - 12)}` : ' (punta a punta)'}`;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div><strong>Componentes del índice</strong><small>Variación de cada componente en el período que elijas</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {range && (
        <div className="filters">
          <PeriodRange range={range} onFrom={setFrom} onTo={setTo} onMode={setMode} />
          {select('serie', 'Serie', seriesList, serie)}
          {select('cuadro_web', 'Cuadro / apertura', cuadros, cuadro, 'Todos los componentes')}
          {select('indicador', 'Indicador', indicators, indicator)}
          {select('tipo_de_indicador', 'Tipo', types, type)}
        </div>
      )}
      {invalid && <div className="notice error">{invalid}</div>}
      {data.data?.truncated && <div className="notice">La consulta es muy extensa y se muestra incompleta. Acortá el período o elegí un cuadro.</div>}
      {omitted > 0 && !invalid && <div className="notice">Componentes sin todos los meses del período (no se grafican): {omitted}.</div>}
      {bars.length && range && !invalid ? (
        <BarChart name={`econsur-${ds.id}-${B.periodOf(range.from)}-${B.periodOf(range.to)}`} bars={bars} caption={caption} signed suffix="%" />
      ) : !invalid && !error && <div className="chart-empty">{data.loading || options.loading ? 'Calculando…' : 'No hay datos completos para ese período.'}</div>}
    </div>
  );
}
