'use client';
import Chart from './Chart';
import BarChart from './BarChart';
import { useAsync } from '@/lib/hooks';
import { useUrlState } from '@/lib/url-state';
import * as B from '@/lib/breakdown';
import * as S from '@/lib/stats';
import { accumulate, type Accumulation } from '@/lib/flows';
import { balanceByPartner, groupTotals } from '@/lib/trade';
import { byId, fmt, loadOptions, loadSeries } from '@/lib/series';
import type { ChartSeries, ChartStyle } from '@/lib/chart';
import type { Bar } from '@/lib/draw-bars';

export const BALANCE_VIEW = { id: 'balanza-comercial', base: 'exportaciones', category: 'Comercio exterior', title: 'Balanza comercial' };

const MODES: Record<Accumulation, string> = { month: 'Mensual', months3: 'Suma móvil de 3 meses', year12: 'Suma móvil de 12 meses', ytd: 'Acumulado del año' };
const STYLES: Record<string, ChartStyle> = { x: { type: 'bar', label: false }, m: { type: 'bar', label: false }, b: { type: 'markers', label: true } };
const millions = (v: number | null) => (v === null ? null : v / 1e6);

export default function TradeBalance({ version }: { version: number }) {
  const exp = byId('exportaciones'), imp = byId('importaciones');
  const [mode, setMode] = useUrlState<Accumulation>('bal.modo', 'month');
  const [fromText, setFrom] = useUrlState('bal.desde', '');
  const [toText, setTo] = useUrlState('bal.hasta', '');

  const [styles, setStyles] = useUrlState('bal.estilos', STYLES);
  const data = useAsync(`balance:${version}`, async signal => {
    const series = await Promise.all([exp, imp].map(ds => loadSeries(ds, {}, ds.measures[0], signal)));
    const [exports, imports] = series.map(s => S.toSeries(s.points).values);
    return { exports, imports, suppressed: series.reduce((n, s) => n + s.suppressed, 0) };
  });
  const names = useAsync(`balance-names:${version}`, signal => loadOptions(exp, signal));

  const d = data.data;
  const months = d ? Array.from(d.exports.keys()).filter(t => d.imports.has(t)).sort((a, b) => a - b) : [];
  const first = months[0], last = months.at(-1);
  const to = toText ? B.monthIndex(toText) : last;
  const from = fromText ? B.monthIndex(fromText) : last === undefined ? undefined : Math.max(first, last - 59);
  const shown = months.filter(t => t >= from! && t <= to!);
  const rows = d ? shown.map(t => {
    const x = millions(accumulate(d.exports, t, mode)), m = millions(accumulate(d.imports, t, mode));
    return { t, x, m, balance: x === null || m === null ? null : x - m };
  }) : [];
  const unit = 'US$ millones';
  const series: ChartSeries[] = [
    { key: 'x', name: 'Exportaciones (FOB)', color: '#257de0', axis: 'left', unit, values: rows.map(r => r.x) },
    { key: 'm', name: 'Importaciones (CIF)', color: '#f47230', axis: 'left', unit, values: rows.map(r => r.m) },
    { key: 'b', name: 'Saldo', color: '#00a37a', axis: 'left', unit, values: rows.map(r => r.balance) }
  ];

  // Socios comerciales en el período que termina en el último mes elegido.
  const end = shown.at(-1);
  const start = end === undefined ? undefined : mode === 'month' ? end : mode === 'months3' ? end - 2 : mode === 'year12' ? end - 11 : Math.floor(end / 12) * 12;
  const partners = useAsync(end === undefined ? '' : `balance-partners:${version}:${start}:${end}`, async signal => {
    const [x, m] = await Promise.all([
      groupTotals(exp, 'valor_FOB', 'pais_cod', [], start!, end!, signal),
      groupTotals(imp, 'valor_CIF', 'pais_cod', [], start!, end!, signal)
    ]);
    return balanceByPartner(x, m);
  });
  const name = (code: string) => names.data?.labels.pais_cod?.[code] ?? `Código ${code || 'sin dato'}`;
  const ranked = partners.data ?? [];
  const extremes = ranked.length > 20 ? [...ranked.slice(0, 10), ...ranked.slice(-10)] : ranked;
  const bars: Bar[] = extremes.map(r => ({ label: name(r.code), value: r.balance / 1e6 }));
  const error = data.error || names.error || partners.error;
  const latest = rows.at(-1);

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">COMERCIO EXTERIOR</div>
          <h3>{BALANCE_VIEW.title}</h3>
          <p>Exportaciones, importaciones y saldo de bienes, con los socios que más aportan y restan.</p>
          <p className="catalog-note">Exportaciones FOB menos importaciones CIF (incluyen flete y seguro). Puede diferir del saldo del informe ICA por el secreto estadístico.</p>
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="chart-card" data-testid="balanza">
        {d && (
          <div className="filters">
            <label className="dim">Frecuencia
              <select value={mode} onChange={e => setMode(e.target.value as Accumulation)}>{Object.entries(MODES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
            <label className="dim">Desde<input type="month" className="date-input" value={from === undefined ? '' : B.toInput(B.periodOf(from))} onChange={e => setFrom(B.fromInput(e.target.value))} /></label>
            <label className="dim">Hasta<input type="month" className="date-input" value={to === undefined ? '' : B.toInput(B.periodOf(to))} onChange={e => setTo(B.fromInput(e.target.value))} /></label>
          </div>
        )}
        {!!d?.suppressed && <div className="notice">{fmt(d.suppressed)} celdas bajo secreto estadístico no están incluidas en los totales.</div>}
        {latest && latest.balance !== null && (
          <div className="analysis-strip">
            <div><small>Exportaciones · {S.formatPeriod(latest.t, 12)}</small><strong>US$ {fmt(Math.round(latest.x!))} M</strong></div>
            <div><small>Importaciones</small><strong>US$ {fmt(Math.round(latest.m!))} M</strong></div>
            <div><small>Saldo</small><strong>US$ {fmt(Math.round(latest.balance))} M</strong></div>
          </div>
        )}
        {rows.length ? <Chart name={`econsur-balanza-${mode}`} labels={rows.map(r => S.formatPeriod(r.t, 12))} series={series} styles={styles} onStyle={(key, style) => setStyles(s => ({ ...s, [key]: style }))} height={400} />
          : <div className="chart-empty">{data.loading ? 'Consultando INDEC…' : error ? '' : 'No hay datos para ese período.'}</div>}
      </div>
      <div className="chart-card">
        <div className="chart-head"><div><strong>Saldo por país</strong><small>{ranked.length > 20 ? '10 mayores superávits y 10 mayores déficits' : 'Todos los países'}</small></div></div>
        {bars.length && !names.loading ? <BarChart name="econsur-balanza-paises" bars={bars} signed decimals={0} caption={`Saldo comercial por país, US$ millones · ${B.rangeLabel(start!, end!)}`} />
          : <div className="chart-empty">{partners.loading ? 'Consultando INDEC…' : error ? '' : 'Sin datos.'}</div>}
      </div>
    </div>
  );
}
