'use client';
import { useUrlState } from '@/lib/url-state';
import BarChart from './BarChart';
import PeriodRange, { rangeError, resolveRange } from './PeriodRange';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { loadEmae } from '@/lib/emae';
import { fmt } from '@/lib/series';
import type { Bar } from '@/lib/draw-bars';

export default function EmaeSectors({ version }: { version: number }) {
  const [metric, setMetric] = useUrlState<'variation' | 'contribution'>('emx.metric', 'variation');
  const [fromText, setFrom] = useUrlState('emx.fromText', '');
  const [toText, setTo] = useUrlState('emx.toText', '');
  const [mode, setMode] = useUrlState<B.Mode>('emx.mode', 'yoy');

  const emae = useAsync(`emae-sectors:${version}`, signal => loadEmae(signal));
  const range = !emae.data ? undefined : resolveRange(emae.data.last, fromText, toText, mode);
  const invalid = range ? rangeError(range) : '';

  let bars: Bar[] = [];
  let missing: string[] = [];
  let general: number | null = null;
  if (range && emae.data && !invalid) {
    const { sectors, total } = emae.data;
    general = B.variation(total, range.from, range.to, range.mode);
    const found: Bar[] = [];
    for (const s of B.EMAE_SECTORS) {
      const values = sectors.get(s.code);
      const value = !values ? null : metric === 'variation'
        ? B.variation(values, range.from, range.to, range.mode)
        : B.contribution(values, total, s.weight, range.from, range.to, range.mode);
      if (value === null) missing.push(s.name);
      else found.push({ label: `${s.code}. ${s.name}`, value });
    }
    found.sort((a, b) => b.value - a.value);
    if (found.length && general !== null) {
      if (metric === 'contribution') {
        // Lo que no explican los sectores: impuestos netos de subsidios y diferencias de cálculo.
        found.push({ label: 'Resto: impuestos netos de subsidios y ajustes', value: general - found.reduce((n, b) => n + b.value, 0), kind: 'rest' });
      }
      found.push({ label: 'EMAE nivel general', value: general, kind: 'total' });
    }
    bars = found;
  }

  const error = emae.error;
  const caption = !range ? '' : `${metric === 'variation' ? 'Variación acumulada (%)' : 'Aporte a la variación del EMAE (puntos porcentuales)'} · EMAE por sector, serie original · ${B.rangeLabel(range.from, range.to)}${range.mode === 'yoy' ? ` vs. ${B.rangeLabel(range.from - 12, range.to - 12)}` : ' (punta a punta)'}`;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div><strong>Sectores del EMAE</strong><small>Barras horizontales para el período que elijas</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {range && (
        <div className="filters">
          <label className="dim">Graficar
            <select value={metric} onChange={e => setMetric(e.target.value as typeof metric)}>
              <option value="variation">Variación acumulada %</option>
              <option value="contribution">Aporte de cada sector al EMAE (p.p.)</option>
            </select>
          </label>
          <PeriodRange range={range} onFrom={setFrom} onTo={setTo} onMode={setMode} />
        </div>
      )}
      {invalid && <div className="notice error">{invalid}</div>}
      {range?.mode === 'ends' && !invalid && <div className="notice">Punta a punta compara dos meses de la serie original: incluye el efecto estacional.</div>}
      {missing.length > 0 && emae.data && <div className="notice">Sin datos completos para el período: {missing.join(', ')}.</div>}
      {bars.length && general !== null && range && !invalid ? (
        <>
          <BarChart name={`econsur-emae-${metric === 'variation' ? 'sectores' : 'aportes'}-${B.periodOf(range.from)}-${B.periodOf(range.to)}`} bars={bars} caption={caption} signed decimals={metric === 'variation' ? 1 : 2} suffix={metric === 'variation' ? '%' : ' p.p.'} />
          {metric === 'contribution' && <p className="catalog-note">Cálculo propio: ponderación del sector × variación de su índice ÷ índice general del período base. Ponderaciones 2004 de la metodología EMAE de INDEC ({B.EMAE_SECTORS.map(s => `${s.code} ${fmt(s.weight)}%`).join(', ')}; el 15,7% restante no está en los sectores A–O: impuestos netos de subsidios y servicio doméstico, 0,6%). Puede diferir levemente de la incidencia publicada en los informes.</p>}
        </>
      ) : !invalid && !error && <div className="chart-empty">{emae.loading ? 'Calculando…' : 'No hay datos completos para ese período.'}</div>}
    </div>
  );
}
