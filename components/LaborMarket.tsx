'use client';
import { useState } from 'react';
import Chart from './Chart';
import BarChart from './BarChart';
import { useAsync } from '@/lib/hooks';
import { adjustQuarterly, annualMean, loadLabor, MEASURES, quarterLabel, type Labor, type Measure } from '@/lib/labor';
import type { ChartSeries } from '@/lib/chart';
import type { Bar } from '@/lib/draw-bars';

export const LABOR_RATES_VIEW = { id: 'mercado-trabajo-tasas', base: 'mercado-trabajo', category: 'Trabajo e ingresos', title: 'Desocupación, actividad y empleo' };
export const LABOR_AREAS_VIEW = { id: 'mercado-trabajo-areas', base: 'mercado-trabajo', category: 'Trabajo e ingresos', title: 'Mercado de trabajo por área geográfica' };

const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#8e5bd6', '#c0392b', '#17a2b8'];
const RATES: Measure[] = ['tasa_de_desocupacion', 'tasa_de_actividad', 'tasa_de_empleo'];

function Quarters({ labor, label, value, onChange }: { labor: Labor; label: string; value: number; onChange: (t: number) => void }) {
  const list = Array.from({ length: labor.last - labor.first + 1 }, (_, i) => labor.first + i);
  return (
    <label className="dim">{label}
      <select value={value} onChange={e => onChange(Number(e.target.value))}>{list.map(t => <option key={t} value={t}>{quarterLabel(t)}</option>)}</select>
    </label>
  );
}

const defaultArea = (labor: Labor) => labor.areas.find(a => /total/i.test(a)) ?? labor.areas[0];

export function LaborRates({ version }: { version: number }) {
  const data = useAsync(`labor:${version}`, signal => loadLabor(signal));
  const labor = data.data;
  const [area, setArea] = useState('');
  const [kind, setKind] = useState<'original' | 'sa'>('sa');
  const [freq, setFreq] = useState<'q' | 'y' | 'q_pct' | 'yoy_pct' | 'y_pct'>('q');
  const [fromT, setFrom] = useState<number | null>(null);
  const [toT, setTo] = useState<number | null>(null);

  const current = labor ? (labor.areas.includes(area) ? area : defaultArea(labor)) : '';
  const adjusted = useAsync(labor && kind === 'sa' ? `labor-sa:${version}:${current}:${labor.last}` : '', async signal => {
    const entries = await Promise.all(RATES.map(async m => {
      const v = labor!.data.get(current)?.get(m);
      return [m, v ? await adjustQuarterly(v, signal) : undefined] as const;
    }));
    return new Map(entries);
  });

  const from = labor ? Math.max(labor.first, fromT ?? labor.first) : 0;
  const to = labor ? Math.min(labor.last, toT ?? labor.last) : 0;
  const error = data.error || adjusted.error || (labor && from > to ? 'El trimestre "Desde" debe ser anterior a "Hasta".' : '');
  let series: ChartSeries[] = [];
  let labels: string[] = [];
  if (labor && !error && (kind === 'original' || adjusted.data)) {
    const quarters = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const pick = (m: Measure) => (kind === 'sa' ? adjusted.data?.get(m) : labor.data.get(current)?.get(m));
    // Desocupación en el eje derecho; actividad y empleo en el izquierdo.
    const axisOf = (m: Measure) => (m === 'tasa_de_desocupacion' ? 'right' as const : 'left' as const);
    const pct = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined || !b ? null : (a / b - 1) * 100);
    const make = (m: Measure, i: number, values: (number | null)[], unit: string): ChartSeries => ({ key: m, name: MEASURES[m], color: COLORS[i], axis: axisOf(m), unit, values });
    if (freq === 'q' || freq === 'q_pct' || freq === 'yoy_pct') {
      const lag = freq === 'q_pct' ? 1 : 4;
      labels = quarters.map(quarterLabel);
      series = RATES.map((m, i) => make(m, i, quarters.map(t => (freq === 'q' ? pick(m)?.get(t) ?? null : pct(pick(m)?.get(t), pick(m)?.get(t - lag)))), freq === 'q' ? '%' : 'variación %'));
    } else {
      // Años completos; para la variación anual se pide también el año anterior completo.
      const margin = freq === 'y_pct' ? 4 : 0;
      const means = RATES.map(m => (pick(m) ? annualMean(pick(m)!, from - margin, to) : new Map<number, number>()));
      const firstYear = Math.ceil(from / 4);
      const years = Array.from(new Set(means.flatMap(a => Array.from(a.keys())))).filter(y => y >= firstYear).sort((x, y) => x - y);
      labels = years.map(String);
      series = RATES.map((m, i) => make(m, i, years.map(y => (freq === 'y' ? means[i].get(y) ?? null : pct(means[i].get(y), means[i].get(y - 1)))), freq === 'y' ? '%' : 'variación %'));
      if (freq === 'y_pct') { const keep = years.map((_, j) => series.some(x => x.values[j] !== null)); labels = labels.filter((_, j) => keep[j]); series = series.map(x => ({ ...x, values: x.values.filter((_, j) => keep[j]) })); }
    }
  }
  const waiting = kind === 'sa' && !adjusted.data && !error;

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">TRABAJO E INGRESOS</div>
          <h3>{LABOR_RATES_VIEW.title}</h3>
          <p>Las tres tasas del mercado de trabajo (EPH) en un mismo gráfico, con o sin estacionalidad. La desocupación se lee en el eje derecho; actividad y empleo, en el izquierdo.</p>
        </div>
      </div>
      <div className="chart-card">
        {error && <div className="notice error">{error}</div>}
        {labor && (
          <div className="filters">
            <label className="dim">Área geográfica
              <select value={current} onChange={e => setArea(e.target.value)}>{labor.areas.map(a => <option key={a} value={a}>{a}</option>)}</select>
            </label>
            <label className="dim">Serie
              <select value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
                <option value="original">Índice original (tasa publicada)</option>
                <option value="sa">Índice sin estacionalidad (X-13)</option>
              </select>
            </label>
            <label className="dim">Frecuencia
              <select value={freq} onChange={e => setFreq(e.target.value as typeof freq)}>
                <option value="q">Trimestral (nivel)</option>
                <option value="y">Anual (promedio de los 4 trimestres)</option>
                <option value="q_pct">Variación trimestral % (vs. trimestre anterior)</option>
                <option value="yoy_pct">Variación anual % (vs. mismo trimestre del año anterior)</option>
                <option value="y_pct">Variación anual % (promedio anual vs. año anterior)</option>
              </select>
            </label>
            <Quarters labor={labor} label="Desde" value={from} onChange={setFrom} />
            <Quarters labor={labor} label="Hasta" value={to} onChange={setTo} />
          </div>
        )}
        {kind === 'sa' && adjusted.data && <div className="notice">Sin estacionalidad: X-13ARIMA-SEATS trimestral, con la configuración del Laboratorio y sin efecto calendario. Se estima sobre toda la serie disponible.</div>}
        {labels.length ? (
          <div className="many-series"><Chart name={`econsur-eph-tasas-${current.replace(/\W+/g, '-')}-${kind}-${freq}`} labels={labels} series={series} height={380} /></div>
        ) : !error && <div className="chart-empty">{data.loading || waiting ? (waiting ? 'Desestacionalizando con X-13…' : 'Cargando…') : 'No hay datos para ese período (en frecuencia anual hacen falta años completos).'}</div>}
      </div>
    </div>
  );
}

