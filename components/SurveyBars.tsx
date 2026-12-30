'use client';
import { useUrlState } from '@/lib/url-state';
import BarChart from './BarChart';
import PeriodRange, { rangeError, resolveRange, type Range } from './PeriodRange';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { CHARTS, loadByIndicator, loadSales, measuresFor, surveyOptions } from '@/lib/surveys';
import type { Bar } from '@/lib/draw-bars';

type Window = 'month' | 'ytd' | 'range';

export default function SurveyBars({ datasetId, title, version }: { datasetId: string; title: string; version: number }) {
  const dims = CHARTS[datasetId];
  const [dimChosen, setDim] = useUrlState('enc.dim', '');
  const [measureChosen, setMeasure] = useUrlState('enc.medida', '');
  const [period, setPeriod] = useUrlState<Window>('enc.periodo', 'ytd');
  const [fromText, setFrom] = useUrlState('enc.desde', '');
  const [toText, setTo] = useUrlState('enc.hasta', '');
  const [mode, setMode] = useUrlState<B.Mode>('enc.comparacion', 'yoy');

  const dim = dims.find(d => d.dim === dimChosen) ?? dims[0];
  const options = useAsync(`survey-options:${datasetId}:${version}`, signal => surveyOptions(datasetId, signal));
  const measures = options.data ? measuresFor(options.data.rows, dim.dim, datasetId === 'electrodomesticos') : [];
  const measure = measures.find(m => m.key === measureChosen) ?? measures[0];
  const byIndicator = dim.dim === 'tipo_de_indicador';
  const sales = useAsync(measure ? `survey-sales:${datasetId}:${dim.dim}:${version}:${byIndicator ? 'todas' : measure.key}` : '',
    signal => (byIndicator ? loadByIndicator(datasetId, measures, signal) : loadSales(datasetId, dim.dim, measure!, signal)));
  const money = byIndicator ? measures.some(m => m.money) : measure?.money ?? true;

  const data = sales.data && Number.isFinite(sales.data.last) ? sales.data : undefined;
  let range: Range | undefined;
  if (data) {
    const chosen = resolveRange(data.last, fromText, toText, period === 'range' ? mode : 'yoy');
    range = period === 'range' ? chosen
      : { to: chosen.to, from: period === 'month' ? chosen.to : Math.floor(chosen.to / 12) * 12, mode: 'yoy' };
  }
  const invalid = range && period === 'range' ? rangeError(range) : '';

  let bars: Bar[] = [];
  const missing: string[] = [];
  if (range && data && !invalid) {
    for (const [name, values] of data.categories) {
      const value = B.variation(values, range.from, range.to, range.mode);
      if (value === null) missing.push(name);
      else bars.push({ label: name, value });
    }
    bars.sort((a, b) => b.value - a.value);
    const total = data.total && B.variation(data.total, range.from, range.to, range.mode);
    if (bars.length && total !== null && total !== undefined) bars.push({ label: 'Total', value: total, kind: 'total' });
  }

  const comparison = !range ? '' : `${B.rangeLabel(range.from, range.to)}${range.mode === 'yoy' ? ` vs. ${B.rangeLabel(range.from - 12, range.to - 12)}` : ' (punta a punta)'}`;
  const basis = byIndicator ? 'montos en pesos deflactados por IPC; cantidades sin ajuste'
    : money ? 'ventas a precios corrientes deflactadas por IPC' : `${measure!.label}, sin ajuste por precios`;
  const heading = byIndicator ? 'Variación por tipo de indicador' : money ? 'Variación real de las ventas' : 'Variación de las cantidades vendidas';
  const caption = `Variación ${money && !byIndicator ? 'real ' : ''}(%) · ${title} por ${dim.label.toLowerCase()} · ${basis} · ${comparison}`;
  const loading = options.loading || sales.loading;
  const error = options.error || sales.error;

  return (
    <div className="chart-card" data-testid="encuesta-barras">
      <div className="chart-head">
        <div><strong>{heading}</strong><small>{money ? 'Pesos corrientes ajustados por IPC Nacional, Nivel general' : 'Cantidades, sin ajuste por precios'} · barras horizontales</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="filters">
        <label className="dim">Abrir por
          <select value={dim.dim} onChange={e => { setDim(e.target.value); setMeasure(''); }}>{dims.map(d => <option key={d.dim} value={d.dim}>{d.label}</option>)}</select>
        </label>
        {measures.length > 1 && !byIndicator && (
          <label className="dim">Indicador
            <select value={measure!.key} onChange={e => setMeasure(e.target.value)}>{measures.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
          </label>
        )}
        <label className="dim">Período
          <select value={period} onChange={e => setPeriod(e.target.value as Window)}>
            <option value="month">Último mes (interanual)</option>
            <option value="ytd">Acumulado del año</option>
            <option value="range">Entre fechas</option>
          </select>
        </label>
        {range && period === 'range' && <PeriodRange range={range} onFrom={setFrom} onTo={setTo} onMode={setMode} />}
        {range && period !== 'range' && (
          <label className="dim">Hasta el mes
            <input type="month" className="date-input" value={B.toInput(B.periodOf(range.to))} onChange={e => setTo(B.fromInput(e.target.value))} />
          </label>
        )}
      </div>
      {invalid && <div className="notice error">{invalid}</div>}
      {range?.mode === 'ends' && !invalid && <div className="notice">Punta a punta compara dos meses sin desestacionalizar: incluye el efecto estacional.</div>}
      {!!missing.length && <div className="notice">Sin datos completos para el período: {missing.join(', ')}.</div>}
      {bars.length && range && !invalid ? (
        <BarChart name={`econsur-${datasetId}-${dim.dim.replace(/_nom$/, '')}-${B.periodOf(range.from)}-${B.periodOf(range.to)}`} bars={bars} caption={caption} signed suffix="%" />
      ) : !invalid && !error && (
        <div className="chart-empty">{loading ? 'Calculando…' : options.data && !measure ? `INDEC no publica en el último período datos por ${dim.label.toLowerCase()}.` : 'No hay datos completos para ese período.'}</div>
      )}
    </div>
  );
}
