'use client';
import { useUrlState } from '@/lib/url-state';
import { Download, FileSpreadsheet, Info } from 'lucide-react';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { byId, loadOptions, normalize, type Row } from '@/lib/series';
import * as S from '@/lib/stats';
import { choose, fromInput, loadIndex, text, toInput, unique, usableRows } from '@/lib/prices';
import Chart from './Chart';
import BarChart from './BarChart';
import type { Bar } from '@/lib/draw-bars';

export const IPC_CATEGORIES_VIEW = { id: 'ipc-categorias', base: 'ipc', category: 'Precios', title: 'IPC por categorías' };

const GROUPS = {
  divisiones: { title: 'Divisiones COICOP', test: (r: Row) => normalize(text(r, 'nivel')) === 'division' },
  categorias: { title: 'Estacionales, Núcleo y Regulados', test: (r: Row) => /^(estacional(es)?|nucleo|regulados?)$/.test(normalize(text(r, 'descripcion'))) },
  bys: { title: 'Bienes y servicios', test: (r: Row) => /^(bienes|servicios)$/.test(normalize(text(r, 'descripcion'))) }
};
type Group = keyof typeof GROUPS;
const isGeneral = (r: Row) => normalize(text(r, 'descripcion')) === 'nivel general';

const CHANGES = { 1: 'Variación mensual', 3: 'Variación trimestral', 12: 'Variación interanual' };
type Lag = keyof typeof CHANGES;
const PERIODS = { month: 'Último mes (vs. mes anterior)', year: 'Último año (vs. mismo mes del año anterior)', ytd: 'Acumulado del año (vs. diciembre anterior)' };
type Period = keyof typeof PERIODS;

const GENERAL_COLOR = '#123c66';
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#8b5cf6', '#d1242f', '#0891b2', '#8d6e63', '#84a100', '#8c959f'];