export function LaborAreas({ version }: { version: number }) {
  const data = useAsync(`labor:${version}`, signal => loadLabor(signal));
  const labor = data.data;
  const [measure, setMeasure] = useState<Measure>('tasa_de_desocupacion');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [fromT, setFrom] = useState<number | null>(null);
  const [toT, setTo] = useState<number | null>(null);
  const [barT, setBar] = useState<number | null>(null);

  const chosen = labor ? (picked ?? labor.areas.filter(a => /total/i.test(a)).concat(labor.areas.filter(a => !/total/i.test(a))).slice(0, 4)) : [];
  const from = labor ? Math.max(labor.first, fromT ?? labor.first) : 0;
  const to = labor ? Math.min(labor.last, toT ?? labor.last) : 0;
  const at = labor ? Math.min(labor.last, Math.max(labor.first, barT ?? labor.last)) : 0;
  const error = data.error || (labor && from > to ? 'El trimestre "Desde" debe ser anterior a "Hasta".' : '');
  const toggle = (a: string) => setPicked(p => { const list = p ?? chosen; return list.includes(a) ? list.filter(x => x !== a) : list.length >= 8 ? list : [...list, a]; });

  let series: ChartSeries[] = [];
  let labels: string[] = [];
  let bars: Bar[] = [];
  if (labor && !error) {
    const quarters = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    labels = quarters.map(quarterLabel);
    series = chosen.map((a, i) => ({ key: a, name: a, color: COLORS[i % COLORS.length], axis: 'left' as const, unit: '%', values: quarters.map(t => labor.data.get(a)?.get(measure)?.get(t) ?? null) }));
    bars = labor.areas.flatMap(a => { const v = labor.data.get(a)?.get(measure)?.get(at); return v === undefined ? [] : [{ label: a, value: v }]; }).sort((x, y) => y.value - x.value);
  }

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">TRABAJO E INGRESOS</div>
          <h3>{LABOR_AREAS_VIEW.title}</h3>
          <p>Compará una tasa de la EPH entre aglomerados y regiones: evolución en el tiempo y ranking de un trimestre.</p>
        </div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {labor && (
        <div className="chart-card">
          <div className="filters">
            <label className="dim">Indicador
              <select value={measure} onChange={e => setMeasure(e.target.value as Measure)}>{Object.entries(MEASURES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
            <Quarters labor={labor} label="Desde" value={from} onChange={setFrom} />
            <Quarters labor={labor} label="Hasta" value={to} onChange={setTo} />
          </div>
          <div className="emae-picks">
            <style>{'.emae-picks{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 12px;font-size:10px}.emae-picks .check{display:flex;align-items:center;gap:5px}.many-series .chart-series{max-height:104px;overflow-y:auto}'}</style>
            {labor.areas.map(a => (
              <label className="check" key={a}><input type="checkbox" checked={chosen.includes(a)} disabled={!chosen.includes(a) && chosen.length >= 8} onChange={() => toggle(a)} /> {a}</label>
            ))}
          </div>
          <small className="updated">Hasta 8 áreas a la vez.</small>
          {series.length ? <div className="many-series"><Chart name={`econsur-eph-areas-${measure}`} labels={labels} series={series} height={380} /></div> : <div className="chart-empty">Elegí al menos un área.</div>}
        </div>
      )}
      {labor && !error && (
        <div className="chart-card">
          <div className="filters">
            <Quarters labor={labor} label="Ranking del trimestre" value={at} onChange={setBar} />
          </div>
          {bars.length ? <BarChart name={`econsur-eph-ranking-${measure}-${at}`} bars={bars} caption={`${MEASURES[measure]} (%) · ${quarterLabel(at)}`} decimals={1} suffix="%" /> : <div className="chart-empty">Sin datos para ese trimestre.</div>}
        </div>
      )}
      {!labor && !error && <div className="chart-empty">Cargando…</div>}
    </div>
  );
}
