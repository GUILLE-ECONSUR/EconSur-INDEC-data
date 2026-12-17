'use client';
import { useState } from 'react';
import { Download, FileSpreadsheet, Info, Search } from 'lucide-react';
import { loadCpi } from '@/lib/analysis';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { byId, loadOptions, normalize, optionLabel, type Row } from '@/lib/series';
import * as S from '@/lib/stats';
import { choose, fromInput, loadIndex, loadRange, relative, text, toInput, unique, usableRows } from '@/lib/prices';
import Chart from './Chart';
import BarChart from './BarChart';
import type { Bar } from '@/lib/draw-bars';

export const WHOLESALE_VIEW = { id: 'mayoristas-analisis', base: 'sipm', category: 'Precios', title: 'Análisis de precios mayoristas' };

const MAX = 6;
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
// Dimensiones que acotan el universo de aperturas, en el orden en que se eligen.
const FILTERS: { field: string; label: string; preference: RegExp }[] = [
  { field: 'operativo', label: 'Operativo', preference: /sipm/ },
  { field: 'indicador', label: 'Índice', preference: /^ipim$/ },
  { field: 'region', label: 'Región', preference: /^nacional$/ },
  { field: 'clasificador', label: 'Clasificador', preference: /general/ },
  { field: 'nivel', label: 'Nivel de apertura', preference: /^nivel general$/ }
];
const LINE_VIEWS = { index: 'Índice base 100', mom: 'Variación mensual (%)', yoy: 'Variación interanual (%)' };
type LineView = keyof typeof LINE_VIEWS;
const PERIODS = { ytd: 'Acumulado del año (vs. diciembre anterior)', year: 'Últimos 12 meses', month: 'Último mes', custom: 'Acumulado entre dos fechas' };
type Period = keyof typeof PERIODS;
const SHOW = { all: 'Todas', up: '15 mayores', down: '15 menores' };
type Show = keyof typeof SHOW;

/** Selectores en cascada: cada uno ofrece solo lo que existe dentro de lo ya elegido. */
function cascade(all: Row[], chosen: Record<string, string>) {
  let rows = all;
  const choices: { field: string; label: string; values: string[]; value: string }[] = [];
  for (const f of FILTERS) {
    const values = unique(rows, f.field);
    if (!values.length) continue;
    let value = choose(values, chosen[f.field], f.preference);
    // El clasificador por defecto es el que contiene el nivel general.
    if (f.field === 'clasificador' && !values.includes(chosen[f.field])) {
      const general = rows.find(r => normalize(text(r, 'nivel')) === 'nivel general');
      if (general) value = text(general, 'clasificador');
    }
    rows = rows.filter(r => text(r, f.field) === value);
    choices.push({ ...f, values, value });
  }
  return { rows, choices };
}

/** Una fila por apertura, con un nombre que no se repite. */
function apertures(rows: Row[]) {
  const found = new Map<string, Row>();
  for (const r of rows) {
    const id = `${text(r, 'codigo_apertura')}|${text(r, 'descripcion')}`;
    if (!found.has(id)) found.set(id, r);
  }
  const list = [...found].map(([id, row]) => ({ id, row, name: text(row, 'descripcion') || text(row, 'codigo_apertura') }));
  return list
    .map(a => ({ ...a, name: list.filter(o => o.name === a.name).length > 1 ? `${a.name} (${text(a.row, 'codigo_apertura')})` : a.name }))
    .sort((a, b) => text(a.row, 'codigo_apertura').localeCompare(text(b.row, 'codigo_apertura'), 'es', { numeric: true }));
}

