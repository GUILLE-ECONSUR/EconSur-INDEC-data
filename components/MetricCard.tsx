'use client';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';
import { Activity } from 'lucide-react';
import { useAsync } from '@/lib/hooks';
import { byId, fmt, loadOptions, loadSeries, periodLabel, resolveSelection, type Preferences } from '@/lib/series';

export type Card = { dataset: string; title: string; measure?: string; prefs?: Preferences; detail: string; unit: string; color: string };

export const cards: Card[] = [
  { dataset: 'ipc', title: 'Inflación mensual (IPC)', prefs: { tipo_de_indicador: [/^v_m$/] }, detail: 'Nacional · nivel general', unit: '%', color: '#3478c8' },
  { dataset: 'emae', title: 'EMAE desestacionalizado', prefs: { tipo_de_indicador: [/^indice/], tipo_de_indicador_descripcion: [/^indice.*desestacionalizada/] }, detail: 'Índice base 2004=100', unit: '', color: '#159b80' },
  { dataset: 'pobreza', title: 'Pobreza (personas)', measure: 'tasa_pobreza_personas', detail: '31 aglomerados', unit: '%', color: '#c4586a' },
  { dataset: 'mercado-trabajo', title: 'Desocupación', measure: 'tasa_de_desocupacion', detail: '31 aglomerados', unit: '%', color: '#8b6bd6' },
  { dataset: 'salarios', title: 'Índice de salarios', detail: 'Nivel general', unit: '', color: '#d18a3b' },
  { dataset: 'exportaciones', title: 'Exportaciones totales', detail: 'USD FOB', unit: '', color: '#648b45' }
];

const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });

export default function MetricCard({ card, version }: { card: Card; version: number }) {
  const ds = byId(card.dataset);
  const measure = ds.measures.find(m => m.field === card.measure) ?? ds.measures[0];
  const { data, error, loading } = useAsync(`card:${card.dataset}:${version}`, async signal => {
    const options = await loadOptions({ ...ds, aggregate: false, dims: ds.aggregate ? [] : ds.dims }, signal);
    const { selection } = resolveSelection({ ...ds, aggregate: false }, options, {}, card.prefs);
    return loadSeries(ds, selection, measure, signal);
  });
  const points = (data?.points ?? []).filter(p => p.value !== null).slice(-24);
  const last = points[points.length - 1];
  return (
    <article className="metric-card">
      <div className="metric-top"><span>{card.title}</span><span className="metric-icon"><Activity size={17} /></span></div>
      <div className="metric-value">{loading ? '…' : last ? `${Math.abs(last.value!) >= 1e6 ? compact.format(last.value!) : fmt(last.value)}${card.unit}` : '—'}</div>
      <div className="metric-bottom">
        <span title={error}>{error ? 'No se pudo consultar' : last ? `${periodLabel(last.period)} · ${card.detail}${data?.duplicated ? ' · revisar serie' : ''}` : loading ? 'Consultando…' : 'Sin datos'}</span>
        <div className="spark">
          {points.length > 1 && (
            <ResponsiveContainer width="100%" height={34}>
              <AreaChart data={points}><YAxis hide domain={['dataMin', 'dataMax']} /><Area type="monotone" dataKey="value" stroke={card.color} strokeWidth={2} fill={card.color} fillOpacity={0.1} isAnimationActive={false} /></AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </article>
  );
}
