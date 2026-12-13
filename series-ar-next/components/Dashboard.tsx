'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, LineChart, Line, Legend } from 'recharts';
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, Database, Download, ExternalLink, Search, SlidersHorizontal, RefreshCw, Table2, GitCompareArrows, Info, ChevronLeft, ChevronRight, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { categories, datasets, featuredIds, conventionalSigns, type Dataset } from '@/lib/catalog';

type RowData = Record<string, any>;
type ApiResult = { rows: RowData[]; total: number | null };
const fmt = (n: any) => Number.isFinite(Number(n)) ? new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(Number(n)) : '—';
const periodLabel = (p: any) => { const s = String(p ?? ''); return /^\d{6}$/.test(s) ? `${s.slice(4, 6)}/${s.slice(0, 4)}` : s; };
const cleanNumber = (v: any) => { if (typeof v === 'number') return v; if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v); return null; };
const sortByPeriod = (rows: RowData[], field: string) => [...rows].sort((a, b) => String(a[field] ?? '').localeCompare(String(b[field] ?? '')));
const stableOrder = (ds: Dataset, field: string, direction: 'asc' | 'desc' = 'asc') => [field + (direction === 'desc' ? '.desc' : ''), ...ds.primaryKey.filter(k => k !== field)].join(',');

async function requestDataset(id: string, query: URLSearchParams): Promise<ApiResult> {
  const response = await fetch(`/api/indec/${id}?${query.toString()}`, { cache: 'no-store' });
  const contentRange = response.headers.get('content-range');
  const totalText = contentRange?.split('/')[1];
  const total = totalText && totalText !== '*' ? Number(totalText) : null;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Error HTTP ${response.status}`);
  return { rows: Array.isArray(payload) ? payload : [], total: Number.isFinite(total) ? total : null };
}

function useDataset(id: string, query: string) {
  const [result, setResult] = useState<ApiResult>({ rows: [], total: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    let alive = true;
    setLoading(true); setError('');
    requestDataset(id, new URLSearchParams(query)).then(r => { if (alive) setResult(r); })
      .catch(e => { if (alive) { setError(e instanceof Error ? e.message : 'No se pudo consultar la API.'); setResult({ rows: [], total: null }); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id, query]);
  useEffect(() => refresh(), [refresh]);
  return { ...result, loading, error };
}

function MiniCard({ ds, accent }: { ds: Dataset; accent: string }) {
  const query = useMemo(() => {
    const p = new URLSearchParams({ limit: '18', offset: '0', order: stableOrder(ds, ds.dateField, 'desc') });
    return p.toString();
  }, [ds]);
  const { rows, loading, error } = useDataset(ds.id, query);
  const row = rows[0];
  const value = row?.[ds.valueField];
  const date = row?.[ds.dateField];
  const detail = row?.descripcion || row?.indicador || row?.rubro_cod || row?.uso_economico_cod || '';
  const points = sortByPeriod(rows, ds.dateField).map(r => ({ p: periodLabel(r[ds.dateField]), v: cleanNumber(r[ds.valueField]) })).filter(x => x.v !== null);
  return <article className="metric-card">
    <div className="metric-top"><span>{ds.title}</span><span className="metric-icon"><Activity size={17} /></span></div>
    <div className="metric-value">{loading ? '…' : fmt(value)}</div>
    <div className="metric-bottom"><span>{error ? 'API no configurada' : date ? `Último dato · ${periodLabel(date)}${detail ? ` · ${String(detail).slice(0, 26)}` : ''}` : 'Sin datos disponibles'}</span>
      <div className="spark"><ResponsiveContainer width="100%" height="42"><AreaChart data={points}><defs><linearGradient id={`g-${ds.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={accent} stopOpacity={.24} /><stop offset="100%" stopColor={accent} stopOpacity={0} /></linearGradient></defs><Area type="monotone" dataKey="v" stroke={accent} strokeWidth={2} fill={`url(#g-${ds.id})`} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div>
    </div>
  </article>;
}

function conventionalNote(value: any) {
  if (typeof value !== 'string') return '';
  const sign = Object.keys(conventionalSigns).sort((a, b) => b.length - a.length).find(k => value === k || value.endsWith(k));
  return sign ? conventionalSigns[sign] : '';
}

export default function Dashboard() {
  const [active, setActive] = useState('Todas');
  const [selected, setSelected] = useState('ipc');
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState('');
  const [indicator, setIndicator] = useState('');
  const [region, setRegion] = useState('');
  const [series, setSeries] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(100);
  const [sort, setSort] = useState('');
  const [view, setView] = useState<'series' | 'compare' | 'dictionary'>('series');
  const [compareIds, setCompareIds] = useState<string[]>(['ipc', 'sipm']);
  const [compareRows, setCompareRows] = useState<{ period: string; [key: string]: any }[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const ds = datasets.find(d => d.id === selected) || datasets[0];
  const searchOptions = ds.fields.filter(f => !['valor', 'observaciones'].includes(f));
  const defaultSearchField = searchOptions.includes('descripcion') ? 'descripcion' : searchOptions.includes('indicador') ? 'indicador' : searchOptions[0];
  const effectiveSearchField = searchOptions.includes(searchField) ? searchField : defaultSearchField;
  const filterQuery = useMemo(() => {
    const p = new URLSearchParams();
    p.set('limit', String(limit)); p.set('offset', String(page * limit)); p.set('order', sort ? stableOrder(ds, sort.replace(/\.desc$/, ''), sort.endsWith('.desc') ? 'desc' : 'asc') : ds.order);
    if (search.trim()) p.set(effectiveSearchField, `ilike.*${search.trim().replace(/[,*]/g, ' ')}*`);
    if (indicator && ds.fields.includes('tipo_de_indicador')) p.set('tipo_de_indicador', `ilike.*${indicator}*`);
    if (region && ds.fields.includes('region')) p.set('region', `ilike.*${region}*`);
    if (series && ds.fields.includes('serie')) p.set('serie', `eq.${series}`);
    if (yearFrom && ds.fields.includes('anio')) p.set('anio', `gte.${yearFrom}`);
    if (yearTo && ds.fields.includes('anio')) p.set('anio', `lte.${yearTo}`);
    return p.toString();
  }, [ds, limit, page, sort, search, effectiveSearchField, indicator, region, series, yearFrom, yearTo, refreshKey]);
  const { rows, total, loading, error } = useDataset(selected, filterQuery);

  const graphQuery = useMemo(() => {
    const p = new URLSearchParams(filterQuery);
    p.set('limit', '1000'); p.set('offset', '0');
    if (ds.dateField) p.set('order', `${ds.dateField},${ds.order.split(',').filter(x => x !== ds.dateField).join(',')}`);
    return p.toString();
  }, [filterQuery, ds]);
  const graph = useDataset(selected, graphQuery);
  const chartRows = useMemo(() => sortByPeriod(graph.rows.filter(r => r[ds.dateField] && cleanNumber(r[ds.valueField]) !== null), ds.dateField)
    .map(r => ({ period: periodLabel(r[ds.dateField]), value: cleanNumber(r[ds.valueField]) as number })), [graph.rows, ds]);

  useEffect(() => {
    if (view !== 'compare') return;
    let alive = true;
    const valid = compareIds.map(id => datasets.find(d => d.id === id)).filter((d): d is Dataset => !!d && !!d.dateField && !!d.valueField);
    if (!valid.length) { setCompareRows([]); return; }
    setCompareLoading(true); setCompareError('');
    Promise.all(valid.map(async d => {
      const p = new URLSearchParams({ limit: '1000', offset: '0', order: `${d.dateField},${d.order.split(',').filter(k => k !== d.dateField).join(',')}` });
      const result = await requestDataset(d.id, p);
      const numeric = sortByPeriod(result.rows.filter(r => cleanNumber(r[d.valueField]) !== null && r[d.dateField]), d.dateField);
      const first = numeric.length ? cleanNumber(numeric[0][d.valueField]) : null;
      const map = new Map<string, number>();
      numeric.forEach(r => { const v = cleanNumber(r[d.valueField]); const period = periodLabel(r[d.dateField]); if (v !== null && first !== null && first !== 0 && !map.has(period)) map.set(period, v / first * 100); });
      return { id: d.id, title: d.title, map };
    })).then(seriesData => {
      if (!alive) return;
      const periods = Array.from(new Set(seriesData.flatMap(s => Array.from(s.map.keys())))).sort((a, b) => a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join('')));
      setCompareRows(periods.map(period => { const row: any = { period }; seriesData.forEach(s => { row[s.id] = s.map.get(period) ?? null; }); return row; }));
    }).catch(e => { if (alive) setCompareError(e instanceof Error ? e.message : 'No se pudo construir la comparación.'); })
      .finally(() => { if (alive) setCompareLoading(false); });
    return () => { alive = false; };
  }, [view, compareIds]);

  const visibleDatasets = active === 'Todas' ? datasets : datasets.filter(d => d.category === active);
  const latestValue = chartRows.length ? chartRows[chartRows.length - 1].value : null;
  const previousValue = chartRows.length > 1 ? chartRows[chartRows.length - 2].value : null;
  const change = latestValue !== null && previousValue !== null && previousValue !== 0 ? (latestValue / previousValue - 1) * 100 : null;
  const columns = ds.fields.slice(0, 12);

  const downloadCsv = () => {
    const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [ds.fields.map(escape).join(';'), ...rows.map(r => ds.fields.map(c => escape(r[c])).join(';'))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })); a.download = `series-ar-${ds.id}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const downloadExcel = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map(r => Object.fromEntries(ds.fields.map(f => [f, r[f] ?? null]))));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, ds.id.slice(0, 31)); XLSX.writeFile(book, `series-ar-${ds.id}.xlsx`);
  };
  const toggleCompare = (id: string) => setCompareIds(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  const resetFilters = () => { setSearch(''); setIndicator(''); setRegion(''); setSeries(''); setYearFrom(''); setYearTo(''); setPage(0); setSort(''); };

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">S<span>AR</span></div><div><strong>Series AR</strong><small>Observatorio económico</small></div></div>
      <div className="side-label">PLATAFORMA</div>
      <button className="nav-item active" onClick={() => setView('series')}><BarChart3 size={17} /> Panel de indicadores</button>
      <button className="nav-item" onClick={() => setView('dictionary')}><Database size={17} /> Catálogo estadístico</button>
      <button className="nav-item" onClick={() => setView('compare')}><GitCompareArrows size={17} /> Comparador</button>
      <div className="side-foot"><span className="live-dot" /> Conexión a fuente oficial <small>INDEC · API REST</small></div>
    </aside>

    <section className="main">
      <header className="topbar"><div><div className="eyebrow">ARGENTINA · DATOS ABIERTOS</div><h1>Observatorio económico</h1><p>Indicadores oficiales para analizar la evolución de la economía argentina.</p></div><a className="source-link" href="https://api.indec.gob.ar/" target="_blank" rel="noreferrer">Catálogo API-INDEC <ExternalLink size={14} /></a></header>

      <div className="section-head"><div><h2>Últimos datos publicados</h2><p>Indicadores destacados · cada tarjeta consulta el último período disponible.</p></div><button className="refresh" onClick={() => setRefreshKey(x => x + 1)}><RefreshCw size={14} /> Actualizar</button></div>
      <div className="metrics-grid">{featuredIds.map((id, i) => { const d = datasets.find(x => x.id === id)!; return <MiniCard key={`${d.id}-${refreshKey}`} ds={d} accent={['#3478c8', '#159b80', '#8b6bd6', '#d18a3b'][i]} />; })}</div>

      <section className="explorer">
        <div className="section-head explorer-heading"><div><h2>{view === 'dictionary' ? 'Catálogo de indicadores' : view === 'compare' ? 'Comparador de series' : 'Explorador de datos'}</h2><p>{view === 'dictionary' ? 'Conjuntos, campos, unidades y cobertura disponible en esta integración.' : view === 'compare' ? 'Comparación temporal con base 100 para facilitar la lectura de trayectorias.' : 'Filtrá, analizá, compará y descargá observaciones originales del INDEC.'}</p></div><span className="count-pill">{datasets.length} conjuntos documentados</span></div>

        {view === 'dictionary' ? <div className="dictionary-grid">{categories.filter(c => c !== 'Todas').map(category => <section className="dictionary-category" key={category}><h3>{category}</h3>{datasets.filter(d => d.category === category).map(d => <button className="dictionary-item" key={d.id} onClick={() => { setSelected(d.id); setActive(category); setView('series'); resetFilters(); }}><strong>{d.title}</strong><span>{d.endpoint}</span><small>{d.fields.length} campos · clave primaria de {d.primaryKey.length} columnas</small></button>)}</section>)}</div> : null}

        {view === 'compare' ? <div className="compare-view">
          <div className="compare-instructions"><Info size={16} /><span>Elegí dos o más conjuntos. Cada serie se reescala a 100 en su primera observación disponible. En recursos con desagregaciones múltiples, la comparación toma la primera observación ordenada por período; es exploratoria y no sustituye la selección de una categoría homogénea. No compara niveles ni unidades equivalentes.</span></div>
          <div className="compare-picker">{datasets.filter(d => d.dateField && d.valueField).map(d => <label key={d.id} className="compare-option"><input type="checkbox" checked={compareIds.includes(d.id)} onChange={() => toggleCompare(d.id)} /><span>{d.title}</span><small>{d.category}</small></label>)}</div>
          {compareLoading ? <div className="chart-empty">Consultando series seleccionadas…</div> : compareError ? <div className="notice error">{compareError}</div> : compareRows.length ? <div className="chart-card"><div className="chart-head"><div><strong>Índice comparado (primera observación = 100)</strong><small>Se utilizan hasta 1.000 registros por conjunto.</small></div></div><ResponsiveContainer width="100%" height={340}><LineChart data={compareRows}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f4" /><XAxis dataKey="period" tick={{ fontSize: 10, fill: '#7c8797' }} minTickGap={24} /><YAxis tick={{ fontSize: 10, fill: '#7c8797' }} /><Tooltip formatter={(v: any) => fmt(v)} /><Legend />{compareIds.map((id, i) => <Line key={id} type="monotone" dataKey={id} name={datasets.find(d => d.id === id)?.title || id} stroke={['#2676d2','#16a085','#8b6bd6','#d18a3b','#d15d69','#648b45'][i % 6]} strokeWidth={2} dot={false} connectNulls />)}</LineChart></ResponsiveContainer></div> : <div className="chart-empty">Seleccioná al menos dos conjuntos para comparar.</div>}
        </div> : null}

        {view === 'series' ? <>
          <div className="tabs">{categories.map(c => <button key={c} onClick={() => { setActive(c); const first = c === 'Todas' ? datasets[0] : datasets.find(d => d.category === c); if (first) setSelected(first.id); setPage(0); }} className={active === c ? 'tab active' : 'tab'}>{c}</button>)}</div>
          <div className="workspace">
            <div className="dataset-list"><div className="list-title">CONJUNTOS DE DATOS</div>{visibleDatasets.map(d => <button key={d.id} className={selected === d.id ? 'dataset-item selected' : 'dataset-item'} onClick={() => { setSelected(d.id); setPage(0); resetFilters(); }}><span className="dataset-name">{d.title}</span><span className="dataset-cat">{d.category}</span></button>)}</div>
            <div className="data-panel">
              <div className="data-title"><div><div className="eyebrow">{ds.category.toUpperCase()}</div><h3>{ds.title}</h3><p>{ds.description}</p>{ds.notes ? <p className="catalog-note"><Info size={12} /> {ds.notes}</p> : null}</div><div className="export-actions"><button className="download" onClick={downloadCsv} disabled={!rows.length}><Download size={14} /> CSV</button><button className="download" onClick={downloadExcel} disabled={!rows.length}><FileSpreadsheet size={14} /> Excel</button></div></div>

              <div className="filters">
                <label className="searchbox"><Search size={15} /><input value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="Buscar texto en una columna…" /></label>
                <select aria-label="Campo de búsqueda" value={effectiveSearchField} onChange={e => setSearchField(e.target.value)}>{searchOptions.map(f => <option key={f} value={f}>{f.replaceAll('_', ' ')}</option>)}</select>
                {ds.fields.includes('tipo_de_indicador') && <label className="filterbox"><SlidersHorizontal size={14} /><input value={indicator} onChange={e => { setIndicator(e.target.value); setPage(0); }} placeholder="Tipo de indicador" /></label>}
                {ds.fields.includes('region') && <label className="filterbox"><input value={region} onChange={e => { setRegion(e.target.value); setPage(0); }} placeholder="Región" /></label>}
                {ds.fields.includes('serie') && <select value={series} onChange={e => { setSeries(e.target.value); setPage(0); }}><option value="">Todas las series</option><option value="original">Original</option><option value="desestacionalizada">Desestacionalizada</option><option value="tendencia-ciclo">Tendencia-ciclo</option></select>}
                {ds.fields.includes('anio') && <><input className="year-input" aria-label="Año desde" value={yearFrom} onChange={e => { setYearFrom(e.target.value.replace(/\D/g, '').slice(0, 4)); setPage(0); }} placeholder="Año desde" /><input className="year-input" aria-label="Año hasta" value={yearTo} onChange={e => { setYearTo(e.target.value.replace(/\D/g, '').slice(0, 4)); setPage(0); }} placeholder="Año hasta" /></>}
                <button className="clear-filters" onClick={resetFilters}>Limpiar</button>
              </div>

              {ds.dateField ? <div className="chart-card"><div className="chart-head"><div><strong>Evolución temporal</strong><small>{graph.loading ? 'Consultando histórico…' : `${chartRows.length} observaciones disponibles para el gráfico`}</small></div><span className="chart-unit">{ds.unit || 'Unidad publicada por INDEC'}</span></div>
                {graph.loading ? <div className="chart-empty">Cargando serie histórica…</div> : chartRows.length ? <><ResponsiveContainer width="100%" height={250}><LineChart data={chartRows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f4" /><XAxis dataKey="period" tick={{ fontSize: 10, fill: '#7c8797' }} minTickGap={25} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 10, fill: '#7c8797' }} axisLine={false} tickLine={false} width={62} /><Tooltip formatter={(v: any) => fmt(v)} contentStyle={{ border: '1px solid #e8edf3', borderRadius: 10, fontSize: 11 }} /><Line type="monotone" dataKey="value" name={ds.valueField} stroke="#2676d2" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} /></LineChart></ResponsiveContainer>
                  <div className="analysis-strip"><div><small>Último valor observado</small><strong>{fmt(latestValue)}</strong></div><div><small>Variación vs. período anterior</small><strong className={change === null ? '' : change >= 0 ? 'positive' : 'negative'}>{change === null ? '—' : `${change >= 0 ? '+' : ''}${fmt(change)}%`}</strong></div><div><small>Período más reciente</small><strong>{chartRows[chartRows.length - 1]?.period || '—'}</strong></div></div>
                </> : <div className="chart-empty">No hay observaciones numéricas para graficar con los filtros actuales.</div>}</div> : <div className="notice">Este conjunto es un diccionario de nomenclaturas y no contiene una serie temporal de valores.</div>}

              {error && <div className="notice error"><strong>No se pudo consultar la API.</strong><span>{error}</span><small>Verificá la URL base, el token, el endpoint y los permisos de tu cuenta INDEC.</small></div>}
              <div className="table-head"><strong><Table2 size={14} /> Observaciones</strong><span>{rows.length} filas en esta página{total !== null ? ` · ${fmt(total)} registros totales` : ''}</span><label>Ordenar por <select value={sort} onChange={e => { setSort(e.target.value); setPage(0); }}><option value="">Clave primaria (predeterminado)</option>{ds.fields.filter(f => f !== 'observaciones').map(f => <option key={f} value={`${f}.desc`}>{f} ↓</option>)}</select></label></div>
              <div className="table-wrap"><table><thead><tr>{columns.map(c => <th key={c}>{c.replaceAll('_', ' ')}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{columns.map(c => { const note = conventionalNote(r[c]); return <td key={c} title={note || undefined}>{c === ds.dateField ? periodLabel(r[c]) : typeof r[c] === 'number' ? fmt(r[c]) : String(r[c] ?? '—')}{note ? <span className="sign-note">ⓘ</span> : null}</td>; })}</tr>)}</tbody></table>{!loading && !rows.length && !error && <div className="chart-empty">No se encontraron registros con estos filtros.</div>}</div>
              <div className="pagination"><span>Mostrando {rows.length ? page * limit + 1 : 0}–{page * limit + rows.length}{total !== null ? ` de ${fmt(total)}` : ''}</span><div><select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(0); }}><option value={50}>50 por página</option><option value={100}>100 por página</option><option value={250}>250 por página</option><option value={1000}>1000 por página</option></select><button disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)}><ChevronLeft size={14} /> Anterior</button><button disabled={loading || rows.length < limit || (total !== null && (page + 1) * limit >= total)} onClick={() => setPage(p => p + 1)}>Siguiente <ChevronRight size={14} /></button></div></div>
            </div>
          </div>
        </> : null}
      </section>
      <section className="methodology"><h3><Info size={15} /> Criterios de lectura</h3><p>Los valores se presentan en la unidad publicada por el INDEC. No se mezclan índices, tasas de variación ni valores monetarios. Las variaciones calculadas por el tablero son operaciones propias sobre las observaciones seleccionadas y pueden diferir de los informes técnicos por redondeos o metodología.</p><div className="sign-grid">{Object.entries(conventionalSigns).map(([sign, description]) => <span key={sign}><b>{sign}</b> {description}</span>)}</div></section>
      <footer>Fuente: elaboración propia con base en datos del <a href="https://api.indec.gob.ar/" target="_blank" rel="noreferrer">Catálogo API-INDEC</a>. Licencia indicada por INDEC: Creative Commons CC BY-SA 4.0. <span>Series AR · Versión 2.0</span></footer>
    </section>
  </main>;
}