export default function WholesalePrices({ version }: { version: number }) {
  const ds = byId('sipm');
  const options = useAsync(`sipm-an:options:${version}`, signal => loadOptions(ds, signal));
  const usable = usableRows(options.data?.rows ?? []);
  const cpi = useAsync(`sipm-an:cpi:${version}`, signal => loadCpi(signal));

  // ---- Evolución ----
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<LineView>('index');
  const [adjust, setAdjust] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const line = cascade(usable.rows, chosen);
  const lineApertures = apertures(line.rows);
  const scope = JSON.stringify(line.choices.map(c => c.value));
  const ids = (picked ?? lineApertures.slice(0, 1).map(a => a.id)).filter(id => lineApertures.some(a => a.id === id));
  const selected = lineApertures.filter(a => ids.includes(a.id));
  const toggle = (id: string) => setPicked(ids.includes(id) ? ids.filter(x => x !== id) : ids.length < MAX ? [...ids, id] : ids);
  const data = useAsync(options.data && selected.length ? `sipm-an:lines:${version}:${scope}:${ids.join(';')}` : '', signal =>
    Promise.all(selected.map(async a => ({ id: a.id, name: a.name, series: await loadIndex(ds, options.data!, a.row, usable.chained, signal) }))));

  const adjusted = (data.data ?? []).map(s => ({ ...s, series: adjust && cpi.data ? relative(s.series, cpi.data) : s.series }));
  const transformed = adjusted.map(s => ({ ...s, series: view === 'mom' ? S.percentChange(s.series, 1) : view === 'yoy' ? S.percentChange(s.series, 12) : s.series }));
  const available = Array.from(new Set(transformed.flatMap(s => S.sortedKeys(s.series)))).sort((a, b) => a - b);
  const first = available[0], last = available.at(-1);
  const start = fromInput(from) ?? first;
  const end = fromInput(to) ?? last;
  const months = adjust && !cpi.data ? [] : available.filter(t => t >= start! && t <= end!);
  // Base 100: primer mes del rango en que todas las series elegidas tienen dato.
  const base = view === 'index' ? months.find(t => transformed.every(s => s.series.values.get(t))) : undefined;
  const plotted = view !== 'index' ? transformed : base === undefined ? [] : transformed.map(s => ({ ...s, series: S.rebase(s.series, [base]) }));
  const unit = view === 'index' ? (base === undefined ? 'base 100' : `${S.formatPeriod(base, 12)} = 100`) : '%';
  const exportRows: Row[] = months.map(t => Object.fromEntries([['periodo', S.formatPeriod(t, 12)], ...plotted.map(s => [s.name, s.series.values.get(t) ?? null])]));
  const columns = ['periodo', ...plotted.map(s => s.name)];
  const listed = lineApertures.filter(a => ids.includes(a.id) || !search || normalize(`${text(a.row, 'codigo_apertura')} ${a.name}`).includes(normalize(search)));

  // ---- Barras ----
  const [barChosen, setBarChosen] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Period>('ytd');
  const [barFrom, setBarFrom] = useState('');
  const [barTo, setBarTo] = useState('');
  const [barAdjust, setBarAdjust] = useState(false);
  const [show, setShow] = useState<Show>('all');

  // Arranca en el primer nivel por debajo del general, que es el que tiene algo para comparar.
  const nonGeneral = cascade(usable.rows, {}).choices.length ? usable.rows.filter(r => normalize(text(r, 'nivel')) !== 'nivel general') : [];
  const firstLevel = unique(cascade(usable.rows, {}).choices.length ? nonGeneral : [], 'nivel')[0];
  const bar = cascade(usable.rows, { ...(firstLevel ? { nivel: firstLevel } : {}), ...barChosen });
  const barApertures = apertures(bar.rows);
  const latest = options.data?.latest ? S.parsePeriod(options.data.latest)?.t : undefined;
  const ref = fromInput(barTo) ?? latest;
  const against = ref === undefined ? undefined
    : mode === 'month' ? ref - 1 : mode === 'year' ? ref - 12 : mode === 'ytd' ? Math.floor(ref / 12) * 12 - 1
    : fromInput(barFrom) ?? ref - 24;
  const validRange = ref !== undefined && against !== undefined && against < ref;
  const barFilters = bar.choices.map(c => [c.field, c.value] as [string, string]);
  const barTypes = unique(bar.rows, 'tipo_de_indicador');
  const barType = choose(barTypes, '', /^indice/);
  const barKey = options.data && validRange && bar.rows.length ? `sipm-an:bars:${version}:${JSON.stringify(barFilters)}:${barType}:${against}:${ref}` : '';
  const barData = useAsync(barKey, signal => loadRange(ds, [...barFilters, ['tipo_de_indicador', barType]],
    usable.chained ? { from: against! + 1, to: ref! } : { in: [against!, ref!] }, ['codigo_apertura', 'descripcion'], signal));

  let bars: Bar[] = [];
  const totals: Bar[] = [];
  let omitted = 0;
  if (barData.data && validRange && (!barAdjust || cpi.data)) {
    const byId = new Map(barData.data.map(s => [`${text(s.row, 'codigo_apertura')}|${text(s.row, 'descripcion')}`, s.series]));
    const pa = cpi.data?.values.get(against!), pb = cpi.data?.values.get(ref!);
    for (const a of barApertures) {
      const s = byId.get(a.id);
      let ratio: number | null = null;
      if (s && usable.chained) {
        ratio = 1;
        for (let t = against! + 1; t <= ref!; t++) {
          const v = s.values.get(t);
          if (v === undefined) { ratio = null; break; }
          ratio *= 1 + v / 100;
        }
      } else if (s) {
        const x = s.values.get(against!), y = s.values.get(ref!);
        ratio = x && y !== undefined ? y / x : null;
      }
      if (ratio !== null && barAdjust) ratio = pa && pb ? ratio / (pb / pa) : null;
      if (ratio === null) { omitted++; continue; }
      const item: Bar = { label: a.name, value: (ratio - 1) * 100 };
      if (normalize(text(a.row, 'descripcion')) === 'nivel general') totals.push({ ...item, kind: 'total' });
      else bars.push(item);
    }
    bars.sort((a, b) => b.value - a.value);
    if (show === 'up') bars = bars.slice(0, 15);
    if (show === 'down') bars = bars.slice(-15);
  }
  const barName = (field: string) => bar.choices.find(c => c.field === field)?.value ?? '';
  const caption = !validRange ? '' : `Variación ${barAdjust ? 'real (deflactada por IPC Nacional)' : 'nominal'} (%) · ${barName('indicador') || 'SIPM'}, ${barName('nivel')} · ${S.formatPeriod(ref!, 12)} vs. ${S.formatPeriod(against!, 12)}`;

  const selects = (c: ReturnType<typeof cascade>, set: (v: Record<string, string>) => void) => c.choices
    .filter(x => x.values.length > 1)
    .map(x => (
      <label className="dim" key={x.field}>{x.label}
        <select value={x.value} onChange={e => set({ ...Object.fromEntries(c.choices.map(y => [y.field, y.value])), [x.field]: e.target.value })}>
          {x.values.map(v => <option key={v} value={v}>{optionLabel(v)}</option>)}
        </select>
      </label>
    ));

  const error = options.error;
  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">PRECIOS</div>
          <h3>Análisis de precios mayoristas</h3>
          <p>Evolución por apertura y comparación de variaciones acumuladas del SIPM.</p>
          <p className="catalog-note"><Info size={12} /> El ajuste por IPC usa el IPC Nacional, Nivel general, en número índice (disponible desde diciembre de 2016).</p>
        </div>
      </div>
      {error && <div className="notice error"><strong>No se pudo consultar.</strong><span>{error}</span></div>}
      {options.loading && <div className="chart-empty">Cargando aperturas disponibles…</div>}

      <div className="chart-card" data-testid="sipm-evolucion">
        <div className="chart-head">
          <div><strong>Evolución</strong><small>{LINE_VIEWS[view]} · {adjust ? 'en términos reales (deflactado por IPC)' : 'nominal'}</small></div>
          <div className="export-actions">
            <button className="download" disabled={!months.length || !plotted.length} onClick={() => downloadCsv('econsur-mayoristas-evolucion', columns, exportRows)}><Download size={14} /> CSV</button>
            <button className="download" disabled={!months.length || !plotted.length} onClick={() => downloadExcel('econsur-mayoristas-evolucion', columns, exportRows)}><FileSpreadsheet size={14} /> Excel</button>
          </div>
        </div>
        <div className="filters">
          {selects(line, v => { setChosen(v); setPicked(null); setSearch(''); })}
        </div>
        {!!lineApertures.length && (
          <>
            <div className="list-title">SERIES A GRAFICAR ({ids.length} de {MAX})</div>
            {lineApertures.length > 12 && (
              <div className="filters"><label className="searchbox"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar apertura por nombre o código…" /></label></div>
            )}
            <div className="compare-picker" style={{ maxHeight: 190, overflowY: 'auto', marginBottom: 14 }}>
              {listed.map(a => (
                <label key={a.id} className="compare-option">
                  <input type="checkbox" checked={ids.includes(a.id)} disabled={!ids.includes(a.id) && ids.length >= MAX} onChange={() => toggle(a.id)} />
                  <span>{a.name}</span>
                </label>
              ))}
            </div>
          </>
        )}
        <div className="filters">
          <label className="dim">Mostrar
            <select value={view} onChange={e => setView(e.target.value as LineView)}>{Object.entries(LINE_VIEWS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">Desde
            <input type="month" className="date-input" value={toInput(start)} min={toInput(first)} max={toInput(last)} onChange={e => setFrom(e.target.value)} />
          </label>
          <label className="dim">Hasta
            <input type="month" className="date-input" value={toInput(end)} min={toInput(first)} max={toInput(last)} onChange={e => setTo(e.target.value)} />
          </label>
          {(from || to) && <button className="clear-filters" onClick={() => { setFrom(''); setTo(''); }}>Toda la serie</button>}
          <label className="check"><input type="checkbox" checked={adjust} onChange={e => setAdjust(e.target.checked)} /> Ajustar por IPC</label>
        </div>
        {view === 'index' && base !== undefined && <p className="updated">Base 100: {S.formatPeriod(base, 12)} (cambia con la fecha “Desde”).</p>}
        {adjust && cpi.error && <div className="notice error">{cpi.error}</div>}
        {data.error && <div className="notice error">{data.error}</div>}
        {start !== undefined && end !== undefined && start > end && <div className="notice">La fecha “Desde” debe ser anterior a “Hasta”.</div>}
        {months.length && plotted.length ? (
          <Chart name="econsur-mayoristas-evolucion" height={400} labels={months.map(t => S.formatPeriod(t, 12))}
            series={plotted.map(s => ({ key: s.id, name: s.name, color: COLORS[ids.indexOf(s.id)], axis: 'left' as const, unit, values: months.map(t => s.series.values.get(t) ?? null) }))} />
        ) : <div className="chart-empty">{data.loading || (adjust && cpi.loading) ? 'Calculando…' : data.error || error ? '' : !ids.length && lineApertures.length ? 'Elegí al menos una serie.' : 'No hay datos para esta combinación.'}</div>}
      </div>

      <div className="chart-card" data-testid="sipm-barras">
        <div className="chart-head">
          <div><strong>Variaciones acumuladas por apertura</strong><small>Sector, categorías de tabulación, divisiones, grupos o clases: elegilo en “Nivel de apertura”</small></div>
        </div>
        <div className="filters">
          {selects(bar, setBarChosen)}
          <label className="dim">Período
            <select value={mode} onChange={e => setMode(e.target.value as Period)}>{Object.entries(PERIODS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          {mode === 'custom' && (
            <label className="dim">Desde
              <input type="month" className="date-input" value={toInput(against)} max={toInput(latest)} onChange={e => setBarFrom(e.target.value)} />
            </label>
          )}
          <label className="dim">{mode === 'custom' ? 'Hasta' : 'Mes de referencia'}
            <input type="month" className="date-input" value={toInput(ref)} max={toInput(latest)} onChange={e => setBarTo(e.target.value)} />
          </label>
          {barApertures.length > 15 && (
            <label className="dim">Barras
              <select value={show} onChange={e => setShow(e.target.value as Show)}>{Object.entries(SHOW).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
          )}
          <label className="check"><input type="checkbox" checked={barAdjust} onChange={e => setBarAdjust(e.target.checked)} /> Ajustar por IPC</label>
        </div>
        {ref !== undefined && against !== undefined && !validRange && <div className="notice">La fecha “Desde” debe ser anterior a “Hasta”.</div>}
        {barAdjust && cpi.error && <div className="notice error">{cpi.error}</div>}
        {barData.error && <div className="notice error">{barData.error}</div>}
        {omitted > 0 && <div className="notice">Aperturas sin dato para ese período (no se grafican): {omitted}.</div>}
        {bars.length || totals.length ? (
          <BarChart name={`econsur-mayoristas-${normalize(barName('nivel')).replace(/\s+/g, '-')}`} bars={[...bars, ...totals]} caption={caption} signed suffix="%" />
        ) : <div className="chart-empty">{barData.loading || options.loading || (barAdjust && cpi.loading) ? 'Calculando…' : barData.error || error ? '' : 'No hay datos para esta combinación.'}</div>}
      </div>
    </div>
  );
}
