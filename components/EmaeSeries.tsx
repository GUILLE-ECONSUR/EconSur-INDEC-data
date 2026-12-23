'use client';
import { useUrlState } from '@/lib/url-state';
import Chart from './Chart';
import { useAsync } from '@/lib/hooks';
import * as B from '@/lib/breakdown';
import { isLevel, KINDS, loadEmae, loadSeasonal, needsSeasonal, rebaseAt, sectorColor, TOTAL_COLOR, transformAt, type Kind } from '@/lib/emae';
import type { ChartSeries } from '@/lib/chart';

const TOTAL = 'total';
const DEFAULT = [TOTAL, 'D', 'G', 'A'];
const labelOf = (t: number) => `${B.periodOf(t).slice(4)}/${B.periodOf(t).slice(0, 4)}`;

export default function EmaeSeries({ version }: { version: number }) {
  const data = useAsync(`emae-series:${version}`, signal => loadEmae(signal));
  const [picked, setPicked] = useUrlState<string[]>('ems.picked', DEFAULT);
  const [fromText, setFrom] = useUrlState('ems.fromText', '');
  const [toText, setTo] = useUrlState('ems.toText', '');
  const [fixBase, setFixBase] = useUrlState('ems.fixBase', false);
  const [baseText, setBase] = useUrlState('ems.baseText', '');
  const [kind, setKind] = useUrlState<Kind>('ems.kind', 'original');
  const [window, setWindow] = useUrlState('ems.window', 3);

  const d = data.data;
  const seasonal = useAsync(d && needsSeasonal(kind) ? `emae-sa:${version}:${d.last}` : '', signal => loadSeasonal(d!, signal));
  const s = seasonal.data;

  const all = [{ key: TOTAL, name: 'EMAE · Nivel general' }, ...B.EMAE_SECTORS.map(x => ({ key: x.code, name: `${x.code}. ${x.name}` }))];
  const level = isLevel(kind);
  const to = d ? (toText ? B.monthIndex(toText) : d.last) : 0;
  const from = d ? (fromText ? B.monthIndex(fromText) : Math.max(d.first, to - 119)) : 0;
  const base = baseText ? B.monthIndex(baseText) : from;
  const useBase = fixBase && level;
  const error = data.error || seasonal.error || (d && from > to ? 'La fecha "Desde" debe ser anterior a "Hasta".' : '')
    || (d && useBase && (base < from || base > to) ? 'La fecha base debe estar dentro del período graficado.' : '');

  const store = kind === 'tc' ? s?.tc : s?.sa;
  let series: ChartSeries[] = [];
  let labels: string[] = [];
  if (d && !error && (!needsSeasonal(kind) || s)) {
    const months = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    labels = months.map(labelOf);
    series = all.filter(a => picked.includes(a.key)).map(a => {
      const values = kind === 'original' ? (a.key === TOTAL ? d.total : d.sectors.get(a.key)) : store?.get(a.key);
      const unit = !level ? '%' : useBase ? `base 100 = ${labelOf(base)}` : 'índice (2004 = 100)';
      const at = !values ? () => null : useBase ? rebaseAt(values, base) : (t: number) => transformAt(values, kind, t, window);
      return { key: a.key, name: a.name, color: a.key === TOTAL ? TOTAL_COLOR : sectorColor(a.key), axis: 'left' as const, unit, values: months.map(at) };
    });
  }
  const toggle = (key: string) => setPicked(p => (p.includes(key) ? p.filter(k => k !== key) : [...p, key]));
  const x13 = s ? Array.from(s.source.values()).filter(v => v === 'X-13').length : 0;
  const waiting = needsSeasonal(kind) && !s && !error;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div><strong>Series del EMAE por sector</strong><small>Todos los sectores y el nivel general (sin impuestos netos de subsidios)</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="filters">
        <label className="dim">Serie
          <select value={kind} onChange={e => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
        {kind === 'sa_avg' && (
          <label className="dim">Largo del período
            <select value={window} onChange={e => setWindow(Number(e.target.value))}>
              {[2, 3, 4, 6, 12].map(n => <option key={n} value={n}>{n} meses vs. {n} meses anteriores</option>)}
            </select>
          </label>
        )}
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
          <label className="check"><input type="checkbox" checked={fixBase && level} disabled={!level} onChange={e => { setFixBase(e.target.checked); if (!e.target.checked) setBase(''); }} /> Fijar base 100</label>
          {useBase && <label className="dim">Mes base<input type="month" className="date-input" value={B.toInput(B.periodOf(base))} onChange={e => setBase(B.fromInput(e.target.value))} /></label>}
        </div>
      )}
      {!level && <div className="notice">Las variaciones se expresan en %: no admiten base 100.</div>}
      {s && needsSeasonal(kind) && <div className="notice">
        {x13 ? `${x13} de ${s.source.size} series se desestacionalizaron en la app con X-13ARIMA-SEATS (configuración del Laboratorio); el resto viene publicado por INDEC.` : 'Series desestacionalizadas publicadas por INDEC.'}
        {s.failed.length > 0 && <span>No se pudo desestacionalizar: {s.failed.join('; ')}</span>}
      </div>}
      <style>{'.emae-picks{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 12px;font-size:11px}.emae-picks .check{display:flex;align-items:center;gap:5px}.many-series .chart-series{max-height:104px;overflow-y:auto}'}</style>
      {series.length ? (
        <div className="many-series"><Chart name={`econsur-emae-sectores-${kind}${useBase ? '-base100' : ''}`} labels={labels} series={series} height={380} /></div>
      ) : <div className="chart-empty">{data.loading || waiting ? (waiting ? 'Desestacionalizando series con X-13… puede demorar unos segundos' : 'Cargando series del EMAE…') : error ? '' : 'Elegí al menos una serie.'}</div>}
    </div>
  );
}