export default function IpcCategories({ version }: { version: number }) {
  const ds = byId('ipc');
  const [regionChoice, setRegion] = useUrlState('ipc.regionChoice', '');
  const [group, setGroup] = useUrlState<Group>('ipc.group', 'divisiones');
  const [lag, setLag] = useUrlState<Lag>('ipc.lag', 1);
  const [from, setFrom] = useUrlState('ipc.from', '');
  const [to, setTo] = useUrlState('ipc.to', '');
  const [hidden, setHidden] = useUrlState<string[]>('ipc.hidden', []);
  const [mode, setMode] = useUrlState<Period>('ipc.mode', 'month');
  const [month, setMonth] = useUrlState('ipc.month', '');

  const options = useAsync(`ipc-cat:options:${version}`, signal => loadOptions(ds, signal));
  const usable = usableRows(options.data?.rows ?? []);
  const regions = unique(usable.rows, 'region');
  const region = choose(regions, regionChoice, /^nacional$/);

  // Una serie por apertura, con el nivel general primero como referencia.
  const found = new Map<string, Row>();
  const inRegion = usable.rows.filter(r => text(r, 'region') === region);
  for (const r of [...inRegion.filter(isGeneral), ...inRegion.filter(GROUPS[group].test).sort((a, b) => text(a, 'codigo').localeCompare(text(b, 'codigo'), 'es', { numeric: true }))]) {
    const name = isGeneral(r) ? 'Nivel general' : text(r, 'descripcion');
    if (!found.has(name)) found.set(name, r);
  }
  const names = [...found.keys()];
  const key = options.data && names.length ? `ipc-cat:data:${version}:${region}:${group}:${names.join('|')}` : '';
  const data = useAsync(key, signal => Promise.all(names.map(async name => ({
    name, series: await loadIndex(ds, options.data!, found.get(name)!, usable.chained, signal)
  }))));

  const loaded = data.data ?? [];
  const color = (name: string) => (name === 'Nivel general' ? GENERAL_COLOR : COLORS[names.filter(n => n !== 'Nivel general').indexOf(name) % COLORS.length]);
  const visible = loaded.filter(s => !hidden.includes(s.name));
  const toggle = (name: string) => setHidden(h => (h.includes(name) ? h.filter(x => x !== name) : [...h, name]));

  // Gráfico de evolución.
  const changes = visible.map(s => ({ name: s.name, series: S.percentChange(s.series, Number(lag)) }));
  const available = Array.from(new Set(loaded.flatMap(s => S.sortedKeys(S.percentChange(s.series, Number(lag)))))).sort((a, b) => a - b);
  const first = available[0];
  const last = available.at(-1);
  const end = fromInput(to) ?? last;
  const start = fromInput(from) ?? (end === undefined || first === undefined ? undefined : Math.max(first, end - 23));
  const months = available.filter(t => t >= start! && t <= end!);
  const exportRows: Row[] = months.map(t => Object.fromEntries([['periodo', S.formatPeriod(t, 12)], ...changes.map(c => [c.name, c.series.values.get(t) ?? null])]));
  const columns = ['periodo', ...changes.map(c => c.name)];
  const file = `econsur-ipc-${group}-${normalize(region)}`;

  // Barras.
  const lastMonth = loaded.length ? Math.max(...loaded.map(s => S.sortedKeys(s.series).at(-1) ?? 0)) : undefined;
  const firstMonth = loaded.length ? Math.min(...loaded.map(s => S.sortedKeys(s.series)[0] ?? Infinity)) : undefined;
  const ref = fromInput(month) ?? lastMonth;
  const against = ref === undefined ? undefined : mode === 'month' ? ref - 1 : mode === 'year' ? ref - 12 : Math.floor(ref / 12) * 12 - 1;
  const bars: Bar[] = [];
  const general: Bar[] = [];
  let omitted = 0;
  if (ref !== undefined && against !== undefined) for (const s of loaded) {
    const a = s.series.values.get(against), b = s.series.values.get(ref);
    if (!a || b === undefined) { omitted++; continue; }
    const value = (b / a - 1) * 100;
    if (s.name === 'Nivel general') general.push({ label: s.name, value, kind: 'total' });
    else bars.push({ label: s.name, value });
  }
  bars.sort((a, b) => b.value - a.value);
  const caption = ref === undefined || against === undefined ? '' : `Variación (%) · IPC ${region}, ${GROUPS[group].title} · ${S.formatPeriod(ref, 12)} vs. ${S.formatPeriod(against, 12)}`;

  const error = options.error || data.error;
  const busy = options.loading || data.loading;
  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">PRECIOS</div>
          <h3>IPC por categorías</h3>
          <p>Evolución y comparación de los componentes del IPC, por región.</p>
          <p className="catalog-note"><Info size={12} /> Variaciones calculadas sobre los números índice de INDEC. La trimestral compara cada mes con el de tres meses antes.</p>
        </div>
      </div>
      {error && <div className="notice error"><strong>No se pudo consultar.</strong><span>{error}</span></div>}
      <div className="filters">
        <label className="dim">Región
          <select value={region} onChange={e => setRegion(e.target.value)}>{regions.map(r => <option key={r}>{r}</option>)}</select>
        </label>
        <label className="dim">Apertura
          <select value={group} onChange={e => { setGroup(e.target.value as Group); setHidden([]); }}>{Object.entries(GROUPS).map(([v, g]) => <option key={v} value={v}>{g.title}</option>)}</select>
        </label>
      </div>
      {options.data && !busy && !error && names.filter(n => n !== 'Nivel general').length === 0 && <div className="notice">INDEC no devolvió series de “{GROUPS[group].title}” para {region}.</div>}

      <div className="chart-card" data-testid="ipc-evolucion">
        <div className="chart-head">
          <div><strong>Evolución por categoría</strong><small>{CHANGES[lag]} (%) · IPC {region}</small></div>
          <div className="export-actions">
            <button className="download" disabled={!months.length || !changes.length} onClick={() => downloadCsv(`${file}-evolucion`, columns, exportRows)}><Download size={14} /> CSV</button>
            <button className="download" disabled={!months.length || !changes.length} onClick={() => downloadExcel(`${file}-evolucion`, columns, exportRows)}><FileSpreadsheet size={14} /> Excel</button>
          </div>
        </div>
        <div className="filters">
          <label className="dim">Variación
            <select value={lag} onChange={e => setLag(Number(e.target.value) as Lag)}>{Object.entries(CHANGES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">Desde
            <input type="month" className="date-input" value={toInput(start)} min={toInput(first)} max={toInput(last)} onChange={e => setFrom(e.target.value)} />
          </label>
          <label className="dim">Hasta
            <input type="month" className="date-input" value={toInput(end)} min={toInput(first)} max={toInput(last)} onChange={e => setTo(e.target.value)} />
          </label>
          {first !== undefined && <button className="clear-filters" onClick={() => { setFrom(toInput(first)); setTo(''); }}>Toda la serie</button>}
        </div>
        {!!loaded.length && (
          <>
            <div className="compare-picker">
              {loaded.map(s => (
                <label key={s.name} className="compare-option">
                  <input type="checkbox" checked={!hidden.includes(s.name)} onChange={() => toggle(s.name)} />
                  <span><i className="swatch" style={{ background: color(s.name) }} /> {s.name}</span>
                </label>
              ))}
            </div>
            <div className="filters" style={{ marginTop: 8 }}>
              <button className="clear-filters" onClick={() => setHidden([])}>Marcar todas</button>
              <button className="clear-filters" onClick={() => setHidden(names)}>Desmarcar todas</button>
            </div>
          </>
        )}
        {start !== undefined && end !== undefined && start > end && <div className="notice">La fecha “Desde” debe ser anterior a “Hasta”.</div>}
        {months.length && changes.length ? (
          <div className="many-series">
            <style>{'.many-series .chart-series{max-height:104px;overflow-y:auto}'}</style>
            <Chart name={`${file}-evolucion`} height={420} labels={months.map(t => S.formatPeriod(t, 12))}
              series={changes.map(c => ({ key: c.name, name: c.name, color: color(c.name), axis: 'left' as const, unit: '%', values: months.map(t => c.series.values.get(t) ?? null) }))} />
          </div>
        ) : <div className="chart-empty">{busy ? 'Cargando series…' : error ? '' : loaded.length && !visible.length ? 'Marcá al menos una categoría.' : 'No hay datos para esta combinación.'}</div>}
      </div>

      <div className="chart-card" data-testid="ipc-barras">
        <div className="chart-head">
          <div><strong>Comparación de variaciones</strong><small>Todas las categorías de la apertura elegida, contra el período anterior</small></div>
        </div>
        <div className="filters">
          <label className="dim">Período
            <select value={mode} onChange={e => setMode(e.target.value as Period)}>{Object.entries(PERIODS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">Mes de referencia
            <input type="month" className="date-input" value={toInput(ref)} min={toInput(firstMonth)} max={toInput(lastMonth)} onChange={e => setMonth(e.target.value)} />
          </label>
          {month && <button className="clear-filters" onClick={() => setMonth('')}>Último dato</button>}
        </div>
        {omitted > 0 && !!bars.length && <div className="notice">Series sin dato en alguno de los dos meses (no se grafican): {omitted}.</div>}
        {bars.length || general.length ? (
          <BarChart name={`${file}-barras-${mode}`} bars={[...bars, ...general]} caption={caption} signed suffix="%" />
        ) : <div className="chart-empty">{busy ? 'Calculando…' : error ? '' : 'No hay datos para ese período.'}</div>}
      </div>
    </div>
  );
}
