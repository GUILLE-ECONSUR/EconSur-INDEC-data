'use client';
import { useUrlState } from '@/lib/url-state';
import { Download, FileSpreadsheet, Info } from 'lucide-react';
import { headlineCpi } from '@/lib/analysis';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { byId, fmt, loadOptions, loadSeries, normalize, optionLabel, resolveSelection, type Options, type Row, type Selection } from '@/lib/series';
import * as S from '@/lib/stats';
import Chart from './Chart';

export const REAL_WAGES_VIEW = { id: 'salarios-reales', base: 'salarios', category: 'Trabajo e ingresos', title: 'Salarios reales' };

const MAX = 4;
// El color sigue a la serie elegida.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600'];
const DEFAULT_WAGES = ['nivel general', 'sector privado registrado', 'sector publico'];
const SOURCES = [
  { id: 'ipc', title: 'Precios al consumidor (IPC)' },
  { id: 'sipm', title: 'Precios mayoristas (SIPM)' },
  { id: 'icc', title: 'Costo de la construcción (ICC)' },
  { id: 'canastas', title: 'Canasta básica total (poder de compra)' },
  { id: 'crianza', title: 'Canasta de crianza (poder de compra)' }
];
// Las canastas están en pesos: el cociente muestra cuántas compra el salario.
const BASKETS = ['canastas', 'crianza'];

/** Solo filas publicadas como número índice: una variación no sirve para deflactar. */
function onlyIndexes(options: Options): Options {
  const rows = options.rows.filter(r => /^indice/.test(normalize(String(r.tipo_de_indicador ?? '')))
    || /^indice/.test(normalize(String(r.tipo_de_indicador_descripcion ?? ''))));
  return { ...options, rows };
}

