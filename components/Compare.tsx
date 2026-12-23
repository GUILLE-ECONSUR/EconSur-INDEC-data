'use client';
import { useUrlState } from '@/lib/url-state';
import { Info } from 'lucide-react';
import { COMPARE_OPTIONS, compareOption, loadCompare } from '@/lib/compare';
import { useAsync } from '@/lib/hooks';
import Chart from './Chart';
import { periodLabel } from '@/lib/series';

const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const MAX_SERIES = COLORS.length;

export default function Compare({ version }: { version: number }) {
  const [stored, setIds] = useUrlState<string[]>('cmp.ids', ['ipc', 'salarios']);
  // Un enlace viejo puede traer series que ya no están en la lista.
  const ids = stored.filter(id => compareOption(id));
  const [base, setBase] = useUrlState('cmp.base', '');
  const { data, error, loading } = useAsync(ids.length > 1 ? `compare:${version}:${ids.join(',')}` : '', signal =>
    loadCompare(ids, signal));

  // Solo períodos presentes en todas las series; la base es un mismo período para todas.
  const common = data
    ? Array.from(data[0].values.keys()).filter(p => data.every(s => s.values.has(p))).sort()
    : [];
  const valid = common.filter(p => data!.every(s => s.values.get(p) !== 0));
  const basePeriod = valid.includes(base) ? base : valid[0];
  const chart = basePeriod
    ? common.filter(p => p >= basePeriod).map(p => Object.fromEntries([['period', periodLabel(p)], ...data!.map(s => [s.id, (s.values.get(p)! / s.values.get(basePeriod)!) * 100])]))
    : [];

  return (
    <div className="compare-view">
      <div className="compare-instructions"><Info size={16} /><span>Elegí entre 2 y {MAX_SERIES} series. De cada conjunto se usa la serie principal (detallada debajo) y todas se reescalan a 100 en el mismo período base. Compara trayectorias, no niveles.</span></div>
      <div className="compare-picker">
        {COMPARE_OPTIONS.map(d => (
          <label key={d.id} className="compare-option">
            <input type="checkbox" checked={ids.includes(d.id)} disabled={!ids.includes(d.id) && ids.length >= MAX_SERIES}
              onChange={() => setIds(ids.includes(d.id) ? ids.filter(x => x !== d.id) : [...ids, d.id])} />
            <span>{d.title}</span><small>{d.category}</small>
          </label>
        ))}
      </div>
      {ids.length < 2 ? <div className="chart-empty">Seleccioná al menos dos series.</div>
        : loading ? <div className="chart-empty">Consultando series seleccionadas…</div>
        : error ? <div className="notice error">{error}</div>
        : !chart.length ? <div className="chart-empty">Las series elegidas no tienen períodos en común.</div>
        : (
          <div className="chart-card">
            <div className="chart-head">
              <div><strong>Índice comparado ({periodLabel(basePeriod)} = 100)</strong><small>{chart.length} períodos en común</small></div>
              <label className="dim">Período base
                <select value={basePeriod} onChange={e => setBase(e.target.value)}>{valid.map(p => <option key={p} value={p}>{periodLabel(p)}</option>)}</select>
              </label>
            </div>
            <Chart name="econsur-comparador" height={380} labels={chart.map(row => String(row.period))}
              series={data!.map((s, i) => ({ key: s.id, name: compareOption(s.id)!.title, color: COLORS[i], axis: 'left' as const, unit: `${periodLabel(basePeriod)} = 100`, values: chart.map(row => row[s.id] as number) }))} />
            <ul className="series-notes">{data!.map(s => <li key={s.id}><b>{compareOption(s.id)!.title}:</b> {s.description}</li>)}</ul>
          </div>
        )}
    </div>
  );
}
