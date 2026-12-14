// Barras horizontales en canvas. La pantalla y el PNG usan la misma función.
import { niceScale } from './chart';
import { SOURCE, type Palette } from './draw';

export type Bar = {
  label: string; value: number; kind?: 'total' | 'rest';
  /** Texto que acompaña al valor, p. ej. la variación contra el período anterior. */
  note?: string;
  /** Esa variación, para la descarga en CSV. */
  change?: number | null;
};
export type BarOptions = {
  width: number; font: number; palette: Palette; bars: Bar[];
  /** Unidad, período y filtros; se escribe bajo el eje de valores. */
  caption: string;
  decimals?: number; signed?: boolean; suffix?: string;
};

export const BAR_COLORS = { positive: '#257de0', negative: '#d9661f', total: '#123c66', rest: '#8c959f' };

export const formatBar = (v: number, o: Pick<BarOptions, 'decimals' | 'signed' | 'suffix'>) => {
  const d = o.decimals ?? 1;
  // Evita "-0,0".
  const n = Math.abs(v) < 0.5 / 10 ** d ? 0 : v;
  const text = new Intl.NumberFormat('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
  return `${o.signed && n > 0 ? '+' : ''}${text}${o.suffix ?? ''}`;
};

/** Parte un texto en renglones que entren en `max`; recorta con "…" lo que sobre. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number) {
  const out: string[] = [];
  let line = '';
  const words = text.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= max || !line) { line = next; continue; }
    out.push(line);
    line = words[i];
    if (out.length === lines - 1) { line = words.slice(i).join(' '); break; }
  }
  out.push(line);
  return out.map(l => {
    if (ctx.measureText(l).width <= max) return l;
    while (l.length > 1 && ctx.measureText(`${l}…`).width > max) l = l.slice(0, -1);
    return `${l.trimEnd()}…`;
  });
}

/** Calcula la disposición y devuelve el alto necesario y la función que dibuja. */
export function layoutBars(ctx: CanvasRenderingContext2D, o: BarOptions) {
  const { width, font, palette, bars } = o;
  const unit = font / 11;
  const setFont = (weight = 400, size = font) => { ctx.font = `${weight} ${size}px "DM Sans", Arial, sans-serif`; };
  const margin = font;
  const valueWidth = Math.max(0, ...bars.map(b => {
    setFont(600);
    const value = ctx.measureText(formatBar(b.value, o)).width;
    setFont();
    return value + (b.note ? ctx.measureText(b.note).width + font * 0.6 : 0);
  })) + font * 0.7;
  setFont();
  const labelWidth = Math.min(width * 0.42, Math.max(0, ...bars.map(b => ctx.measureText(b.label).width)) + font * 0.2);
  const rows = bars.map(b => { setFont(b.kind === 'total' ? 600 : 400); return wrap(ctx, b.label, labelWidth, 3); });
  setFont();
  const heights = rows.map(r => font * Math.max(1.9, r.length * 1.15 + 0.35));
  const captionLines = wrap(ctx, o.caption, width - margin * 2, 3);
  const top = margin;
  const bottom = top + heights.reduce((a, b) => a + b, 0);
  const captionTop = bottom + font * 2.5;
  const height = Math.ceil(captionTop + captionLines.length * font * 1.35 + font * 1.9 + margin);

  const low = Math.min(0, ...bars.map(b => b.value));
  const high = Math.max(0, ...bars.map(b => b.value));
  const left = margin + labelWidth + font * 0.7;
  const right = width - margin;
  const scale = niceScale(low, high === low ? low + 1 : high, width < 700 * unit ? 4 : 5);
  // Espacio extra a los lados para los valores escritos en la punta de cada barra.
  const x0 = left + (low < 0 ? valueWidth : 0);
  const x1 = right - (high > 0 ? valueWidth : font);
  const xOf = (v: number) => x0 + ((v - scale.min) / (scale.max - scale.min)) * (x1 - x0);
  const tick = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

  const draw = () => {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = 'middle';
    const line = (ax: number, ay: number, bx: number, by: number, color: string, w: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    };
    setFont();
    ctx.textAlign = 'center';
    let lastEdge = -Infinity;
    for (const t of scale.ticks) {
      line(xOf(t), top, xOf(t), bottom, palette.grid, unit);
      line(xOf(t), bottom, xOf(t), bottom + font * 0.35, palette.axis, unit * 1.2);
      const text = tick.format(t);
      const half = ctx.measureText(text).width / 2;
      if (xOf(t) - half < lastEdge + font * 0.6) continue;
      ctx.fillStyle = palette.text;
      ctx.fillText(text, xOf(t), bottom + font * 1.15);
      lastEdge = xOf(t) + half;
    }

    let y = top;
    bars.forEach((b, i) => {
      const h = heights[i];
      const middle = y + h / 2;
      const thick = Math.min(h * 0.72, font * 1.55);
      const a = xOf(0);
      const z = xOf(b.value);
      ctx.fillStyle = b.kind === 'total' ? BAR_COLORS.total : b.kind === 'rest' ? BAR_COLORS.rest : b.value < 0 ? BAR_COLORS.negative : BAR_COLORS.positive;
      // En tema oscuro el azul del total se confunde con el fondo.
      if (b.kind === 'total' && palette.bg.toLowerCase() !== '#ffffff') ctx.fillStyle = palette.axis;
      ctx.fillRect(Math.min(a, z), middle - thick / 2, Math.abs(z - a), thick);
      ctx.fillStyle = palette.text;
      setFont(b.kind === 'total' ? 600 : 400);
      ctx.textAlign = 'right';
      rows[i].forEach((text, k) => ctx.fillText(text, left - font * 0.7, middle + (k - (rows[i].length - 1) / 2) * font * 1.15));
      setFont(600);
      ctx.textAlign = b.value < 0 ? 'right' : 'left';
      const value = formatBar(b.value, o);
      const at = z + (b.value < 0 ? -1 : 1) * font * 0.35;
      ctx.fillText(value, at, middle);
      // La nota acompaña a barras positivas (los montos de comercio nunca son negativos).
      if (b.note && b.value >= 0) {
        const offset = ctx.measureText(value).width + font * 0.6;
        setFont();
        ctx.fillText(b.note, at + offset, middle);
      }
      y += h;
    });

    // Ejes en color pleno: línea de cero y eje de valores.
    line(xOf(0), top, xOf(0), bottom, palette.axis, unit * 1.2);
    line(left, bottom, right, bottom, palette.axis, unit * 1.2);
    ctx.fillStyle = palette.text;
    setFont();
    ctx.textAlign = 'left';
    captionLines.forEach((text, i) => ctx.fillText(text, margin, captionTop + i * font * 1.35));
    ctx.textAlign = 'right';
    setFont(400, font * 0.9);
    ctx.fillText(SOURCE, width - margin, height - margin * 0.9);
  };
  return { height, draw };
}
