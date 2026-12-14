'use client';
import { useEffect, useState } from 'react';
import { Database, Download, FileSpreadsheet, Trash2 } from 'lucide-react';
import { datasets } from '@/lib/catalog';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel, downloadFullDataset } from '@/lib/export';
import { byId, fmt, loadOptions, type Row } from '@/lib/series';
import * as S from '@/lib/stats';
import { calcLabel, canDeflate, loadCpi, loadRaw, loadX13, transform, type Calc, type Loaded, type Settings, type Spec } from '@/lib/analysis';
import SeriesPicker from './SeriesPicker';
import Chart from './Chart';
import type { ChartStyle } from '@/lib/chart';
import X13Settings from './X13Settings';

// Orden fijo, validado para daltonismo. El color sigue a la serie, no a su posición.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const MAX = COLORS.length;
const STORAGE = 'series-ar:laboratorio:v1';

type LabSpec = Spec & { color: number; style?: ChartStyle };
type Saved = { specs: LabSpec[]; settings: Settings; from: string; to: string };
const DEFAULT_SETTINGS: Settings = { base: '', frequency: 0, cpiRegion: 'Nacional' };

const make = (color: number, dataset: string, extra: Partial<LabSpec> = {}): LabSpec => ({
  key: `${dataset}-${color}-${Date.now()}`, color, dataset, chosen: {}, measure: byId(dataset).measures[0].field,
  deflate: false, average: 0, calc: 'level', axis: 'left', ...extra
});

const PRESETS: { name: string; build: () => Saved['specs'] }[] = [
  {
    name: 'Actividad, salarios, precios y producción',
    build: () => [
      make(0, 'emae', { calc: 'index', adjusted: true }),
      make(1, 'salarios', { calc: 'index', deflate: true }),
      make(2, 'ipc', { calc: 'index' }),
      make(3, 'ipi-manufacturero', { calc: 'index', adjusted: true })
    ]
  },
  { name: 'Salario real y actividad (doble eje)', build: () => [make(0, 'salarios', { deflate: true }), make(1, 'emae', { axis: 'right' })] },
  { name: 'Inflación y salarios, interanual', build: () => [make(0, 'ipc', { calc: 'yoy' }), make(1, 'salarios', { calc: 'yoy' })] }
];

function restore(): Saved {
  const empty = { specs: [], settings: DEFAULT_SETTINGS, from: '', to: '' };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
    if (!saved?.specs) return empty;
    return { ...empty, ...saved, specs: saved.specs.filter((s: Spec) => datasets.some(d => d.id === s.dataset)) };
  } catch {
    return empty;
  }
}

export default function Lab({ version }: { version: number }) {
  const [state, setState] = useState<Saved | null>(null);
  useEffect(() => setState(restore()), []);
  useEffect(() => {
    if (state) try { localStorage.setItem(STORAGE, JSON.stringify(state)); } catch {}
  }, [state]);
  return state ? <Workbench state={state} setState={setState} version={version} /> : null;
}