function wageChoices(options: Options) {
  const ds = byId('salarios');
  const found = new Map<string, { name: string; code: string; selection: Selection }>();
  for (const r of onlyIndexes(options).rows) {
    const chosen = Object.fromEntries(ds.dims.map(d => [d, String(r[d])]));
    const id = `${r.descripcion}|${r.codigo}`;
    if (!found.has(id)) found.set(id, { name: String(r.descripcion), code: String(r.codigo), selection: resolveSelection(ds, options, chosen).selection });
  }
  const list = Array.from(found, ([id, v]) => ({ id, ...v }));
  return list
    .map(c => ({ ...c, name: list.filter(o => o.name === c.name).length > 1 ? `${c.name} (${c.code})` : c.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

const toInput = (t: number | undefined) => (t === undefined ? '' : `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`);
const fromInput = (value: string) => S.parsePeriod(value.replace('-', ''))?.t;
const signed = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${fmt(v)}%`);

export default function RealWages({ version }: { version: number }) {
  const [picked, setPicked] = useUrlState<string[] | null>('sal.picked', null);
  const [source, setSource] = useUrlState('sal.source', 'ipc');
  const [chosen, setChosen] = useUrlState<Selection>('sal.chosen', {});
  const [tramo, setTramo] = useUrlState('sal.tramo', '');
  const [from, setFrom] = useUrlState('sal.from', '');
  const [to, setTo] = useUrlState('sal.to', '');
  const [base, setBase] = useUrlState('sal.base', '');

  const wages = byId('salarios');
  const wageOptions = useAsync(`real:wages:${version}`, signal => loadOptions(wages, signal));
  const choices = wageOptions.data ? wageChoices(wageOptions.data) : [];
  const defaults = DEFAULT_WAGES.map(n => choices.find(c => normalize(c.name) === n)?.id).filter((id): id is string => !!id);
  const ids = (picked ?? (defaults.length ? defaults : choices.slice(0, 1).map(c => c.id))).filter(id => choices.some(c => c.id === id));
  const selected = choices.filter(c => ids.includes(c.id));
  const toggle = (id: string) => setPicked(ids.includes(id) ? ids.filter(x => x !== id) : ids.length < MAX ? [...ids, id] : ids);

  const basket = BASKETS.includes(source);
  const priceDs = byId(source);
  const measure = priceDs.measures.find(m => m.field === tramo) ?? priceDs.measures[0];
  const priceOptions = useAsync(`real:prices:${source}:${version}`, async signal => {
    const options = await loadOptions(priceDs, signal);
    return basket ? options : onlyIndexes(options);
  });
  let resolved: ReturnType<typeof resolveSelection> | undefined;
  let priceError = priceOptions.error;
  if (priceOptions.data) {
    if (!basket && !priceOptions.data.rows.length) priceError = 'INDEC no publica series en número índice para esta fuente.';
    else {
      // El IPC arranca siempre en Nacional · Nivel general; después manda lo que elija el usuario.
      let initial: Selection = {};
      if (source === 'ipc') try { initial = headlineCpi(priceOptions.data); } catch (e) {
        if (!Object.keys(chosen).length) priceError = (e as Error).message;
      }
      if (source === 'canastas') initial = {};
      if (!priceError) resolved = resolveSelection(priceDs, priceOptions.data, { ...initial, ...chosen },
        source === 'canastas' ? { descripcion: [/canasta basica total/] } : {});
    }
  }
  // La consulta fija también el tipo de indicador (número índice), aunque no se muestre como filtro.
  const priceRow = resolved && priceOptions.data!.rows.find(r => Object.entries(resolved!.selection).every(([d, v]) => String(r[d]) === v));
  const priceQuery = source === 'crianza' ? {} : priceRow && {
    ...resolved!.selection,
    ...Object.fromEntries(['tipo_de_indicador', 'tipo_de_indicador_descripcion'].filter(d => priceRow[d] != null).map(d => [d, String(priceRow[d])]))
  };
  const priceKey = priceQuery ? JSON.stringify(priceQuery) : '';
  const prices = useAsync(priceQuery ? `real:deflator:${source}:${version}:${priceKey}:${measure.field}` : '', async signal => {
    const series = await loadSeries(priceDs, priceQuery!, measure, signal);
    if (series.duplicated) throw new Error('El índice elegido devuelve varios valores por período. Precisá los filtros.');
    return S.toSeries(series.points);
  });

  const wageKey = selected.map(c => c.id).join(';');
  const nominal = useAsync(selected.length ? `real:nominal:${version}:${wageKey}` : '', signal =>
    Promise.all(selected.map(async c => {
      const series = await loadSeries(wages, c.selection, wages.measures[0], signal);
      if (series.duplicated) throw new Error(`${c.name}: la serie devuelve varios valores por período.`);
      return { id: c.id, series: S.toSeries(series.points) };
    })));

  // Salario / precios, mes a mes. La escala se define después, al llevar a base 100.
  const real = nominal.data && prices.data ? selected.map(c => {
    const w = nominal.data!.find(x => x.id === c.id)!.series;
    const values = new Map<number, number>();
    for (const [t, v] of w.values) { const p = prices.data!.values.get(t); if (p) values.set(t, v / p); }
    return { ...c, series: { freq: 12, values } as S.TimeSeries };
  }) : [];

  const available = Array.from(new Set(real.flatMap(r => Array.from(r.series.values.keys())))).sort((a, b) => a - b);
  const first = available[0];
  const last = available.at(-1);
  const start = fromInput(from) ?? first;
  const end = fromInput(to) ?? last;
  const months = available.filter(t => t >= start! && t <= end!);

  // Una misma fecha base para todas: la pedida o el primer mes posterior en que todas tengan dato.
  const wanted = fromInput(base) ?? months[0];
  const baseMonth = wanted === undefined ? undefined : available.find(t => t >= wanted && real.every(r => r.series.values.get(t)));
  const indexed = baseMonth === undefined ? [] : real.map(r => ({ ...r, series: S.rebase(r.series, [baseMonth]) }));
  const baseText = baseMonth === undefined ? '' : S.formatPeriod(baseMonth, 12);

  const summary = indexed.map(r => {
    const keys = months.filter(t => r.series.values.has(t));
    const a = keys[0], b = keys.at(-1);
    return {
      id: r.id, name: r.name, last: b,
      value: b === undefined ? null : r.series.values.get(b)!,
      monthly: b === undefined ? null : S.percentChange(r.series, 1).values.get(b),
      yearly: b === undefined ? null : S.percentChange(r.series, 12).values.get(b),
      period: a === undefined || b === undefined ? null : (r.series.values.get(b)! / r.series.values.get(a)! - 1) * 100
    };
  });

  const deflator = source === 'crianza' ? measure.label : priceRow ? ['indicador', 'region', 'descripcion']
    .filter(d => priceRow[d] != null && !(d === 'indicador' && source === 'ipc')).map(d => String(priceRow[d])).join(' · ') : '';
  const sourceName = SOURCES.find(s => s.id === source)!.title;
  const error = wageOptions.error || priceError || nominal.error || prices.error;
  const columns = indexed.map(r => `${r.name} (real, ${baseText} = 100)`);
  const exportRows: Row[] = months.map(t => Object.fromEntries([['periodo', S.formatPeriod(t, 12)], ...indexed.map((r, i) => [columns[i], r.series.values.get(t) ?? null])]));

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">TRABAJO E INGRESOS</div>
          <h3>Salarios reales</h3>
          <p>Índice de salarios deflactado por el índice de precios que elijas, en base 100.</p>
          <p className="catalog-note"><Info size={12} /> Cálculo propio: (salario ÷ precios) del mes, sobre (salario ÷ precios) del mes base, × 100.</p>
        </div>
        <div className="export-actions">
          <button className="download" disabled={!exportRows.length || !columns.length} onClick={() => downloadCsv('econsur-salarios-reales', ['periodo', ...columns], exportRows)}><Download size={14} /> CSV</button>
          <button className="download" disabled={!exportRows.length || !columns.length} onClick={() => downloadExcel('econsur-salarios-reales', ['periodo', ...columns], exportRows)}><FileSpreadsheet size={14} /> Excel</button>
        </div>
      </div>
      {error && <div className="notice error"><strong>No se pudo calcular.</strong><span>{error}</span></div>}

      <div className="list-title">1. SERIES DE SALARIOS ({ids.length} de {MAX})</div>
      {wageOptions.loading ? <span className="updated">Cargando series disponibles…</span> : (
        <div className="compare-picker">
          {choices.map(c => (
            <label key={c.id} className="compare-option">
              <input type="checkbox" checked={ids.includes(c.id)} disabled={!ids.includes(c.id) && ids.length >= MAX} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          ))}
        </div>
      )}

      <div className="list-title" style={{ marginTop: 18 }}>2. ÍNDICE DE PRECIOS PARA DEFLACTAR</div>
      <div className="filters">
        <label className="dim">Fuente
          <select value={source} onChange={e => { setSource(e.target.value); setChosen({}); }}>{SOURCES.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
        </label>
        {resolved?.choices.map(({ dim, options: values }) => (
          <label className="dim" key={dim}>{dim === 'descripcion' ? 'índice' : dim.replace(/_cod$/, '').replace(/_/g, ' ')}
            <select value={resolved!.selection[dim] ?? ''} onChange={e => setChosen({ ...resolved!.selection, [dim]: e.target.value })}>
              {values.map(v => <option key={v} value={v}>{optionLabel(v)}</option>)}
            </select>
          </label>
        ))}
        {source === 'crianza' && (
          <label className="dim">Tramo de edad
            <select value={measure.field} onChange={e => setTramo(e.target.value)}>{priceDs.measures.map(m => <option key={m.field} value={m.field}>{m.label}</option>)}</select>
          </label>
        )}
        {priceOptions.loading && <span className="updated">Cargando índices disponibles…</span>}
      </div>

      <div className="list-title">3. PERÍODO Y BASE 100</div>
      <div className="filters">
        <label className="dim">Desde
          <input type="month" className="date-input" value={toInput(start)} min={toInput(first)} max={toInput(last)} onChange={e => setFrom(e.target.value)} />
        </label>
        <label className="dim">Hasta
          <input type="month" className="date-input" value={toInput(end)} min={toInput(first)} max={toInput(last)} onChange={e => setTo(e.target.value)} />
        </label>
        <label className="dim">Base 100 en
          <input type="month" className="date-input" value={base || toInput(baseMonth)} min={toInput(first)} max={toInput(last)} onChange={e => setBase(e.target.value)} />
        </label>
        {(from || to || base) && <button className="clear-filters" onClick={() => { setFrom(''); setTo(''); setBase(''); }}>Restablecer fechas</button>}
      </div>
      {start !== undefined && end !== undefined && start > end && <div className="notice">La fecha “Desde” debe ser anterior a “Hasta”.</div>}
      {base && baseMonth !== undefined && baseMonth !== wanted && <div className="notice">No todas las series tienen dato en la fecha base elegida: se usa {baseText}.</div>}
      {!!real.length && !!months.length && baseMonth === undefined && <div className="notice">No hay un mes, desde la fecha base elegida, con dato en todas las series. Elegí otra base.</div>}

      <div className="chart-card">
        <div className="chart-head">
          <div><strong>Salarios reales{baseText && ` (${baseText} = 100)`}</strong><small>{deflator && `Deflactado por ${sourceName}: ${deflator}`}{basket && ' · Índice de salarios nacional frente a una canasta que INDEC valoriza para el GBA'}</small></div>
        </div>
        {!ids.length && !wageOptions.loading ? <div className="chart-empty">Elegí al menos una serie de salarios.</div>
          : indexed.length && months.length ? (
            <>
              <Chart name="econsur-salarios-reales" height={400} labels={months.map(t => S.formatPeriod(t, 12))}
                series={indexed.map(r => ({ key: r.id, name: r.name, color: COLORS[ids.indexOf(r.id)], axis: 'left' as const, unit: `${baseText} = 100`, values: months.map(t => r.series.values.get(t) ?? null) }))} />
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Serie</th><th>Último dato</th><th>Índice real</th><th>Var. real mensual</th><th>Var. real interanual</th><th>Var. real en el período</th></tr></thead>
                  <tbody>{summary.map(s => (
                    <tr key={s.id}><td>{s.name}</td><td>{s.last === undefined ? '—' : S.formatPeriod(s.last, 12)}</td><td>{fmt(s.value)}</td><td>{signed(s.monthly)}</td><td>{signed(s.yearly)}</td><td>{signed(s.period)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          ) : <div className="chart-empty">{error ? '' : wageOptions.loading || priceOptions.loading || nominal.loading || prices.loading ? 'Calculando…' : 'No hay datos para esta combinación.'}</div>}
      </div>
    </div>
  );
}
