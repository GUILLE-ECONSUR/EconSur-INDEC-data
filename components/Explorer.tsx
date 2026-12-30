'use client';
import { useUrlState } from '@/lib/url-state';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Info, Search, Table2 } from 'lucide-react';
import { conventionalSigns, type Dataset } from '@/lib/catalog';
import * as S from '@/lib/stats';
import { loadCpi } from '@/lib/analysis';
import { fromInput, toInput } from '@/lib/prices';
import Chart from './Chart';
import EmaeSectors from './EmaeSectors';
import EmaeSeries from './EmaeSeries';
import IpiComponents from './IpiComponents';
import SurveyBars from './SurveyBars';
import SurveyPie from './SurveyPie';
import { CHARTS } from '@/lib/surveys';
import { useAsync, useDebounced } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { fetchAll, fmt, isRate, loadOptions, loadSeries, optionLabel, periodLabel, query, resolveSelection, selectionParams, type Selection } from '@/lib/series';

const MAX_EXPORT_PAGES = 50;
const label = (s: string) => s.replace(/_(nom|cod)$/, '').replace(/_/g, ' ');

export default function Explorer({ ds, version }: { ds: Dataset; version: number }) {
  const [chosen, setChosen] = useUrlState<Selection>('ex.chosen', {});
  const [base, setBase] = useUrlState('ex.base', '');
  const [measureField, setMeasureField] = useUrlState('ex.measureField', ds.measures[0]?.field ?? '');
  const [onlySeries, setOnlySeries] = useUrlState('ex.onlySeries', ds.dims.length > 0);
  const [search, setSearch] = useUrlState('ex.search', '');
  const [searchField, setSearchField] = useUrlState('ex.searchField', '');
  const [yearFrom, setYearFrom] = useUrlState('ex.yearFrom', '');
  const [yearTo, setYearTo] = useUrlState('ex.yearTo', '');
  const [page, setPage] = useUrlState('ex.page', 0);
  const [limit, setLimit] = useUrlState('ex.limit', 100);
  const [sort, setSort] = useUrlState('ex.sort', '');
  const [exporting, setExporting] = useState('');
  const [exportMessage, setExportMessage] = useState('');
  const [dateFrom, setDateFrom] = useUrlState('ex.dateFrom', '');
  const [dateTo, setDateTo] = useUrlState('ex.dateTo', '');
  const [adjust, setAdjust] = useUrlState('ex.adjust', false);
  const [constant, setConstant] = useUrlState('ex.constant', '');
  // Para series discontinuadas: listar las publicadas en un mes anterior.
  const [at, setAt] = useUrlState('ex.at', '');

  const measure = ds.measures.find(m => m.field === measureField) ?? ds.measures[0];
  const options = useAsync(`options:${ds.id}:${version}:${at}`, signal => loadOptions(ds, signal, at.replace('-', '')));
  const resolved = options.data ? resolveSelection(ds, options.data, chosen) : undefined;
  const selectionKey = resolved ? JSON.stringify(resolved.selection) : '';
  // Las tablas sin dimensiones o los totales de comercio no dependen del listado de opciones.
  const seriesReady = !!measure && (!!resolved || ds.aggregate);
  const series = useAsync(seriesReady ? `series:${ds.id}:${version}:${measureField}:${selectionKey}:${at}` : '', signal =>
    loadSeries(ds, resolved?.selection ?? {}, measure, signal));

  // Filtros de la tabla de observaciones.
  const textFields = ds.fields.filter(f => !ds.numeric.includes(f) && f !== 'observaciones');
  const effectiveSearchField = textFields.includes(searchField) ? searchField : textFields.includes('descripcion') ? 'descripcion' : textFields[0];
  const debouncedSearch = useDebounced(search.trim());
  const yearColumn = ds.fields.includes('anio') ? 'anio' : ds.fields.includes('Anio') ? 'Anio' : '';
  const from = useDebounced(yearFrom);
  const to = useDebounced(yearTo);

  const tableParams = () => {
    const p = onlySeries && resolved ? selectionParams(ds, resolved.selection) : new URLSearchParams();
    if (debouncedSearch) p.append(effectiveSearchField, `ilike.*${debouncedSearch.replace(/\*/g, ' ')}*`);
    if (yearColumn && from.length === 4) p.append(yearColumn, `gte.${from}`);
    if (yearColumn && to.length === 4) p.append(yearColumn, `lte.${to}`);
    // La clave primaria completa garantiza una paginación estable.
    const first = sort || (ds.dateField ? `${ds.dateField}.desc` : '');
    const column = first.split('.')[0];
    p.set('order', [first, ...ds.primaryKey.filter(k => k !== column)].filter(Boolean).join(','));
    return p;
  };
  const tableReady = !onlySeries || !!resolved;
  const pageParams = tableReady ? (() => { const p = tableParams(); p.set('limit', String(limit)); p.set('offset', String(page * limit)); p.set('count', '1'); return p.toString(); })() : '';
  const table = useAsync(pageParams ? `table:${ds.id}:${version}:${pageParams}` : '', signal => query(ds.id, new URLSearchParams(pageParams), signal));
  const rows = table.data?.rows ?? [];
  const total = table.data?.total ?? null;

  const exportAll = async (kind: 'csv' | 'xlsx') => {
    setExporting(kind);
    setExportMessage('');
    try {
      const all = await fetchAll(ds.id, tableParams(), MAX_EXPORT_PAGES);
      const name = `series-ar-${ds.id}`;
      if (kind === 'csv') downloadCsv(name, ds.fields, all.rows);
      else await downloadExcel(name, ds.fields, all.rows);
      setExportMessage(all.truncated ? `Se descargaron las primeras ${fmt(all.rows.length)} filas. Acotá los filtros para obtener el resto.` : `Se descargaron ${fmt(all.rows.length)} filas.`);
    } catch (e) {
      setExportMessage(e instanceof Error ? e.message : 'No se pudo generar la descarga.');
    } finally {
      setExporting('');
    }
  };

  // Precios: rango de fechas y, salvo en el propio IPC, ajuste a precios constantes.
  const ipi = ds.id === 'ipi-manufacturero' || ds.id === 'ipi-minero';
  const prices = ds.category === 'Precios' || ds.id === 'icc' || ipi;
  const survey = ds.category === 'Comercio y servicios';
  const selectionText = Object.values(resolved?.selection ?? {}).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // La unidad sale de la fila elegida: si hay una sola, no figura entre los filtros.
  const chosenRow = resolved && options.data?.rows.find(r => Object.entries(resolved.selection).every(([d, v]) => String(r[d]) === v));
  const published = typeof chosenRow?.unidad_de_medida === 'string' ? chosenRow.unidad_de_medida : resolved?.selection.unidad_de_medida;
  // En las encuestas solo se deflactan los montos a precios corrientes, nunca índices ni cantidades.
  const nominalSales = survey && /corriente/i.test(String(chosenRow?.tipo_de_precios ?? '')) && !/indice|cantidad|unidades/i.test(`${selectionText} ${published ?? ''} ${chosenRow?.tipo_de_indicador ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const adjustable = (((ds.category === 'Precios' || ds.id === 'icc') && ds.id !== 'ipc' && !/\bice\b|inversa|coeficiente/i.test(selectionText)) || nominalSales)
    && !!measure && !isRate(resolved?.selection ?? {}, measure);
  const adjusting = adjust && adjustable;
  const cpi = useAsync(adjusting ? `explorer:cpi:${version}` : '', signal => loadCpi(signal));
  const raw = series.data?.points ?? [];

  // IPI: se pueden sumar al gráfico la serie desestacionalizada, la tendencia-ciclo y la media móvil trimestral.
  // Comercio exterior: medias móviles de la variable elegida.
  const [ma3, setMa3] = useUrlState('ex.ma3', false);
  const [ma12, setMa12] = useUrlState('ex.ma12', false);
  const [withSa, setWithSa] = useUrlState('ex.withSa', false);
  const [withTc, setWithTc] = useUrlState('ex.withTc', false);
  const [withMa, setWithMa] = useUrlState('ex.withMa', false);
  const [maOf, setMaOf] = useUrlState<'main' | 'sa'>('ex.maOf', 'main');
  const serieChoice = resolved?.choices.find(c => c.dim === 'serie');
  const serieNow = resolved?.selection.serie;
  const findSerie = (re: RegExp) => serieChoice?.options.find(o => re.test(o.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
  const saName = findSerie(/desest/);
  const tcName = findSerie(/tendencia/);
  const extra = (name?: string, on?: boolean) => ipi && !!on && !!name && name !== serieNow && !!resolved && !!measure;
  const needSa = extra(saName, withSa || (withMa && maOf === 'sa'));
  const needTc = extra(tcName, withTc);
  const saSeries = useAsync(needSa ? `series:${ds.id}:${version}:${measureField}:sa:${JSON.stringify({ ...resolved!.selection, serie: saName })}` : '', signal =>
    loadSeries(ds, { ...resolved!.selection, serie: saName! }, measure, signal));
  const tcSeries = useAsync(needTc ? `series:${ds.id}:${version}:${measureField}:tc:${JSON.stringify({ ...resolved!.selection, serie: tcName })}` : '', signal =>
    loadSeries(ds, { ...resolved!.selection, serie: tcName! }, measure, signal));
  const monthOf = (p: { period: string }) => S.parsePeriod(p.period)?.t;
  const cpiLast = cpi.data ? S.sortedKeys(cpi.data).at(-1) : undefined;
  const lastCommon = cpi.data ? raw.map(monthOf).filter((t): t is number => t !== undefined && cpi.data!.values.has(t)).sort((a, b) => a - b).at(-1) : undefined;
  const constantMonth = fromInput(constant) ?? lastCommon ?? cpiLast;
  const reference = constantMonth === undefined ? undefined : cpi.data?.values.get(constantMonth);
  const valued = !adjusting ? raw : !reference ? [] : raw.flatMap(p => {
    const t = monthOf(p);
    const c = t === undefined ? undefined : cpi.data!.values.get(t);
    return c ? [{ ...p, value: p.value === null ? null : (p.value * reference) / c }] : [];
  });
  const rawMonths = valued.map(monthOf).filter((t): t is number => t !== undefined);
  const firstMonth = rawMonths.length ? Math.min(...rawMonths) : undefined;
  const lastMonth = rawMonths.length ? Math.max(...rawMonths) : undefined;
  const dated = prices || survey || !!ds.aggregate;
  const rangeFrom = dated ? fromInput(dateFrom) ?? firstMonth : undefined;
  const rangeTo = dated ? fromInput(dateTo) ?? lastMonth : undefined;
  const points = !dated ? valued : valued.filter(p => { const t = monthOf(p); return t === undefined || ((rangeFrom === undefined || t >= rangeFrom) && (rangeTo === undefined || t <= rangeTo)); });
  const numeric = points.filter(p => p.value !== null);
  // En proyecciones de población se toma el año en curso, no el último año proyectado.
  const projection = ds.dateField === 'fecha';
  const current = projection ? numeric.filter(p => Number(p.period) <= new Date().getFullYear()) : numeric;
  const last = current[current.length - 1];
  const previous = current[current.length - 2];
  const rate = !!measure && isRate(resolved?.selection ?? {}, measure);
  const change = last && previous ? (rate ? last.value! - previous.value! : previous.value ? (last.value! / previous.value - 1) * 100 : null) : null;
  const error = options.error || series.error || table.error;

  // Base 100 en la fecha que ingrese el usuario (o el primer dato posterior).
  const baseMonth = !rate && base ? S.parsePeriod(base.replace('-', ''))?.t : undefined;
  const basePoint = baseMonth === undefined ? undefined : points.find(p => {
    const parsed = S.parsePeriod(p.period);
    return !!parsed && !!p.value && S.endMonth(parsed.t, parsed.freq) >= baseMonth;
  });
  type Pt = { period: string; value: number | null };
  const mapOf = (pts?: Pt[]) => new Map((pts ?? []).map(p => [p.period, p.value] as [string, number | null]));
  const movingAvg = (pts: Pt[]) => {
    const out = new Map<string, number | null>();
    const ts = pts.map(p => S.parsePeriod(p.period)?.t);
    pts.forEach((p, i) => {
      const ok = i >= 2 && ts[i] !== undefined && ts[i - 2] === ts[i]! - 2 && pts[i - 2].value !== null && pts[i - 1].value !== null && p.value !== null;
      out.set(p.period, ok ? (pts[i - 2].value! + pts[i - 1].value! + p.value!) / 3 : null);
    });
    return out;
  };
  const rebased = (m: Map<string, number | null>) => {
    const b = basePoint ? m.get(basePoint.period) : undefined;
    return points.map(p => { const v = m.get(p.period) ?? null; return baseMonth === undefined ? v : v !== null && b ? (v / b) * 100 : null; });
  };
  const extraSeries: { key: string; name: string; color: string; values: (number | null)[] }[] = [];
  if (ipi && withSa && saName && saName !== serieNow) extraSeries.push({ key: 'sa', name: 'Desestacionalizada', color: '#f47230', values: rebased(mapOf(saSeries.data?.points)) });
  if (ipi && withTc && tcName && tcName !== serieNow) extraSeries.push({ key: 'tc', name: 'Tendencia-ciclo', color: '#00b894', values: rebased(mapOf(tcSeries.data?.points)) });
  if (ipi && withMa) {
    const source = maOf === 'sa' && saName ? (saName === serieNow ? valued : saSeries.data?.points ?? []) : valued;
    extraSeries.push({ key: 'ma', name: `Media móvil trimestral${maOf === 'sa' && saName ? ' (desest.)' : ''}`, color: '#8e5bd6', values: rebased(movingAvg(source)) });
  }
  const chartValues = points.map(p => (baseMonth === undefined ? p.value : basePoint && p.value !== null ? (p.value / basePoint.value!) * 100 : null));
  // En las encuestas la leyenda (y el PNG) dice qué apertura se está mirando.
  const detail = !survey ? '' : ['jurisdiccion_nom', 'area_geografica_nom', 'sector_encuestado', 'grupo_de_articulos', 'rubro', 'articulo', 'canal_de_venta', 'medio_de_pago', 'tipo_de_comprobante', 'tipo_de_indicador_descripcion', 'respuesta_seleccionada', 'tipo_de_precios', 'serie']
    .map(d => String(chosenRow?.[d] ?? '')).filter(v => v && !/^(no aplica|total|ambas|original)$/i.test(v)).map(v => ` · ${v}`).join('');
  const averaged = !!ds.aggregate || (survey && !rate);
  if (averaged) {
    // Se calculan sobre toda la serie (para que existan desde el inicio del rango) y usan la misma base 100 que la variable.
    const monthly = S.toSeries(valued);
    for (const [on, months, color] of [[ma3, 3, '#f47230'], [ma12, 12, '#00a37a']] as const) {
      if (!on) continue;
      const average = S.movingAverage(monthly, months);
      extraSeries.push({ key: `ma${months}`, name: `Media móvil ${months} meses`, color, values: points.map(p => {
        const t = monthOf(p);
        const v = t === undefined ? undefined : average.values.get(t);
        return v === undefined ? null : baseMonth === undefined ? v : basePoint?.value ? (v / basePoint.value) * 100 : null;
      }) });
    }
  }

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">{ds.category.toUpperCase()}</div>
          <h3>{ds.title}</h3>
          <p>{ds.description}</p>
          {ds.notes && <p className="catalog-note"><Info size={12} /> {ds.notes}</p>}
        </div>
        <div className="export-actions">
          <button className="download" onClick={() => exportAll('csv')} disabled={!!exporting || !rows.length}><Download size={14} /> {exporting === 'csv' ? 'Generando…' : 'CSV'}</button>
          <button className="download" onClick={() => exportAll('xlsx')} disabled={!!exporting || !rows.length}><FileSpreadsheet size={14} /> {exporting === 'xlsx' ? 'Generando…' : 'Excel'}</button>
        </div>
      </div>
      {exportMessage && <div className="notice" role="status">{exportMessage}</div>}
      {error && <div className="notice error"><strong>No se pudo consultar la API.</strong><span>{error}</span></div>}

      {ds.id === 'emae-sectores' ? <EmaeSeries version={version} /> : measure ? (
        <>
          <div className="filters">
            {ds.measures.length > 1 && (
              <label className="dim">Variable
                <select value={measureField} onChange={e => setMeasureField(e.target.value)}>{ds.measures.map(m => <option key={m.field} value={m.field}>{m.label}</option>)}</select>
              </label>
            )}
            {resolved?.choices.map(({ dim, options: values }) => {
              const names = options.data?.labels[dim];
              return (
                <label className="dim" key={dim}>{label(dim)}
                  <select value={resolved.selection[dim] ?? ''} onChange={e => { setChosen(c => ({ ...c, [dim]: e.target.value })); setPage(0); }}>
                    {ds.aggregate && <option value="">Total (todos)</option>}
                    {values.map(v => <option key={v} value={v}>{optionLabel(v, names)}</option>)}
                  </select>
                </label>
              );
            })}
            {ds.dateField === 'periodo' && ds.dims.length > 0 && ds.id !== 'pobreza' && ds.id !== 'mercado-trabajo' && (
              <label className="dim">Series publicadas en
                <input type="month" className="date-input" value={at} title="Dejalo vacío para el último período. Elegí un mes anterior para ver series discontinuadas." onChange={e => { setAt(e.target.value); setChosen({}); setPage(0); }} />
              </label>
            )}
            {at && !options.loading && !options.data?.rows.length && <span className="updated">No hay series publicadas en ese mes.</span>}
            {options.loading && <span className="updated">Cargando series disponibles…</span>}
          </div>
          {options.data?.truncated && <div className="notice">El listado de series es muy extenso y se muestra incompleto. La tabla de abajo permite buscar el resto.</div>}

          <div className="chart-card">
            <div className="chart-head">
              <div><strong>Evolución temporal</strong><small>{series.loading ? 'Consultando histórico…' : `${numeric.length} observaciones de la serie seleccionada`}</small></div>
              <span className="chart-unit">{measure.unit ?? published ?? 'Unidad publicada por INDEC'}</span>
            </div>
            {series.data?.duplicated && <div className="notice error">La selección todavía devuelve varios valores por período. Revisá los filtros antes de usar el gráfico.</div>}
            {!!series.data?.suppressed && <div className="notice">{fmt(series.data.suppressed)} celdas sin valor (secreto estadístico) no están incluidas en los totales.</div>}
            {dated && (
              <div className="filters" data-testid="explorador-fechas">
                <label className="dim">Desde
                  <input type="month" className="date-input" value={toInput(rangeFrom)} min={toInput(firstMonth)} max={toInput(lastMonth)} onChange={e => setDateFrom(e.target.value)} />
                </label>
                <label className="dim">Hasta
                  <input type="month" className="date-input" value={toInput(rangeTo)} min={toInput(firstMonth)} max={toInput(lastMonth)} onChange={e => setDateTo(e.target.value)} />
                </label>
                {(dateFrom || dateTo) && <button className="clear-filters" onClick={() => { setDateFrom(''); setDateTo(''); }}>Toda la serie</button>}
                {adjustable && <label className="check"><input type="checkbox" checked={adjust} onChange={e => setAdjust(e.target.checked)} /> Ajustar por IPC</label>}
                {adjusting && (
                  <label className="dim">A precios de
                    <input type="month" className="date-input" value={toInput(constantMonth)} max={toInput(cpiLast)} onChange={e => setConstant(e.target.value)} />
                  </label>
                )}
              </div>
            )}
            {adjusting && cpi.error && <div className="notice error">{cpi.error}</div>}
            {adjusting && !!cpi.data && !reference && <div className="notice">No hay IPC para {constantMonth === undefined ? 'ese mes' : S.formatPeriod(constantMonth, 12)}. Elegí otro mes en “A precios de”.</div>}
            {adjusting && !!reference && <p className="updated">A precios constantes de {S.formatPeriod(constantMonth!, 12)} · deflactado por IPC Nacional, Nivel general (desde 12/2016).</p>}
            {numeric.length ? (
              <>
                {!rate && (
                  <div className="filters">
                    <label className="dim">Base 100 en
                      <input type="month" className="date-input" value={base} onChange={e => setBase(e.target.value)} />
                    </label>
                    {base && <button className="clear-filters" onClick={() => setBase('')}>Ver valores originales</button>}
                    {base && basePoint && <span className="updated">{periodLabel(basePoint.period)} = 100</span>}
                    {base && !basePoint && <span className="updated">No hay datos desde esa fecha.</span>}
                  </div>
                )}
                {averaged && (
                  <div className="filters" data-testid="comercio-medias">
                    <label className="check"><input type="checkbox" checked={ma3} onChange={e => setMa3(e.target.checked)} /> Agregar media móvil 3 meses</label>
                    <label className="check"><input type="checkbox" checked={ma12} onChange={e => setMa12(e.target.checked)} /> Agregar media móvil 12 meses</label>
                  </div>
                )}
                {ipi && (
                  <div className="filters" data-testid="ipi-extras">
                    {saName && saName !== serieNow && <label className="check"><input type="checkbox" checked={withSa} onChange={e => setWithSa(e.target.checked)} /> Agregar serie desestacionalizada</label>}
                    {tcName && tcName !== serieNow && <label className="check"><input type="checkbox" checked={withTc} onChange={e => setWithTc(e.target.checked)} /> Agregar tendencia-ciclo</label>}
                    <label className="check"><input type="checkbox" checked={withMa} onChange={e => setWithMa(e.target.checked)} /> Agregar media móvil trimestral</label>
                    {withMa && saName && saName !== serieNow && (
                      <label className="dim">Media móvil de
                        <select value={maOf} onChange={e => setMaOf(e.target.value as 'main' | 'sa')}><option value="main">la serie elegida</option><option value="sa">la serie desestacionalizada</option></select>
                      </label>
                    )}
                    {(saSeries.loading || tcSeries.loading) && <span className="updated">Cargando series adicionales…</span>}
                    {(saSeries.error || tcSeries.error) && <span className="updated">{saSeries.error || tcSeries.error}</span>}
                  </div>
                )}
                <Chart name={`econsur-${ds.id}`} labels={points.map(p => periodLabel(p.period))} height={340}
                  series={[{ key: 'serie', name: `${ds.title}${detail}${ds.measures.length > 1 ? ` · ${measure.label}` : ''}${ipi && serieNow ? ` · ${serieNow}` : ''}${adjusting ? ` · a precios de ${S.formatPeriod(constantMonth!, 12)}` : ''}`, color: '#257de0', axis: 'left', unit: baseMonth !== undefined ? 'base 100' : measure.unit ?? published ?? (rate ? '%' : 'índice'), values: chartValues }, ...extraSeries.map(e => ({ ...e, axis: 'left' as const, unit: baseMonth !== undefined ? 'base 100' : measure.unit ?? published ?? 'índice' }))]} />
                <div className="analysis-strip">
                  <div><small>{projection ? 'Valor para el año en curso' : 'Último valor'}</small><strong>{fmt(last?.value)}</strong></div>
                  <div><small>{rate ? 'Cambio vs. anterior (p.p.)' : 'Variación vs. período anterior'}</small><strong>{change === null ? '—' : `${change >= 0 ? '+' : ''}${fmt(change)}${rate ? ' p.p.' : '%'}`}</strong></div>
                  <div><small>{projection ? 'Año' : 'Último período'}</small><strong>{periodLabel(last?.period)}</strong></div>
                </div>
              </>
            ) : <div className="chart-empty">{series.loading || options.loading || (adjusting && cpi.loading) ? 'Cargando serie histórica…' : 'No hay observaciones numéricas para esta selección y período.'}</div>}
          </div>
        </>
      ) : <div className="notice">Este conjunto es un diccionario de códigos y no contiene series temporales.</div>}

      {ds.id === 'emae' && <EmaeSectors version={version} />}
      {CHARTS[ds.id] && <SurveyBars datasetId={ds.id} title={ds.title} version={version} />}
      {ds.id === 'tendencia-comercio' && <SurveyPie version={version} />}
      {(ds.id === 'ipi-manufacturero' || ds.id === 'ipi-minero') && <IpiComponents ds={ds} version={version} />}

      <div className="table-head">
        <strong><Table2 size={14} /> Observaciones</strong>
        <span>{table.loading ? 'Consultando…' : `${rows.length} filas en esta página${total !== null ? ` · ${fmt(total)} en total` : ''}`}</span>
        <label>Ordenar por
          <select value={sort} onChange={e => { setSort(e.target.value); setPage(0); }}>
            <option value="">Más recientes</option>
            {ds.fields.filter(f => f !== 'observaciones').flatMap(f => [<option key={`${f}a`} value={`${f}.asc`}>{f} ↑</option>, <option key={`${f}d`} value={`${f}.desc`}>{f} ↓</option>])}
          </select>
        </label>
      </div>
      <div className="filters">
        {textFields.length > 0 && (
          <>
            <label className="searchbox"><Search size={15} /><input value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="Buscar texto en una columna…" /></label>
            <select aria-label="Campo de búsqueda" value={effectiveSearchField} onChange={e => { setSearchField(e.target.value); setPage(0); }}>{textFields.map(f => <option key={f} value={f}>{label(f)}</option>)}</select>
          </>
        )}
        {yearColumn && (
          <>
            <input className="year-input" aria-label="Año desde" inputMode="numeric" value={yearFrom} onChange={e => { setYearFrom(e.target.value.replace(/\D/g, '').slice(0, 4)); setPage(0); }} placeholder="Año desde" />
            <input className="year-input" aria-label="Año hasta" inputMode="numeric" value={yearTo} onChange={e => { setYearTo(e.target.value.replace(/\D/g, '').slice(0, 4)); setPage(0); }} placeholder="Año hasta" />
          </>
        )}
        {ds.dims.length > 0 && <label className="check"><input type="checkbox" checked={onlySeries} onChange={e => { setOnlySeries(e.target.checked); setPage(0); }} /> Solo la serie elegida</label>}
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr>{ds.fields.map(c => <th key={c}>{label(c)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {ds.fields.map(c => {
                  const note = c === 'observaciones' ? conventionalSigns[String(r[c] ?? '').trim()] : undefined;
                  const value = r[c] === null || r[c] === undefined ? '—'
                    : c === ds.dateField ? periodLabel(r[c])
                    : ds.numeric.includes(c) && !['anio', 'Anio', 'fecha', 'mes', 'Mes', 'edad'].includes(c) ? fmt(r[c])
                    : String(r[c]);
                  return <td key={c} title={note}>{value}{note && <span className="sign-note">ⓘ</span>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!table.loading && !rows.length && !table.error && <div className="chart-empty">No se encontraron registros con estos filtros.</div>}
      </div>
      <div className="pagination">
        <span>Mostrando {rows.length ? fmt(page * limit + 1) : 0}–{fmt(page * limit + rows.length)}{total !== null ? ` de ${fmt(total)}` : ''}</span>
        <div>
          <select aria-label="Filas por página" value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(0); }}>{[50, 100, 250, 1000].map(n => <option key={n} value={n}>{n} por página</option>)}</select>
          <button disabled={page === 0 || table.loading} onClick={() => setPage(p => p - 1)}><ChevronLeft size={14} /> Anterior</button>
          <button disabled={table.loading || rows.length < limit || (total !== null && (page + 1) * limit >= total)} onClick={() => setPage(p => p + 1)}>Siguiente <ChevronRight size={14} /></button>
        </div>
      </div>
    </div>
  );
}
