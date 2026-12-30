'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, FilePlus2, ImageDown } from 'lucide-react';
import { layoutBars, type Bar, type BarOptions } from '@/lib/draw-bars';
import { layoutPie } from '@/lib/draw-pie';
import { EXPORT_PALETTE, type Palette } from '@/lib/draw';
import { FORMATS, loadFonts, savePng, toPng } from '@/lib/png';
import { addToReport } from '@/lib/report';
import { downloadCsv, toCsv } from '@/lib/export';

type Props = Pick<BarOptions, 'bars' | 'caption' | 'decimals' | 'signed' | 'suffix'> & {
  /** Nombre del archivo exportado. */
  name: string;
  /** Torta en lugar de barras: cada valor es una porción. */
  pie?: boolean;
};

function readPalette(element: Element): Palette {
  const css = getComputedStyle(element);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return { bg: get('--surface'), text: get('--chart-text'), axis: get('--chart-axis'), grid: get('--chart-grid') };
}

export default function BarChart({ name, pie, ...data }: Props) {
  const layout = pie ? layoutPie : layoutBars;
  const [width, setWidth] = useState(0);
  const [theme, setTheme] = useState('');
  const [message, setMessage] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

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
    const options = { ...data, width, font: width < 520 ? 10 : 12, palette: readPalette(element) };
    const { height } = layout(element.getContext('2d')!, options);
    element.width = width * ratio;
    element.height = height * ratio;
    element.style.height = `${height}px`;
    // Cambiar el tamaño del canvas reinicia el contexto.
    const ctx = element.getContext('2d')!;
    ctx.scale(ratio, ratio);
    layout(ctx, options).draw();
  });

  // El alto del PNG se ajusta a la cantidad de barras, para que ninguna quede comprimida.
  const render = async (format: keyof typeof FORMATS) => {
    const { width: w, font } = FORMATS[format];
    await loadFonts(font);
    const target = document.createElement('canvas');
    const options = { ...data, width: w, font, palette: EXPORT_PALETTE };
    target.width = w;
    target.height = layout(target.getContext('2d')!, options).height;
    layout(target.getContext('2d')!, options).draw();
    return target;
  };
  const fields = ['categoria', 'valor', ...(data.bars.some(b => b.note) ? ['variacion_pct'] : []), 'detalle'];
  const rows = data.bars.map(b => ({ categoria: b.label, valor: b.value, variacion_pct: b.change ?? '', detalle: data.caption }));
  const attempt = async (task: () => Promise<void>) => {
    setMessage('');
    try { await task(); } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo exportar.'); }
  };
  const save = (format: keyof typeof FORMATS) => attempt(async () => savePng(name, await render(format)));
  const addReport = () => attempt(async () => addToReport({ name, title: data.caption, png: await toPng(await render('page')), csv: toCsv(fields, rows) }));

  return (
    <div className="chart">
      <div className="chart-toolbar">
        <span className="updated">{data.bars.length} {pie ? 'respuestas' : 'barras'}</span>
        <div className="export-actions">
          {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map(f => (
            <button key={f} className="download" onClick={() => save(f)}><ImageDown size={14} /> {FORMATS[f].label}</button>
          ))}
          <button className="download" onClick={() => downloadCsv(name, fields, rows)}><Download size={14} /> CSV</button>
          <button className="download" onClick={addReport}><FilePlus2 size={14} /> Agregar al informe</button>
        </div>
      </div>
      {message && <div className="notice error">{message}</div>}
      <div className="chart-box" ref={box}>
        <canvas ref={canvas} role="img" aria-label={`${pie ? 'Gráfico de torta' : 'Barras horizontales'}. ${data.caption}. ${data.bars.map(b => `${b.label}: ${b.value.toFixed(data.decimals ?? 1)}${b.note ? ` (${b.note})` : ''}`).join('; ')}`} style={{ width: '100%' }} />
      </div>
    </div>
  );
}
