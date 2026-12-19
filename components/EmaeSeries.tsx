'use client';
import { useState } from 'react';
import Chart from './Chart';
import { useAsync } from '@/lib/hooks';
import * as B from '@/lib/breakdown';
import { loadEmae, sectorColor, TOTAL_COLOR } from '@/lib/emae';
import { rebaseAt } from '@/lib/emae';
import type { ChartSeries } from '@/lib/chart';

const TOTAL = 'total';
const DEFAULT = [TOTAL, 'D', 'G', 'A'];

export default function EmaeSeries({ version }: { version: number }) {
  const data = useAsync(`emae-series:${version}`, signal => loadEmae(signal));
  const [picked, setPicked] = useState<string[]>(DEFAULT);
  const [fromText, setFrom] = useState('');
  const [toText, setTo] = useState('');
  const [fixBase, setFixBase] = useState(false);
  const [baseText, setBase] = useState('');

  const all = [{ key: TOTAL, name: 'EMAE · Nivel general' }, ...B.EMAE_SECTORS.map(s => ({ key: s.code, name: `${s.code}. ${s.name}` }))];
  const d = data.data;
  const to = d ? (toText ? B.monthIndex(toText) : d.last) : 0;
  const from = d ? (fromText ? B.monthIndex(fromText) : Math.max(d.first, to - 119)) : 0;
  const base = baseText ? B.monthIndex(baseText) : from;
  const error = data.error || (d && from > to ? 'La fecha "Desde" debe ser anterior a "Hasta".' : '')
    || (d && fixBase && (base < from || base > to) ? 'La fecha base debe estar dentro del período graficado.' : '');

  let series: ChartSeries[] = [];
  let labels: string[] = [];
  if (d && !error) {
    const months = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    labels = months.map(t => `${B.periodOf(t).slice(4)}/${B.periodOf(t).slice(0, 4)}`);
    series = all.filter(a => picked.includes(a.key)).map(a => {
      const values = a.key === TOTAL ? d.total : d.sectors.get(a.key);
      const at = values ? (fixBase ? rebaseAt(values, base) : (t: number) => values.get(t) ?? null) : () => null;
      return { key: a.key, name: a.name, color: a.key === TOTAL ? TOTAL_COLOR : sectorColor(a.key), axis: 'left' as const, unit: fixBase ? `base 100 = ${labelOf(base)}` : 'índice (2004 = 100)', values: months.map(at) };
    });
  }
  const toggle = (key: string) => setPicked(p => (p.includes(key) ? p.filter(k => k !== key) : [...p, key]));

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div><strong>Series del EMAE por sector</strong><small>Serie original · todos los sectores y el nivel general (sin impuestos netos de subsidios)</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="filters">
        <button className="download" onClick={() => setPicked(all.map(a => a.key))}>Todas</button>
        <button className="download" onClick={() => setPicked([TOTAL])}>Solo nivel general</button>
        <button className="download" onClick={() => setPicked([])}>Ninguna</button>
      </div>
      <div className="emae-picks">
        {all.map(a => (
          <label className="check" key={a.key}>
            <input type="checkbox" checked={picked.includes(a.key)} onChange={() => toggle(a.key)} />
            <i className="swatch" style={{ background: a.key === TOTAL ? TOTAL_COLOR : sectorColor(a.key) }} /> {a.name}
          </label>
        ))}
      </div>
      {d && (
        <div className="filters">
          <label className="dim">Desde<input type="month" className="date-input" value={B.toInput(B.periodOf(from))} min={B.toInput(B.periodOf(d.first))} max={B.toInput(B.periodOf(to))} onChange={e => setFrom(B.fromInput(e.target.value))} /></label>
          <label className="dim">Hasta<input type="month" className="date-input" value={B.toInput(B.periodOf(to))} min={B.toInput(B.periodOf(d.first))} max={B.toInput(B.periodOf(d.last))} onChange={e => setTo(B.fromInput(e.target.value))} /></label>
          <label className="check"><input type="checkbox" checked={fixBase} onChange={e => { setFixBase(e.target.checked); if (!e.target.checked) setBase(''); }} /> Fijar base 100</label>
          {fixBase && <label className="dim">Mes base<input type="month" className="date-input" value={B.toInput(B.periodOf(base))} onChange={e => setBase(B.fromInput(e.target.value))} /></label>}
        </div>
      )}
      <style>{'.emae-picks{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 12px;font-size:10px}.emae-picks .check{display:flex;align-items:center;gap:5px}.many-series .chart-series{max-height:104px;overflow-y:auto}'}</style>
      {series.length ? (
        <div className="many-series"><Chart name={`econsur-emae-sectores-series${fixBase ? '-base100' : ''}`} labels={labels} series={series} height={380} /></div>
      ) : <div className="chart-empty">{data.loading ? 'Cargando series del EMAE…' : error ? '' : 'Elegí al menos una serie.'}</div>}
    </div>
  );
}
const labelOf = (t: number) => `${B.periodOf(t).slice(4)}/${B.periodOf(t).slice(0, 4)}`;
