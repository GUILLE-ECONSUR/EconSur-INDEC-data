'use client';
import { useState } from 'react';
import Chart from './Chart';
import PeriodRange, { rangeError, resolveRange } from './PeriodRange';
import { useAsync } from '@/lib/hooks';
import * as B from '@/lib/breakdown';
import { classify, GROUPS, groupIndex, loadEmae, TOTAL_COLOR, type Group } from '@/lib/emae';
import { fmt } from '@/lib/series';
import type { ChartSeries } from '@/lib/chart';

export const EMAE_GROUPS_VIEW = { id: 'emae-ganadores-perdedores', base: 'emae-sectores', category: 'Actividad económica', title: 'EMAE · Ganadores, perdedores y promedio' };

export default function EmaeGroups({ version }: { version: number }) {
  const data = useAsync(`emae-groups:${version}`, signal => loadEmae(signal));
  const [fromText, setFrom] = useState('');
  const [toText, setTo] = useState('');
  const [mode, setMode] = useState<B.Mode>('yoy');
  const [k, setK] = useState(0.5);
  const [withTotal, setWithTotal] = useState(true);

  const d = data.data;
  const range = d ? resolveRange(d.last, fromText, toText, mode) : undefined;
  const invalid = range ? rangeError(range) : '';

  let result: ReturnType<typeof classify> | undefined;
  let missing: string[] = [];
  if (d && range && !invalid) {
    const growth: { code: string; name: string; growth: number }[] = [];
    for (const s of B.EMAE_SECTORS) {
      const v = d.sectors.get(s.code);
      const g = v ? B.variation(v, range.from, range.to, range.mode) : null;
      if (g === null) missing.push(s.name); else growth.push({ code: s.code, name: s.name, growth: g });
    }
    if (growth.length >= 3) result = classify(growth, k);
  }

  let series: ChartSeries[] = [];
  let labels: string[] = [];
  if (d && range && result && !invalid) {
    const start = range.from;
    const months = Array.from({ length: range.to - start + 1 }, (_, i) => start + i);
    labels = months.map(t => `${B.periodOf(t).slice(4)}/${B.periodOf(t).slice(0, 4)}`);
    const scale = (f: (t: number) => number | null) => { const b = f(start); return months.map(t => { const v = f(t); return v === null || !b ? null : (v / b) * 100; }); };
    for (const g of ['winners', 'average', 'losers'] as Group[]) {
      const members = result.items.filter(i => i.group === g).map(i => i.code);
      if (!members.length) continue;
      series.push({ key: g, name: `${GROUPS[g].label} (${members.length})`, color: GROUPS[g].color, axis: 'left', unit: `base 100 = ${labels[0]}`, values: scale(t => groupIndex(members, d.sectors, t)) });
    }
    if (withTotal) series.push({ key: 'total', name: 'EMAE · Nivel general', color: TOTAL_COLOR, axis: 'left', unit: `base 100 = ${labels[0]}`, values: scale(t => d.total.get(t) ?? null) });
  }
  const error = data.error;
  const general = d && range && !invalid ? B.variation(d.total, range.from, range.to, range.mode) : null;

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">ACTIVIDAD ECONÓMICA</div>
          <h3>{EMAE_GROUPS_VIEW.title}</h3>
          <p>Agrupa los sectores del EMAE según cuánto se alejan, estadísticamente, del crecimiento promedio del período que elijas. Sin impuestos netos de subsidios.</p>
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="chart-card">
        {range && (
          <div className="filters">
            <PeriodRange range={range} onFrom={setFrom} onTo={setTo} onMode={setMode} />
            <label className="dim">Umbral (desvíos estándar): {fmt(k)}
              <input type="range" min={0.25} max={1.5} step={0.05} value={k} onChange={e => setK(Number(e.target.value))} />
            </label>
            <label className="check"><input type="checkbox" checked={withTotal} onChange={e => setWithTotal(e.target.checked)} /> Mostrar nivel general</label>
          </div>
        )}
        {invalid && <div className="notice error">{invalid}</div>}
        {missing.length > 0 && d && <div className="notice">Sin datos completos para el período: {missing.join(', ')}.</div>}
        {result && range ? (
          <>
            <div className="notice">
              Crecimiento acumulado {B.rangeLabel(range.from, range.to)}{range.mode === 'yoy' ? ` vs. ${B.rangeLabel(range.from - 12, range.to - 12)}` : ' (punta a punta)'}: media de los sectores <strong>{fmt(result.mean)}%</strong>, desvío estándar <strong>{fmt(result.sd)} p.p.</strong>
              {general !== null && <> · EMAE nivel general <strong>{fmt(general)}%</strong></>}.
              {' '}Ganadores: más de {fmt(k)} desvíos sobre la media; perdedores: más de {fmt(k)} por debajo; promedio: el resto.
            </div>
            <div className="many-series">
              <style>{'.many-series .chart-series{max-height:104px;overflow-y:auto}.group-table td.num{text-align:right}'}</style>
              <Chart name={`econsur-emae-grupos-${B.periodOf(range.from)}-${B.periodOf(range.to)}`} labels={labels} series={series} height={360} />
            </div>
            <p className="catalog-note">Cada grupo es el promedio de los índices de sus sectores ponderado por su participación en el PIB (base 2004) y se expresa en base 100 = {labels[0]}. La serie es original: incluye estacionalidad.</p>
            <div className="table-wrap group-table">
              <table>
                <thead><tr><th>Grupo</th><th>Sector</th><th>Crecimiento acumulado %</th><th>Desvíos vs. media</th></tr></thead>
                <tbody>
                  {(['winners', 'average', 'losers'] as Group[]).flatMap(g => result!.items.filter(i => i.group === g).sort((a, b) => b.growth - a.growth).map(i => (
                    <tr key={i.code}><td style={{ color: GROUPS[g].color, fontWeight: 700 }}>{GROUPS[g].label}</td><td>{i.code}. {i.name}</td><td className="num">{fmt(i.growth)}</td><td className="num">{fmt(i.z)}</td></tr>
                  )))}
                </tbody>
              </table>
            </div>
          </>
        ) : !invalid && !error && <div className="chart-empty">{data.loading ? 'Calculando…' : 'No hay datos completos para ese período.'}</div>}
      </div>
    </div>
  );
}
