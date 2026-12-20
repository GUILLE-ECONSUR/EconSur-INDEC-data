'use client';
import { useState } from 'react';
import { Download, FileSpreadsheet, Info } from 'lucide-react';
import { loadCpi } from '@/lib/analysis';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { runX13 } from '@/lib/emae';
import { byId, loadOptions, normalize, optionLabel, type Row } from '@/lib/series';
import * as S from '@/lib/stats';
import { choose, fromInput, loadIndex, text, toInput, unique, usableRows } from '@/lib/prices';
import Chart from './Chart';
import type { ChartSeries, ChartStyle } from '@/lib/chart';

export const ICC_VIEW = { id: 'icc-componentes', base: 'icc', category: 'Construcción', title: 'Componentes del ICC' };

const MAX = 8;
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#8e5bd6', '#c0392b', '#17a2b8'];
const FILTERS: { field: string; label: string; preference: RegExp }[] = [
  { field: 'indicador', label: 'Indicador', preference: /icc|costo/ },
  { field: 'region', label: 'Región', preference: /^nacional$|gba/ },
  { field: 'clasificador', label: 'Clasificador', preference: /./ }
];
const PERIODS = { month: 'Último mes', year: 'Últimos 12 meses', ytd: 'Acumulado del año', custom: 'Entre dos fechas' } as const;
type PeriodKey = keyof typeof PERIODS;

function cascade(all: Row[], chosen: Record<string, string>) {
  let rows = all;
  const choices: { field: string; label: string; values: string[]; value: string }[] = [];
  for (const f of FILTERS) {
    const values = unique(rows, f.field);
    if (!values.length) continue;
    let value = choose(values, chosen[f.field], f.preference);
    if (f.field === 'clasificador' && !values.includes(chosen[f.field])) {
      const general = rows.find(r => normalize(text(r, 'nivel')) === 'nivel general');
      if (general) value = text(general, 'clasificador');
    }
    rows = rows.filter(r => text(r, f.field) === value);
    choices.push({ ...f, values, value });
  }
  return { rows, choices };
}

function components(rows: Row[]) {
  const found = new Map<string, Row>();
  for (const r of rows) {
    const id = `${text(r, 'codigo_apertura')}|${text(r, 'descripcion')}`;
    if (!found.has(id)) found.set(id, r);
  }
  const list = [...found].map(([id, row]) => ({ id, row, name: text(row, 'descripcion') || text(row, 'codigo_apertura') }));
  return list
    .map(a => ({ ...a, name: list.filter(o => o.name === a.name).length > 1 ? `${a.name} (${text(a.row, 'codigo_apertura') || text(a.row, 'nivel')})` : a.name }))
    .sort((a, b) => (normalize(text(a.row, 'nivel')) === 'nivel general' ? -1 : 0) - (normalize(text(b.row, 'nivel')) === 'nivel general' ? -1 : 0)
      || text(a.row, 'codigo_apertura').localeCompare(text(b.row, 'codigo_apertura'), 'es', { numeric: true }));
}

const shortName = (s: string) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);

