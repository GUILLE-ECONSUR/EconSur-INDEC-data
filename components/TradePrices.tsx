'use client';
import Chart from './Chart';
import { useAsync } from '@/lib/hooks';
import { useUrlState } from '@/lib/url-state';
import * as B from '@/lib/breakdown';
import * as S from '@/lib/stats';
import { accumulate, unitValue, type Accumulation } from '@/lib/flows';
import { byId, fmt, loadOptions, loadSeries } from '@/lib/series';
import type { ChartSeries } from '@/lib/chart';

export const TRADE_PRICES_VIEW = { id: 'comercio-precios-cantidades', base: 'exportaciones', category: 'Comercio exterior', title: 'Precios y cantidades del comercio' };

const FLOWS = {
  exportaciones: { title: 'Exportaciones', one: 'Rubro', level: 'rubro_cod' },
  importaciones: { title: 'Importaciones', one: 'Uso económico', level: 'uso_economico_cod' }
} as const;
type Flow = keyof typeof FLOWS;
const MODES: Record<Accumulation, string> = { month: 'Mensual', months3: 'Suma móvil de 3 meses', year12: 'Suma móvil de 12 meses', ytd: 'Acumulado del año' };

export default function TradePrices({ version }: { version: number }) {
  const [flow, setFlow] = useUrlState<Flow>('pq.flujo', 'exportaciones');
  const [level, setLevel] = useUrlState('pq.rubro', '');
  const [country, setCountry] = useUrlState('pq.pais', '');
  const [mode, setMode] = useUrlState<Accumulation>('pq.modo', 'year12');
  const [view, setView] = useUrlState<'index' | 'yoy'>('pq.vista', 'index');
  const [fromText, setFrom] = useUrlState('pq.desde', '');
  const ds = byId(flow);
  const c = FLOWS[flow];

  const names = useAsync(`pq-names:${flow}:${version}`, signal => loadOptions(ds, signal));
  const options = (dim: string) => Object.entries(names.data?.labels[dim] ?? {}).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  const selection = Object.fromEntries([[c.level, level], ['pais_cod', country]].filter(([, v]) => v));
  const data = useAsync(`pq:${flow}:${level}:${country}:${version}`, async signal => {
    const [value, weight] = await Promise.all(ds.measures.map(m => loadSeries(ds, selection, m, signal)));
    return { value: S.toSeries(value.points).values, weight: S.toSeries(weight.points).values, suppressed: value.suppressed + weight.suppressed };
  });

  const d = data.data;
  const months = d ? Array.from(d.value.keys()).sort((a, b) => a - b) : [];
  const last = months.at(-1);
  const from = fromText ? B.monthIndex(fromText) : last === undefined ? undefined : Math.max(months[0], last - 59);
  const measures = d ? [
    { key: 'v', name: 'Valor (US$)', color: '#257de0', at: (t: number) => accumulate(d.value, t, mode) },
    { key: 'q', name: 'Cantidad (peso neto)', color: '#00b894', at: (t: number) => accumulate(d.weight, t, mode) },
    { key: 'p', name: 'Valor unitario (US$ por kg)', color: '#f47230', at: (t: number) => unitValue(d.value, d.weight, t, mode) }
  ] : [];
  const shown = months.filter(t => t >= from! && measures.every(m => m.at(t) !== null));
  const base = shown[0];
  const unit = view === 'index' ? (base === undefined ? 'base 100' : `${S.formatPeriod(base, 12)} = 100`) : '%';
  const series: ChartSeries[] = measures.map(m => ({
    key: m.key, name: m.name, color: m.color, axis: 'left', unit,
    values: shown.map(t => {
      const now = m.at(t)!;
      const ref = view === 'index' ? m.at(base) : m.at(t - 12);
      return ref ? (view === 'index' ? (now / ref) * 100 : (now / ref - 1) * 100) : null;
    })
  }));
  const end = shown.at(-1);
  const yoy = end === undefined ? [] : measures.map(m => { const p = m.at(end - 12); return { name: m.name, value: p ? (m.at(end)! / p - 1) * 100 : null }; });
  const error = names.error || data.error;

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">COMERCIO EXTERIOR</div>
          <h3>{TRADE_PRICES_VIEW.title}</h3>
          <p>Cuánto del cambio en el valor viene de las cantidades y cuánto del valor por kilo.</p>
          <p className="catalog-note">El valor unitario no es un índice de precios: también cambia si cambia la composición de lo comerciado.</p>
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="chart-card" data-testid="precios-cantidades">
        <div className="filters">
          <label className="dim">Flujo
            <select value={flow} onChange={e => { setFlow(e.target.value as Flow); setLevel(''); setCountry(''); }}>{Object.entries(FLOWS).map(([v, f]) => <option key={v} value={v}>{f.title}</option>)}</select>
          </label>
          <label className="dim">{c.one}
            <select value={level} onChange={e => setLevel(e.target.value)}><option value="">Total</option>{options(c.level).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">País
            <select value={country} onChange={e => setCountry(e.target.value)}><option value="">Todos</option>{options('pais_cod').map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">Frecuencia
            <select value={mode} onChange={e => setMode(e.target.value as Accumulation)}>{Object.entries(MODES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="dim">Mostrar
            <select value={view} onChange={e => setView(e.target.value as 'index' | 'yoy')}><option value="index">Índice base 100</option><option value="yoy">Variación interanual (%)</option></select>
          </label>
          <label className="dim">Desde<input type="month" className="date-input" value={from === undefined ? '' : B.toInput(B.periodOf(from))} onChange={e => setFrom(B.fromInput(e.target.value))} /></label>
        </div>
        {!!d?.suppressed && <div className="notice">Hay celdas bajo secreto estadístico: el valor por kilo puede estar distorsionado en esta selección.</div>}
        {!!yoy.length && (
          <div className="analysis-strip">{yoy.map(y => <div key={y.name}><small>{y.name} · i.a. {S.formatPeriod(end!, 12)}</small><strong>{y.value === null ? '—' : `${y.value > 0 ? '+' : ''}${fmt(y.value)}%`}</strong></div>)}</div>
        )}
        {shown.length ? <Chart name={`econsur-${flow}-precios-cantidades`} labels={shown.map(t => S.formatPeriod(t, 12))} series={series} height={400} />
          : <div className="chart-empty">{data.loading ? 'Consultando INDEC…' : error ? '' : 'No hay datos completos para esta selección.'}</div>}
      </div>
    </div>
  );
}