function Workbench({ state, setState, version }: { state: Saved; setState: (s: Saved) => void; version: number }) {
  const { specs, settings, from, to } = state;
  const patch = (key: string, change: Partial<LabSpec>) => setState({ ...state, specs: specs.map(s => (s.key === key ? { ...s, ...change } : s)) });
  const set = (change: Partial<Settings>) => setState({ ...state, settings: { ...settings, ...change } });
  const freeColor = () => COLORS.findIndex((_, i) => !specs.some(s => s.color === i));

  // Solo se vuelve a consultar la API cuando cambia la serie, no la transformación.
  const identity = specs.map(s => `${s.key}|${s.dataset}|${s.measure}|${JSON.stringify(s.chosen)}`).join(';');
  const loaded = useAsync(specs.length ? `lab:${version}:${identity}` : '', signal =>
    Promise.all(specs.map(s => loadRaw(s, signal).catch(e => {
      throw new Error(e instanceof Error ? e.message : `No se pudo cargar ${byId(s.dataset).title}`);
    }))));

  const needsCpi = specs.some(s => s.deflate);
  const cpi = useAsync(needsCpi ? `cpi:${version}:${settings.cpiRegion}` : '', signal => loadCpi(settings.cpiRegion, signal));
  const regions = useAsync(needsCpi ? 'cpi-regions' : '', async signal => {
    const options = await loadOptions(byId('ipc'), signal);
    return Array.from(new Set(options.rows.map(r => String(r.region)))).sort();
  });

  const base = !!loaded.data && (!needsCpi || !!cpi.data);
  // X-13 corre en el servidor: solo se repite si cambia la serie, el deflactor o su configuración.
  const usesX13 = specs.some(s => s.x13);
  const x13Key = base && usesX13
    ? `x13:${version}:${identity}:${specs.map(s => `${!!s.x13}${s.deflate}`)}:${needsCpi ? `${settings.cpiRegion}${settings.base}` : ''}:${JSON.stringify(settings.x13 ?? {})}`
    : '';
  const adjustedData = useAsync(x13Key, signal => Promise.all(loaded.data!.map((l, i) => (specs[i].x13
    ? loadX13({ ...l, spec: specs[i] }, settings, cpi.data, signal).catch(e => ({ error: e instanceof Error ? e.message : 'No se pudo desestacionalizar.' }))
    : undefined))));
  const ready = base && (!usesX13 || !!adjustedData.data);
  const run = (indexFrom?: number) =>
    loaded.data!.map((l: Loaded, i) => ({ ...transform({ ...l, spec: specs[i] }, settings, cpi.data, indexFrom, adjustedData.data?.[i]), color: specs[i].color }));
  // Base automática de los índices: el primer mes en que todas las series indexadas tienen dato.
  const starts = ready
    ? run().filter(r => (settings.rebase || r.loaded.spec.calc === 'index') && r.unit === 'base 100' && r.series.values.size).map(r => S.endMonth(S.sortedKeys(r.series)[0], r.series.freq))
    : [];
  const results = ready ? run(starts.length ? Math.max(...starts) : undefined) : [];

  // Eje temporal común: el último mes de cada período.
  const fromKey = S.parsePeriod(from)?.t;
  const toKey = S.parsePeriod(to)?.t;
  const timeline = new Map<number, Record<string, number>>();
  for (const r of results) {
    for (const [t, v] of r.series.values) {
      const month = S.endMonth(t, r.series.freq);
      if ((fromKey !== undefined && month < fromKey) || (toKey !== undefined && month > toKey)) continue;
      timeline.set(month, { ...timeline.get(month), [r.loaded.spec.key]: v });
    }
  }
  const months = Array.from(timeline.keys()).sort((a, b) => a - b);
  const lowest = results.length ? Math.min(...results.map(r => r.series.freq)) as S.Frequency : 12;
  const sameFrequency = results.every(r => r.series.freq === lowest);
  const label = (month: number) => sameFrequency && lowest !== 12
    ? S.formatPeriod(S.indexOf(Math.floor(month / 12), Math.floor((month % 12) / (12 / lowest)) + 1, lowest), lowest)
    : S.formatPeriod(month, 12);
  const chart = months;

  // Períodos disponibles para elegir base y rango.
  const allMonths = Array.from(new Set((loaded.data ?? []).flatMap(l => S.sortedKeys(l.raw).map(t => S.endMonth(t, l.raw.freq))))).sort((a, b) => a - b);
  const monthOptions = allMonths.map(m => ({ value: `${Math.floor(m / 12)}${String((m % 12) + 1).padStart(2, '0')}`, text: S.formatPeriod(m, 12) }));

  const chartSeries = results.map((r, i) => ({
    key: r.loaded.spec.key,
    name: `${i + 1}. ${r.loaded.name}`,
    color: COLORS[r.color],
    axis: r.loaded.spec.axis,
    unit: r.unit,
    values: months.map(m => timeline.get(m)![r.loaded.spec.key] ?? null)
  }));
  const styles = Object.fromEntries(specs.map(s => [s.key, s.style ?? { type: 'line' as const, label: false }]));
  const mixed = (['left', 'right'] as const).filter(a => new Set(results.filter(r => r.loaded.spec.axis === a).map(r => r.unit)).size > 1);

  const columns = results.map((r, i) => `${i + 1}. ${r.loaded.name} (${r.label})`);
  const exportRows: Row[] = months.map(m => Object.fromEntries([['periodo', label(m)], ...results.map((r, i) => [columns[i], timeline.get(m)![r.loaded.spec.key] ?? null])]));
  const metadata: Row[] = results.map((r, i) => ({ serie: columns[i], filtros: r.loaded.detail, unidad: r.unit, fuente: `INDEC, API-INDEC, ${r.loaded.ds.endpoint}` }));

  return (
    <div className="lab">
      <div className="presets">
        <span>Análisis armados:</span>
        {PRESETS.map(p => <button key={p.name} className="tab active" onClick={() => setState({ ...state, specs: p.build() })}>{p.name}</button>)}
        {!!specs.length && <button className="clear-filters" onClick={() => setState({ specs: [], settings: DEFAULT_SETTINGS, from: '', to: '' })}>Vaciar</button>}
      </div>

      <div className="lab-block">
        <h3>1. Elegí las series (hasta {MAX})</h3>
        <SeriesPicker disabled={specs.length >= MAX} onAdd={(dataset, chosen, measure) =>
          setState({ ...state, specs: [...specs, make(freeColor(), dataset, { chosen, measure })] })} />
      </div>

      {!specs.length ? <div className="chart-empty">Agregá una serie o usá uno de los análisis armados.</div> : (
        <>
          <div className="lab-block">
            <h3>2. Transformaciones</h3>
            <div className="table-wrap">
              <table className="lab-table">
                <thead><tr><th>Serie</th><th>Deflactar por IPC</th><th>Desestacionalizar (X-13)</th><th>Promedio móvil</th><th>Cálculo</th><th>Eje</th><th /></tr></thead>
                <tbody>
                  {specs.map((spec, i) => {
                    const ds = byId(spec.dataset);
                    const info = loaded.data?.[i];
                    const rate = !!info?.rate;
                    const freq = info?.raw.freq ?? 12;
                    const calcs: Calc[] = rate ? ['level', 'mom', 'yoy'] : ['level', 'mom', 'yoy', 'ytd', 'cumulative', 'index'];
                    return (
                      <tr key={spec.key}>
                        <td><i className="swatch" style={{ background: COLORS[spec.color] }} /><b>{ds.title}</b><small>{info?.detail}</small></td>
                        <td><input type="checkbox" aria-label="Deflactar" disabled={!canDeflate(ds) || rate}
                          title={!canDeflate(ds) || rate ? 'Solo para series en pesos o índices de precios. No para dólares, tasas ni cantidades.' : ''}
                          checked={spec.deflate && canDeflate(ds) && !rate} onChange={e => patch(spec.key, { deflate: e.target.checked })} /></td>
                        <td><select aria-label="Desestacionalizar" value={spec.x13 ?? ''} disabled={freq !== 12 && freq !== 4}
                          title={freq !== 12 && freq !== 4 ? 'X-13 solo admite series mensuales o trimestrales.' : ''}
                          onChange={e => patch(spec.key, { x13: (e.target.value || undefined) as Spec['x13'] })}>
                          <option value="">No</option><option value="sa">Serie desestacionalizada</option><option value="tc">Tendencia-ciclo</option>
                        </select></td>
                        <td><select aria-label="Promedio móvil" value={spec.average} onChange={e => patch(spec.key, { average: Number(e.target.value) })}>
                          {[0, 2, 3, 4, 6, 12, 24].map(n => <option key={n} value={n}>{n ? `${n} períodos` : 'No'}</option>)}
                        </select></td>
                        <td><select aria-label="Cálculo" value={calcs.includes(spec.calc) ? spec.calc : 'level'} onChange={e => patch(spec.key, { calc: e.target.value as Calc })}>
                          {calcs.map(c => <option key={c} value={c}>{calcLabel(c, freq, rate)}</option>)}
                        </select></td>
                        <td><select aria-label="Eje" value={spec.axis} onChange={e => patch(spec.key, { axis: e.target.value as Spec['axis'] })}>
                          <option value="left">Izquierdo</option><option value="right">Derecho</option>
                        </select></td>
                        <td><button className="icon-button" aria-label={`Quitar ${ds.title}`} onClick={() => setState({ ...state, specs: specs.filter(s => s.key !== spec.key) })}><Trash2 size={13} /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="filters">
              <label className="dim">Fecha base (base 100 y precios constantes)
                <input type="month" className="date-input" value={settings.base ? `${settings.base.slice(0, 4)}-${settings.base.slice(4)}` : ''}
                  min={monthOptions[0] && `${monthOptions[0].value.slice(0, 4)}-${monthOptions[0].value.slice(4)}`}
                  max={monthOptions.at(-1) && `${monthOptions.at(-1)!.value.slice(0, 4)}-${monthOptions.at(-1)!.value.slice(4)}`}
                  onChange={e => set({ base: e.target.value.replace('-', '') })} />
              </label>
              <label className="check"><input type="checkbox" checked={!!settings.rebase} onChange={e => set({ rebase: e.target.checked })} /> Todas las series en base 100</label>
              <label className="dim">Frecuencia
                <select value={settings.frequency} onChange={e => set({ frequency: Number(e.target.value) as Settings['frequency'] })}>
                  <option value={0}>Original</option><option value={4}>Trimestral</option><option value={1}>Anual</option>
                </select>
              </label>
              {needsCpi && (
                <label className="dim">Región del IPC
                  <select value={settings.cpiRegion} onChange={e => set({ cpiRegion: e.target.value })}>{(regions.data ?? [settings.cpiRegion]).map(r => <option key={r}>{r}</option>)}</select>
                </label>
              )}
              <label className="dim">Desde
                <select value={from} onChange={e => setState({ ...state, from: e.target.value })}>
                  <option value="">Inicio</option>{monthOptions.map(o => <option key={o.value} value={o.value}>{o.text}</option>)}
                </select>
              </label>
              <label className="dim">Hasta
                <select value={to} onChange={e => setState({ ...state, to: e.target.value })}>
                  <option value="">Último dato</option>{monthOptions.map(o => <option key={o.value} value={o.value}>{o.text}</option>)}
                </select>
              </label>
            </div>
            {usesX13 && <X13Settings config={settings.x13} onChange={x13 => set({ x13 })} />}
          </div>

          <div className="lab-block">
            <h3>3. Gráfico</h3>
            {(loaded.error || cpi.error) && <div className="notice error">{loaded.error || cpi.error}</div>}
            {mixed.map(a => <div className="notice" key={a}>El eje {a === 'left' ? 'izquierdo' : 'derecho'} mezcla unidades. Pasá una serie al otro eje o usá “Base 100”.</div>)}
            {results.filter(r => r.warning).map(r => <div className="notice" key={r.loaded.spec.key}>{r.loaded.name}: {r.warning}</div>)}
            {!chart.length ? <div className="chart-empty">{ready ? 'No hay datos para esta combinación.' : loaded.error || cpi.error ? '' : base && usesX13 ? 'Desestacionalizando con X-13…' : 'Consultando series…'}</div> : (
              <Chart name="econsur-laboratorio" height={440} series={chartSeries} labels={months.map(label)} connect={!sameFrequency}
                styles={styles} onStyle={(key, style) => patch(key, { style })} />
            )}
            <ul className="series-notes">{results.map((r, i) => <li key={r.loaded.spec.key}><b>{i + 1}.</b> {r.loaded.detail || r.loaded.name} — {r.label}</li>)}</ul>
          </div>

          <div className="lab-block">
            <div className="table-head">
              <strong>4. Resultados procesados</strong>
              <span>{months.length} períodos</span>
              <div className="export-actions">
                <button className="download" disabled={!months.length} onClick={() => downloadCsv('series-ar-laboratorio', ['periodo', ...columns], exportRows)}><Download size={14} /> CSV</button>
                <button className="download" disabled={!months.length} onClick={() => downloadExcel('series-ar-laboratorio', ['periodo', ...columns], exportRows)}><FileSpreadsheet size={14} /> Excel</button>
                <button className="download" disabled={!results.length} onClick={() => downloadCsv('series-ar-laboratorio-fuentes', ['serie', 'filtros', 'unidad', 'fuente'], metadata)}><Download size={14} /> Fuentes</button>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Período</th>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{[...months].reverse().slice(0, 120).map(m => (
                  <tr key={m}><td>{label(m)}</td>{results.map(r => <td key={r.loaded.spec.key}>{fmt(timeline.get(m)![r.loaded.spec.key])}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
            {months.length > 120 && <p className="updated">Se muestran los últimos 120 períodos; las descargas incluyen todos.</p>}
          </div>
        </>
      )}
      <FullDownload />
    </div>
  );
}

function FullDownload() {
  const [id, setId] = useState('ipc');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setStatus('Consultando…');
    try {
      const n = await downloadFullDataset(byId(id), rows => setStatus(`${fmt(rows)} filas descargadas…`));
      setStatus(`Listo: ${fmt(n)} filas.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'No se pudo descargar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lab-block">
      <h3><Database size={14} /> Base completa (sin filtros)</h3>
      <div className="filters">
        <label className="dim">Conjunto
          <select value={id} disabled={busy} onChange={e => { setId(e.target.value); setStatus(''); }}>{datasets.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select>
        </label>
        <button className="primary" disabled={busy} onClick={run}><Download size={14} /> Descargar CSV completo</button>
        <span className="updated" role="status">{status}</span>
      </div>
      <p className="updated">Las bases grandes pueden tardar varios minutos. No cierres la pestaña.</p>
    </div>
  );
}
