'use client';
import { useUrlState } from '@/lib/url-state';
import Chart from './Chart';
import { useAsync } from '@/lib/hooks';
import * as B from '@/lib/breakdown';
import { bucketContribution, bucketGrowth, buckets, FREQS, loadEmae, sectorColor, TOTAL_COLOR, type Freq } from '@/lib/emae';
import type { ChartSeries, ChartStyle } from '@/lib/chart';

export const EMAE_CONTRIB_VIEW = { id: 'emae-aportes', base: 'emae-sectores', category: 'Actividad económica', title: 'EMAE · Aportes de los sectores (p.p.)' };

export default function EmaeContributions({ version }: { version: number }) {
  const data = useAsync(`emae-contrib:${version}`, signal => loadEmae(signal));
  const [fromText, setFrom] = useUrlState('apo.fromText', '');
  const [toText, setTo] = useUrlState('apo.toText', '');
  const [freq, setFreq] = useUrlState<Freq>('apo.freq', 'm_yoy');
  const [line, setLine] = useUrlState('apo.line', true);
  const [rest, setRest] = useUrlState('apo.rest', false);
  const [styles, setStyles] = useUrlState<Record<string, ChartStyle>>('apo.styles', {});

  const d = data.data;
  const to = d ? (toText ? B.monthIndex(toText) : d.last) : 0;
  const from = d ? (fromText ? B.monthIndex(fromText) : Math.max(d.first + 12, to - 23)) : 0;
  const error = data.error || (d && from > to ? 'La fecha "Desde" debe ser anterior a "Hasta".' : '') || (d && to - from > 239 ? 'El período máximo es de 20 años.' : '');

  let series: ChartSeries[] = [];
  let labels: string[] = [];
  let note = '';
  if (d && !error) {
    const list = buckets(freq, from, to, d.last);
    labels = list.map(b => b.label);
    for (const s of B.EMAE_SECTORS) {
      const v = d.sectors.get(s.code);
      series.push({ key: s.code, name: `${s.code}. ${s.name}`, color: sectorColor(s.code), axis: 'left', unit: 'p.p.', values: list.map(b => (v ? bucketContribution(v, d.total, s.weight, b) : null)) });
    }
    if (rest) series.push({ key: 'rest', name: 'Resto: impuestos netos de subsidios y ajustes', color: '#b9c0c9', axis: 'left', unit: 'p.p.', values: list.map((b, i) => {
      const growth = bucketGrowth(d.total, b);
      const parts = series.filter(s => s.key !== 'rest').map(s => s.values[i]);
      return growth === null || parts.some(v => v === null) ? null : growth - parts.reduce<number>((a, v) => a + v!, 0);
    }) });
    if (line) series.push({ key: 'emae', name: 'EMAE original (variación %)', color: TOTAL_COLOR, axis: 'right', unit: '%', values: list.map(b => bucketGrowth(d.total, b)) });
    if (!list.length) note = 'No hay períodos completos dentro del rango elegido.';
    const empty = B.EMAE_SECTORS.filter(s => !d.sectors.get(s.code)).map(s => s.name);
    if (empty.length) note = `Sin datos de: ${empty.join(', ')}.`;
  }
  const current = Object.fromEntries(series.map(s => [s.key, styles[s.key] ?? (s.key === 'emae' ? { type: 'markers', label: false } : { type: 'barStacked', label: false })])) as Record<string, ChartStyle>;

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">ACTIVIDAD ECONÓMICA</div>
          <h3>{EMAE_CONTRIB_VIEW.title}</h3>
          <p>Cuánto aportó cada sector a la variación del EMAE en cada período. Aportes positivos sobre el eje y negativos debajo. Sin impuestos netos de subsidios.</p>
        </div>
      </div>
      <div className="chart-card">
        {error && <div className="notice error">{error}</div>}
        {d && (
          <div className="filters">
            <label className="dim">Desde<input type="month" className="date-input" value={B.toInput(B.periodOf(from))} min={B.toInput(B.periodOf(d.first))} onChange={e => setFrom(B.fromInput(e.target.value))} /></label>
            <label className="dim">Hasta<input type="month" className="date-input" value={B.toInput(B.periodOf(to))} max={B.toInput(B.periodOf(d.last))} onChange={e => setTo(B.fromInput(e.target.value))} /></label>
            <label className="dim">Frecuencia
              <select value={freq} onChange={e => setFreq(e.target.value as Freq)}>{Object.entries(FREQS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
            <label className="check"><input type="checkbox" checked={line} onChange={e => setLine(e.target.checked)} /> Graficar EMAE original (eje derecho)</label>
            <label className="check"><input type="checkbox" checked={rest} onChange={e => setRest(e.target.checked)} /> Mostrar el resto (las columnas suman la variación del EMAE)</label>
          </div>
        )}
        {note && <div className="notice">{note}</div>}
        {labels.length ? (
          <div className="many-series">
            <style>{'.many-series .chart-series{max-height:104px;overflow-y:auto}'}</style>
            <Chart alignAxes name={`econsur-emae-aportes-${freq}`} labels={labels} series={series} height={420} styles={current} onStyle={(key, style) => setStyles(s => ({ ...s, [key]: style }))} />
          </div>
        ) : !error && <div className="chart-empty">{data.loading ? 'Calculando aportes…' : ''}</div>}
        <p className="catalog-note">Aporte = ponderación del sector × variación de su índice ÷ índice general del período de comparación (ponderaciones 2004, Metodología N° 20 de INDEC). La suma de los aportes sectoriales difiere de la variación del EMAE por los impuestos netos de subsidios y diferencias de cálculo (el “resto”). Los dos ejes usan la misma escala. Serie original.</p>
      </div>
    </div>
  );
}
