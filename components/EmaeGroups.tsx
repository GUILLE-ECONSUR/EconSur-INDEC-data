'use client';
import { useUrlState } from '@/lib/url-state';
import Chart from './Chart';
import PeriodRange, { rangeError, resolveRange } from './PeriodRange';
import { useAsync } from '@/lib/hooks';
import * as B from '@/lib/breakdown';
import { chainedGroup, classify, GROUPS, groupIndex, loadEmae, loadSeasonal, TOTAL_COLOR, type Group } from '@/lib/emae';
import { fmt } from '@/lib/series';
import type { ChartSeries } from '@/lib/chart';

export const EMAE_GROUPS_VIEW = { id: 'emae-ganadores-perdedores', base: 'emae-sectores', category: 'Actividad económica', title: 'EMAE · Ganadores, perdedores y promedio' };

export default function EmaeGroups({ version }: { version: number }) {
  const data = useAsync(`emae-groups:${version}`, signal => loadEmae(signal));
  const [fromText, setFrom] = useUrlState('emg.fromText', '');
  const [toText, setTo] = useUrlState('emg.toText', '');
  const [mode, setMode] = useUrlState<B.Mode>('emg.mode', 'yoy');
  const [k, setK] = useUrlState('emg.k', 0.5);
  const [withTotal, setWithTotal] = useUrlState('emg.withTotal', true);
  const [useSa, setUseSa] = useUrlState('emg.useSa', true);
  const [noAgro, setNoAgro] = useUrlState('emg.noAgro', false);

  const d = data.data;
  const seasonal = useAsync(d && useSa ? `emae-sa:${version}:${d.last}` : '', signal => loadSeasonal(d!, signal));
  const sa = seasonal.data;
  const ready = !!d && (!useSa || !!sa);
  const sectorValues = (code: string) => (useSa ? sa?.sa.get(code) : d?.sectors.get(code));
  const totalValues = useSa ? sa?.sa.get('total') : d?.total;
  const range = d && ready ? resolveRange(d.last, fromText, toText, mode) : undefined;
  const invalid = range ? rangeError(range) : '';

  let result: ReturnType<typeof classify> | undefined;
  let missing: string[] = [];
  if (d && range && !invalid) {
    const growth: { code: string; name: string; growth: number }[] = [];
    for (const s of B.EMAE_SECTORS) {
      if (noAgro && s.code === 'A') continue;
      const v = sectorValues(s.code);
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
    const sectorMap = new Map<string, B.Values>(B.EMAE_SECTORS.flatMap(x => { const v = sectorValues(x.code); return v ? [[x.code, v] as [string, B.Values]] : []; }));
    for (const g of ['winners', 'average', 'losers'] as Group[]) {
      const members = result.items.filter(i => i.group === g).map(i => i.code);
      if (!members.length) continue;
      series.push({ key: g, name: `${GROUPS[g].label} (${members.length})`, color: GROUPS[g].color, axis: 'left', unit: `base 100 = ${labels[0]}`,
        values: useSa ? chainedGroup(members, sectorMap, months) : scale(t => groupIndex(members, sectorMap, t)) });
    }
    if (withTotal && totalValues) series.push({ key: 'total', name: `EMAE · Nivel general${noAgro ? ' (con agro)' : ''}`, color: TOTAL_COLOR, axis: 'left', unit: `base 100 = ${labels[0]}`, values: scale(t => totalValues.get(t) ?? null) });
  }
  const error = data.error || seasonal.error;
  const general = d && range && !invalid && totalValues ? B.variation(totalValues, range.from, range.to, range.mode) : null;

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
            <label className="dim">Índices a comparar
              <select value={useSa ? 'sa' : 'original'} onChange={e => setUseSa(e.target.value === 'sa')}>
                <option value="sa">Desestacionalizados (encadenados)</option>
                <option value="original">Serie original (ponderados)</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={noAgro} onChange={e => setNoAgro(e.target.checked)} /> Excluir A. Agro, ganadería, caza y silvicultura</label>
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
            <p className="catalog-note">{useSa
              ? <>Índices desestacionalizados (clasificación y gráfico): cada grupo se encadena mes a mes, con la variación mensual de sus sectores ponderada por su valor del mes anterior (ponderaciones 2004 de INDEC), en base 100 = {labels[0]}.{sa && Array.from(sa.source.values()).includes('X-13') ? ' Las series sin versión publicada por INDEC se desestacionalizaron en la app con X-13ARIMA-SEATS.' : ''}</>
              : <>Cada grupo es el promedio de los índices de sus sectores ponderado por su participación en el PIB (base 2004), en base 100 = {labels[0]}. La serie es original: incluye estacionalidad.</>}
              {noAgro ? ' El agro queda fuera de la clasificación y de los grupos; el nivel general se muestra completo.' : ''}</p>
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
        ) : !invalid && !error && <div className="chart-empty">{data.loading || (useSa && !sa) ? (useSa ? 'Desestacionalizando series con X-13… puede demorar unos segundos' : 'Calculando…') : 'No hay datos completos para ese período.'}</div>}
      </div>
    </div>
  );
}
