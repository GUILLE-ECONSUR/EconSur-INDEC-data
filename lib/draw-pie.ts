// Gráfico de torta en canvas, con el mismo estilo que las barras. La pantalla y el PNG usan la misma función.
import { formatBar, type BarOptions } from './draw-bars';
import { SOURCE } from './draw';

export const PIE_COLORS = ['#257de0', '#d9661f', '#123c66', '#8c959f', '#2a9d8f', '#b0468c', '#c9a227', '#5b4db8'];

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = [];
  for (const word of text.split(/\s+/)) {
    const next = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && ctx.measureText(next).width <= max) out[out.length - 1] = next;
    else out.push(word);
  }
  return out;
}

export function layoutPie(ctx: CanvasRenderingContext2D, o: BarOptions) {
  const { width, font, palette, bars } = o;
  const setFont = (weight = 400, size = font) => { ctx.font = `${weight} ${size}px "DM Sans", Arial, sans-serif`; };
  const margin = font;
  setFont();
  // En pantallas angostas la leyenda va debajo de la torta.
  const stacked = width < font * 42;
  const radius = Math.min(font * 9, stacked ? (width - margin * 2) / 2 : width * 0.22);
  const legendX = stacked ? margin : margin + radius * 2 + font * 2.5;
  const textWidth = width - margin - legendX - font * 1.6;
  const entries = bars.map(b => wrap(ctx, `${b.label}: ${formatBar(b.value, o)}`, textWidth));
  const lineHeight = font * 1.35;
  const legendHeight = entries.reduce((h, lines) => h + lines.length * lineHeight + font * 0.6, 0);
  const legendTop = stacked ? margin + radius * 2 + font * 1.5 : margin + Math.max(0, radius - legendHeight / 2);
  const centerX = stacked ? width / 2 : margin + radius;
  const centerY = margin + (stacked ? radius : Math.max(radius, legendHeight / 2));
  const captionLines = wrap(ctx, o.caption, width - margin * 2);
  const captionTop = Math.max(centerY + radius, legendTop + legendHeight) + font * 1.8;
  const height = Math.ceil(captionTop + captionLines.length * lineHeight + font * 1.9 + margin);

  const draw = () => {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);
    const sum = bars.reduce((a, b) => a + Math.max(0, b.value), 0);
    let angle = -Math.PI / 2;
    bars.forEach((b, i) => {
      const slice = (Math.max(0, b.value) / (sum || 1)) * Math.PI * 2;
      if (!slice) return;
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.arc(centerX, centerY, radius, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = PIE_COLORS[i % PIE_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = palette.bg;
      ctx.lineWidth = font / 8;
      ctx.stroke();
      angle += slice;
    });
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    let y = legendTop;
    entries.forEach((lines, i) => {
      ctx.fillStyle = PIE_COLORS[i % PIE_COLORS.length];
      ctx.fillRect(legendX, y + lineHeight / 2 - font * 0.45, font * 0.9, font * 0.9);
      ctx.fillStyle = palette.text;
      setFont();
      lines.forEach((text, k) => ctx.fillText(text, legendX + font * 1.6, y + lineHeight / 2 + k * lineHeight));
      y += lines.length * lineHeight + font * 0.6;
    });
    ctx.fillStyle = palette.text;
    setFont();
    captionLines.forEach((text, i) => ctx.fillText(text, margin, captionTop + i * lineHeight));
    ctx.textAlign = 'right';
    setFont(400, font * 0.9);
    ctx.fillText(SOURCE, width - margin, height - margin * 0.9);
  };
  return { height, draw };
}
