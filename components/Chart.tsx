'use client';
import { useEffect, useRef, useState } from 'react';
import { FilePlus2, ImageDown } from 'lucide-react';
import { buildModel, CHART_TYPES, type ChartSeries, type ChartStyle, type ChartType } from '@/lib/chart';
import { drawChart, formatValue, type Palette } from '@/lib/draw';
import { exportPng, FORMATS, renderChart, toPng } from '@/lib/png';
import { addToReport } from '@/lib/report';
import { toCsv } from '@/lib/export';

type Props = {
  series: ChartSeries[];
  labels: string[];
  /** Nombre del archivo exportado. */
  name: string;
  height?: number;
  connect?: boolean;
  alignAxes?: boolean;
  /** El eje horizontal son nombres, no fechas: no se saltea ninguno. */
  categorical?: boolean;
  styles?: Record<string, ChartStyle>;
  onStyle?: (key: string, style: ChartStyle) => void;
};

const PLAIN: ChartStyle = { type: 'line', label: false };

function readPalette(element: Element): Palette {
  const css = getComputedStyle(element);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return { bg: get('--surface'), text: get('--chart-text'), axis: get('--chart-axis'), grid: get('--chart-grid') };
}

export default function Chart({ series, labels, name, height = 360, connect, alignAxes, categorical, styles, onStyle }: Props) {
  const [own, setOwn] = useState<Record<string, ChartStyle>>({});
  const [width, setWidth] = useState(0);
  const [theme, setTheme] = useState('');
  const [hover, setHover] = useState(-1);
  const [message, setMessage] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const geometry = useRef<{ indexAt: (x: number) => number } | null>(null);

  const current = Object.fromEntries(series.map(s => [s.key, (styles ?? own)[s.key] ?? PLAIN]));
  const change = (key: string, patch: Partial<ChartStyle>) => {
    const next = { ...current[key], ...patch };
    if (onStyle) onStyle(key, next);
    else setOwn(o => ({ ...o, [key]: next }));
  };
  const model = buildModel(series, current, { align: alignAxes });
  const narrow = width < 520;

  useEffect(() => {
    const resize = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    resize.observe(box.current!);
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme ?? ''));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    document.fonts?.ready.then(() => setTheme(t => `${t} `));
    return () => { resize.disconnect(); observer.disconnect(); };
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !width) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = width * ratio;
    element.height = height * ratio;
    const ctx = element.getContext('2d')!;
    ctx.scale(ratio, ratio);
    geometry.current = drawChart(ctx, { width, height, font: narrow ? 10 : 12, palette: readPalette(element), labels, model, connect, hover, categorical });
  });

  const save = async (format: keyof typeof FORMATS) => {
    setMessage('');
    try {
      await exportPng(name, format, { labels, model, connect, categorical });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo exportar.');
    }
  };

  const addReport = async () => {
    setMessage('');
    try {
      const png = await toPng(await renderChart('page', { labels, model, connect, categorical }));
      const fields = ['periodo', ...series.map(s => s.name)];
      const csv = toCsv(fields, labels.map((l, i) => Object.fromEntries([['periodo', l], ...series.map(s => [s.name, s.values[i]])])));
      const title = `${series.map(s => s.name).slice(0, 3).join(', ')}${series.length > 3 ? '…' : ''}`;
      addToReport({ name, title: `${title} (${labels[0]} a ${labels.at(-1)})`, png, csv });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'No se pudo agregar al informe.');
    }
  };

  return (
    <div className="chart">
      <div className="chart-toolbar">
        <div className="chart-series">
          {series.map(s => (
            <div className="chart-series-item" key={s.key}>
              <i className="swatch" style={{ background: s.color }} />
              <span title={s.name}>{s.name}</span>
              <select aria-label={`Tipo de gráfico de ${s.name}`} value={current[s.key].type} onChange={e => change(s.key, { type: e.target.value as ChartType })}>
                {Object.entries(CHART_TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={current[s.key].label} onChange={e => change(s.key, { label: e.target.checked })} /> Etiqueta</label>
            </div>
          ))}
        </div>
        <div className="export-actions">
          {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map(f => (
            <button key={f} className="download" onClick={() => save(f)}><ImageDown size={14} /> {FORMATS[f].label}</button>
          ))}
          <button className="download" onClick={addReport}><FilePlus2 size={14} /> Agregar al informe</button>
        </div>
      </div>
      {model.warnings.map(w => <div className="notice" key={w}>{w}</div>)}
      {message && <div className="notice error">{message}</div>}
      <div className="chart-box" ref={box}>
        <canvas ref={canvas} role="img" aria-label={`Gráfico de ${series.map(s => s.name).join(', ')}`} style={{ width: '100%', height }}
          onPointerMove={e => setHover(geometry.current?.indexAt(e.clientX - e.currentTarget.getBoundingClientRect().left) ?? -1)}
          onPointerLeave={() => setHover(-1)} />
        {hover >= 0 && hover < labels.length && (
          <div className="chart-tooltip" style={hover > labels.length / 2 ? { left: 70 } : { right: 70 }}>
            <b>{labels[hover]}</b>
            {model.items.map(i => (
              <div key={i.key}><i className="swatch" style={{ background: i.color }} />{i.name}: <strong>{i.values[hover] === null ? '—' : formatValue(i.values[hover]!)}</strong>
                {(i.type === 'areaPercent' || i.type === 'barPercent') && i.shown[hover] !== null ? ` (${formatValue(i.shown[hover]!)}%)` : ''}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