export default function IccComponents({ version }: { version: number }) {
  const ds = byId('icc');
  const options = useAsync(`icc-comp:options:${version}`, signal => loadOptions(ds, signal));
  const usable = usableRows(options.data?.rows ?? []);
  const cpi = useAsync(`icc-comp:cpi:${version}`, signal => loadCpi(signal));

  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[] | null>(null);
  const [sa, setSa] = useState<string[]>([]);
  const [adjust, setAdjust] = useState(false);
  const [constant, setConstant] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [useBase, setUseBase] = useState(true);
  const [baseText, setBase] = useState('');
  const [styles, setStyles] = useState<Record<string, ChartStyle>>({});

  const view = cascade(usable.rows, chosen);
  const list = components(view.rows);
  const scope = JSON.stringify(view.choices.map(c => c.value));
  const defaults = (() => {
    const wanted = list.filter(a => /nivel general|material|mano de obra|gastos generales/.test(normalize(a.name)));
    return (wanted.length ? wanted : list).slice(0, 4).map(a => a.id);
  })();
  const ids = (picked ?? defaults).filter(id => list.some(a => a.id === id)).slice(0, MAX);
  const selected = list.filter(a => ids.includes(a.id));
  const toggle = (id: string) => setPicked(ids.includes(id) ? ids.filter(x => x !== id) : ids.length < MAX ? [...ids, id] : ids);

  const data = useAsync(options.data && selected.length ? `icc-comp:lines:${version}:${scope}:${ids.join(';')}` : '', signal =>
    Promise.all(selected.map(async a => ({ id: a.id, name: a.name, series: await loadIndex(ds, options.data!, a.row, usable.chained, signal) }))));

  // 1) IPC: a precios de un mes. 2) Desestacionalización de las series tildadas.
  const cpiLast = cpi.data ? S.sortedKeys(cpi.data).at(-1) : undefined;
  const dataLast = data.data ? Math.max(...data.data.map(s => S.sortedKeys(s.series).at(-1) ?? -Infinity)) : undefined;
  const constantMonth = fromInput(constant) ?? (cpiLast !== undefined && dataLast !== undefined ? Math.min(cpiLast, dataLast) : cpiLast);
  const reference = constantMonth === undefined ? undefined : cpi.data?.values.get(constantMonth);
  const real = (data.data ?? []).map(s => {
    if (!adjust) return s;
    const values = new Map<number, number>();
    if (cpi.data && reference) for (const [t, v] of s.series.values) { const c = cpi.data.values.get(t); if (c) values.set(t, (v * reference) / c); }
    return { ...s, series: { freq: 12 as const, values } };
  });
  const saIds = sa.filter(id => ids.includes(id));
  const ready = !adjust || (!!cpi.data && !!reference);
  const adjusted = useAsync(data.data && ready && saIds.length
    ? `icc-comp:sa:${version}:${scope}:${saIds.join(';')}:${adjust ? constantMonth : 'nominal'}` : '', async signal => {
    const out = new Map<string, S.TimeSeries>();
    for (const s of real.filter(r => saIds.includes(r.id))) out.set(s.id, { freq: 12, values: (await runX13(s.series.values, signal)).sa });
    return out;
  });
  const shown = real.map(s => (saIds.includes(s.id) ? { ...s, series: adjusted.data?.get(s.id), name: `${s.name} (desest.)` } : s));
  const waiting = saIds.length > 0 && !adjusted.data && !adjusted.error;

  const available = Array.from(new Set(shown.flatMap(s => (s.series ? S.sortedKeys(s.series) : [])))).sort((a, b) => a - b);
  const first = available[0], last = available.at(-1);
  const start = fromInput(from) ?? first;
  const end = fromInput(to) ?? last;
  const months = available.filter(t => t >= start! && t <= end!);
  const baseMonth = useBase ? (fromInput(baseText) ?? start) : undefined;
  const scaled = shown.map(s => {
    const b = baseMonth === undefined ? undefined : s.series?.values.get(baseMonth);
    return { ...s, at: (t: number) => { const v = s.series?.values.get(t); return v === undefined ? null : baseMonth === undefined ? v : b ? (v / b) * 100 : null; } };
  });
  const unit = baseMonth !== undefined ? `${S.formatPeriod(baseMonth, 12)} = 100` : adjust ? `pesos de ${constantMonth === undefined ? '' : S.formatPeriod(constantMonth, 12)}` : 'índice';
  const lineSeries: ChartSeries[] = scaled.map(s => ({ key: s.id, name: s.name, color: COLORS[ids.indexOf(s.id)], axis: 'left', unit, values: months.map(s.at) }));
  const exportRows: Row[] = months.map(t => Object.fromEntries([['periodo', S.formatPeriod(t, 12)], ...scaled.map(s => [s.name, s.at(t)])]));
  const columns = ['periodo', ...scaled.map(s => s.name)];
  const rangeError = start !== undefined && end !== undefined && start > end ? 'La fecha “Desde” debe ser anterior a “Hasta”.' : '';
  const baseError = baseMonth !== undefined && months.length && !months.includes(baseMonth) ? 'El mes base debe estar dentro del período graficado.' : '';

  // ---- Barras verticales: componentes por período ----
  const [periods, setPeriods] = useState<PeriodKey[]>(['month', 'year', 'ytd']);
  const [barRef, setBarRef] = useState('');
  const [barFrom, setBarFrom] = useState('');
  const ref = fromInput(barRef) ?? dataLast;
  const customFrom = fromInput(barFrom) ?? (ref === undefined ? undefined : ref - 24);
  const against = (p: PeriodKey) => ref === undefined ? undefined : p === 'month' ? ref - 1 : p === 'year' ? ref - 12 : p === 'ytd' ? Math.floor(ref / 12) * 12 - 1 : customFrom;
  const togglePeriod = (p: PeriodKey) => setPeriods(list => (list.includes(p) ? list.filter(x => x !== p) : [...list, p]));
  const barLabels = real.map(s => shortName(s.name));
  const barSeries: ChartSeries[] = (Object.keys(PERIODS) as PeriodKey[]).filter(p => periods.includes(p)).map((p, i) => {
    const a = against(p);
    const name = p === 'custom' && a !== undefined && ref !== undefined ? `${S.formatPeriod(a, 12)} a ${S.formatPeriod(ref, 12)}` : PERIODS[p];
    return {
      key: p, name, color: COLORS[i], axis: 'left' as const, unit: adjust ? 'variación real %' : 'variación %',
      values: real.map(s => { const x = a === undefined ? undefined : s.series.values.get(a); const y = ref === undefined ? undefined : s.series.values.get(ref); return x && y !== undefined && a! < ref! ? (y / x - 1) * 100 : null; })
    };
  });
  const barStyles = Object.fromEntries(barSeries.map(s => [s.key, styles[s.key] ?? { type: 'bar', label: true }])) as Record<string, ChartStyle>;

  const selects = view.choices.filter(x => x.values.length > 1).map(x => (
    <label className="dim" key={x.field}>{x.label}
      <select value={x.value} onChange={e => { setChosen({ ...Object.fromEntries(view.choices.map(y => [y.field, y.value])), [x.field]: e.target.value }); setPicked(null); setSa([]); }}>
        {x.values.map(v => <option key={v} value={v}>{optionLabel(v)}</option>)}
      </select>
    </label>
  ));
  const error = options.error || data.error || adjusted.error || (adjust ? cpi.error : '');

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">CONSTRUCCIÓN</div>
          <h3>{ICC_VIEW.title}</h3>
          <p>Evolución comparada de los componentes del Índice del costo de la construcción, con ajuste por IPC, desestacionalización y base a elección.</p>
          <p className="catalog-note"><Info size={12} /> El ajuste por IPC usa el IPC Nacional, Nivel general, en número índice (desde diciembre de 2016). La desestacionalización usa X-13ARIMA-SEATS con la configuración del Laboratorio.</p>
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {options.loading && <div className="chart-empty">Cargando componentes disponibles…</div>}

      <div className="chart-card" data-testid="icc-evolucion">
        <div className="chart-head">
          <div><strong>Evolución de los componentes</strong><small>{adjust ? 'En términos reales (deflactado por IPC)' : 'Nominal'}{baseMonth !== undefined ? ` · base 100 = ${S.formatPeriod(baseMonth, 12)}` : ''}</small></div>
          <div className="export-actions">
            <button className="download" disabled={!months.length} onClick={() => downloadCsv('econsur-icc-componentes', columns, exportRows)}><Download size={14} /> CSV</button>
            <button className="download" disabled={!months.length} onClick={() => downloadExcel('econsur-icc-componentes', columns, exportRows)}><FileSpreadsheet size={14} /> Excel</button>
          </div>
        </div>
        <div className="filters">{selects}</div>
        {!!list.length && (
          <>
            <div className="list-title">COMPONENTES A GRAFICAR ({ids.length} de {MAX}) · TILDÁ “DESEST.” PARA SACARLE LA ESTACIONALIDAD</div>
            <div className="compare-picker" style={{ maxHeight: 210, overflowY: 'auto', marginBottom: 14 }}>
              {list.map(a => (
                <div key={a.id} className="compare-option" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                    <input type="checkbox" checked={ids.includes(a.id)} disabled={!ids.includes(a.id) && ids.length >= MAX} onChange={() => toggle(a.id)} />
                    <span>{a.name}</span>
                  </label>
                  <label className="check" style={{ opacity: ids.includes(a.id) ? 1 : 0.4 }}>
                    <input type="checkbox" disabled={!ids.includes(a.id)} checked={sa.includes(a.id)} onChange={() => setSa(x => (x.includes(a.id) ? x.filter(i => i !== a.id) : [...x, a.id]))} /> Desest.
                  </label>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="filters">
          <label className="dim">Desde
            <input type="month" className="date-input" value={toInput(start)} min={toInput(first)} max={toInput(last)} onChange={e => setFrom(e.target.value)} />
          </label>
          <label className="dim">Hasta
            <input type="month" className="date-input" value={toInput(end)} min={toInput(first)} max={toInput(last)} onChange={e => setTo(e.target.value)} />
          </label>
          {(from || to) && <button className="clear-filters" onClick={() => { setFrom(''); setTo(''); }}>Toda la serie</button>}
          <label className="check"><input type="checkbox" checked={useBase} onChange={e => setUseBase(e.target.checked)} /> Base 100</label>
          {useBase && (
            <label className="dim">Mes base
              <input type="month" className="date-input" value={toInput(baseMonth)} min={toInput(start)} max={toInput(end)} onChange={e => setBase(e.target.value)} />
            </label>
          )}
          <label className="check"><input type="checkbox" checked={adjust} onChange={e => setAdjust(e.target.checked)} /> Ajustar por IPC</label>
          {adjust && (
            <label className="dim">A precios de
              <input type="month" className="date-input" value={toInput(constantMonth)} max={toInput(cpiLast)} onChange={e => setConstant(e.target.value)} />
            </label>
          )}
        </div>
        {adjust && !!cpi.data && !reference && <div className="notice">No hay IPC para {constantMonth === undefined ? 'ese mes' : S.formatPeriod(constantMonth, 12)}. Elegí otro mes en “A precios de”.</div>}
        {rangeError && <div className="notice error">{rangeError}</div>}
        {baseError && <div className="notice error">{baseError}</div>}
        {months.length && lineSeries.length && !rangeError && !baseError ? (
          <div className="many-series"><Chart name="econsur-icc-componentes" height={400} labels={months.map(t => S.formatPeriod(t, 12))} series={lineSeries} /></div>
        ) : <div className="chart-empty">{data.loading || waiting || (adjust && cpi.loading) ? (waiting ? 'Desestacionalizando con X-13…' : 'Calculando…') : error ? '' : !ids.length && list.length ? 'Elegí al menos un componente.' : 'No hay datos para esta combinación.'}</div>}
      </div>

      <div className="chart-card" data-testid="icc-barras">
        <div className="chart-head">
          <div><strong>Variación de los componentes por período</strong><small>Columnas: un grupo por componente y una columna por período · {adjust ? 'variación real (deflactada por IPC)' : 'variación nominal'}</small></div>
        </div>
        <div className="filters">
          {(Object.keys(PERIODS) as PeriodKey[]).map(p => (
            <label className="check" key={p}><input type="checkbox" checked={periods.includes(p)} onChange={() => togglePeriod(p)} /> {PERIODS[p]}</label>
          ))}
          {periods.includes('custom') && (
            <label className="dim">Desde
              <input type="month" className="date-input" value={toInput(customFrom)} max={toInput(dataLast)} onChange={e => setBarFrom(e.target.value)} />
            </label>
          )}
          <label className="dim">{periods.includes('custom') ? 'Hasta' : 'Mes de referencia'}
            <input type="month" className="date-input" value={toInput(ref)} max={toInput(dataLast)} onChange={e => setBarRef(e.target.value)} />
          </label>
        </div>
        {barSeries.length && barLabels.length ? (
          <div className="many-series"><Chart name="econsur-icc-barras" height={380} labels={barLabels} series={barSeries} styles={barStyles} onStyle={(k, st) => setStyles(x => ({ ...x, [k]: st }))} /></div>
        ) : <div className="chart-empty">{data.loading ? 'Calculando…' : 'Elegí al menos un período y un componente.'}</div>}
      </div>
    </div>
  );
}
