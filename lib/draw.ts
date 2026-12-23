// Dibujo en canvas. La pantalla y el PNG usan la misma función.
import { isArea, isBar, labelPoints, type Axis, type Item, type LabelPoint, type Model } from './chart';

export type Palette = { bg: string; text: string; axis: string; grid: string };
/** Paleta fija de exportación: fondo claro y ejes negro 100 %. */
export const EXPORT_PALETTE: Palette = { bg: '#ffffff', text: '#000000', axis: '#000000', grid: '#d9d9d9' };
export const SOURCE = 'Fuente: EconSur en base a INDEC';

export type DrawOptions = { width: number; height: number; font: number; palette: Palette; labels: string[]; model: Model; connect?: boolean; hover?: number; categorical?: boolean };

const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });
export const formatValue = (v: number) => (Math.abs(v) >= 1e6 ? compact.format(v) : number.format(v));
const formatTick = (v: number) => (Math.abs(v) >= 1e4 ? compact.format(v) : number.format(v));
const PREFIX = { last: 'Últ.', max: 'Máx.', min: 'Mín.' };

export function drawChart(ctx: CanvasRenderingContext2D, o: DrawOptions) {
  const { width, height, font, palette, labels, model } = o;
  const { items, axes } = model;
  const unit = font / 11; // grosor de trazos proporcional a la tipografía
  const setFont = (size = font, weight = 400) => { ctx.font = `${weight} ${size}px "DM Sans", Arial, sans-serif`; };

  ctx.setLineDash([]);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);
  setFont();
  ctx.textBaseline = 'middle';

  // Leyenda, con salto de línea.
  const swatch = font * 1.9;
  const rows: { item: Item; x: number; row: number }[] = [];
  let x = 0;
  let row = 0;
  const dual = !!axes.left && !!axes.right;
  const legendName = (i: Item) => `${i.name}${dual ? (i.axis === 'right' ? ' (eje der.)' : ' (eje izq.)') : ''}`;
  const fit = (text: string, max: number) => {
    if (ctx.measureText(text).width <= max) return text;
    while (text.length > 4 && ctx.measureText(`${text}…`).width > max) text = text.slice(0, -1);
    return `${text}…`;
  };
  const margin = font;
  for (const item of items) {
    const w = Math.min(swatch + ctx.measureText(legendName(item)).width + font * 1.6, width - margin * 2);
    if (x && x + w > width - margin * 2) { x = 0; row++; }
    rows.push({ item, x, row });
    x += w;
  }
  const lineHeight = font * 1.55;
  const legendHeight = (row + 1) * lineHeight;
  const sourceHeight = font * 1.6;

  // Márgenes según el ancho de los valores de cada eje.
  const axisWidth = (a: Axis) => (axes[a] ? Math.max(...axes[a]!.ticks.map(t => ctx.measureText(formatTick(t)).width)) + font * 1.1 : font);
  let left = margin + (axes.left ? axisWidth('left') : font);
  const right = width - margin - (axes.right ? axisWidth('right') : font);
  const top = margin + font * 1.8;
  const n = labels.length;
  // Nombres que no entran derechos se inclinan 45°: así se rotulan todos.
  const names = o.categorical ? labels.map(l => fit(l, font * 13)) : labels;
  const widest = Math.max(0, ...names.map(l => ctx.measureText(l).width));
  const tilted = !!o.categorical && widest > ((right - left) / Math.max(1, n)) * 0.95;
  const slant = Math.SQRT1_2;
  if (tilted) left = Math.max(left, margin + ctx.measureText(names[0]).width * slant - (right - left) / n / 2);
  const drop = tilted ? widest * slant : 0;
  const bottom = height - margin - sourceHeight - legendHeight - font * 2.2 - drop;
  const hasBars = items.some(i => isBar(i.type));
  const band = (right - left) / Math.max(1, hasBars ? n : n - 1);
  const xOf = (i: number) => (n === 1 ? (left + right) / 2 : left + (hasBars ? i + 0.5 : i) * band);
  const yOf = (v: number, a: Axis) => bottom - ((v - axes[a]!.min) / (axes[a]!.max - axes[a]!.min)) * (bottom - top);
  const clampY = (v: number, a: Axis) => Math.min(bottom, Math.max(top, yOf(v, a)));

  // Grilla y ejes.
  const gridAxis: Axis = axes.left ? 'left' : 'right';
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = unit;
  for (const t of axes[gridAxis]?.ticks ?? []) {
    ctx.beginPath(); ctx.moveTo(left, yOf(t, gridAxis)); ctx.lineTo(right, yOf(t, gridAxis)); ctx.stroke();
  }

  // Áreas.
  for (const item of items.filter(i => isArea(i.type))) {
    for (const run of runs(item.shown, o.connect)) {
      ctx.beginPath();
      run.forEach((i, k) => ctx[k ? 'lineTo' : 'moveTo'](xOf(i), clampY(item.to[i]!, item.axis)));
      [...run].reverse().forEach(i => ctx.lineTo(xOf(i), clampY(item.from[i]!, item.axis)));
      ctx.closePath();
      ctx.fillStyle = item.color;
      ctx.globalAlpha = item.type === 'area' ? 0.25 : 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Columnas: cada serie suelta o cada grupo apilado ocupa una posición.
  const slots = Array.from(new Set(items.filter(i => isBar(i.type)).map(i => i.group)));
  const slotWidth = (band * 0.8) / Math.max(1, slots.length);
  for (const item of items.filter(i => isBar(i.type))) {
    const offset = -band * 0.4 + slots.indexOf(item.group) * slotWidth;
    ctx.fillStyle = item.color;
    item.shown.forEach((v, i) => {
      if (v === null) return;
      const a = clampY(item.from[i]!, item.axis);
      const b = clampY(item.to[i]!, item.axis);
      ctx.fillRect(xOf(i) + offset, Math.min(a, b), Math.max(1, slotWidth * 0.92), Math.abs(a - b));
    });
  }

  // Líneas (incluye el borde de las áreas).
  for (const item of items.filter(i => !isBar(i.type))) {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = unit * 2;
    ctx.lineJoin = 'round';
    ctx.setLineDash(item.type === 'dashed' ? [unit * 7, unit * 4] : []);
    for (const run of runs(item.shown, o.connect)) {
      ctx.beginPath();
      run.forEach((i, k) => ctx[k ? 'lineTo' : 'moveTo'](xOf(i), yOf(item.to[i]!, item.axis)));
      ctx.stroke();
      if (run.length === 1) dot(ctx, xOf(run[0]), yOf(item.to[run[0]]!, item.axis), unit * 2.2, item.color);
    }
    ctx.setLineDash([]);
    if (item.type === 'markers') {
      const every = Math.max(1, Math.ceil((unit * 7) / Math.max(1, band)));
      item.shown.forEach((v, i) => { if (v !== null && (n - 1 - i) % every === 0) dot(ctx, xOf(i), yOf(item.to[i]!, item.axis), unit * 2.6, item.color); });
    }
  }

  // Ejes en color pleno, con marcas.
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = unit * 1.2;
  const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  line(left, bottom, right, bottom);
  ctx.fillStyle = palette.text;
  setFont();
  for (const a of ['left', 'right'] as const) {
    const axis = axes[a];
    if (!axis) continue;
    const at = a === 'left' ? left : right;
    const side = a === 'left' ? -1 : 1;
    line(at, top, at, bottom);
    ctx.textAlign = a === 'left' ? 'right' : 'left';
    for (const t of axis.ticks) {
      line(at, yOf(t, a), at + side * font * 0.35, yOf(t, a));
      ctx.fillText(formatTick(t), at + side * font * 0.6, yOf(t, a));
    }
    ctx.textAlign = a === 'left' ? 'left' : 'right';
    ctx.fillText(fit(axis.unit, (right - left) / 2 - font), a === 'left' ? margin : width - margin, margin + font * 0.4);
  }

  // Fechas: se anclan en el último período y no se superponen. Los nombres se escriben todos.
  if (n && tilted) {
    names.forEach((label, i) => {
      line(xOf(i), bottom, xOf(i), bottom + font * 0.35);
      ctx.save();
      ctx.translate(xOf(i) + font * 0.3, bottom + font * 0.9);
      ctx.rotate(-Math.PI / 4);
      ctx.textAlign = 'right';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });
  } else if (n) {
    const step = o.categorical ? 1 : Math.max(1, Math.ceil((widest + font * 1.2) / Math.max(1, (right - left) / Math.max(1, n - 1))));
    ctx.textAlign = 'center';
    for (let i = n - 1; i >= 0; i -= step) {
      line(xOf(i), bottom, xOf(i), bottom + font * 0.35);
      const half = ctx.measureText(names[i]).width / 2;
      ctx.fillText(names[i], Math.min(width - half - 2, Math.max(half + 2, xOf(i))), bottom + font * 1.15);
    }
  }

  // Leyenda.
  const legendTop = bottom + font * 2.5 + drop;
  ctx.textAlign = 'left';
  for (const { item, x: lx, row: r } of rows) {
    const px = margin + lx;
    const py = legendTop + r * lineHeight + lineHeight / 2;
    ctx.fillStyle = item.color;
    ctx.strokeStyle = item.color;
    if (isBar(item.type) || isArea(item.type)) {
      ctx.fillRect(px + swatch * 0.15, py - font * 0.38, font * 0.95, font * 0.76);
    } else {
      ctx.lineWidth = unit * 2;
      ctx.setLineDash(item.type === 'dashed' ? [unit * 4, unit * 2.5] : []);
      line(px, py, px + swatch * 0.8, py);
      ctx.setLineDash([]);
      if (item.type === 'markers') dot(ctx, px + swatch * 0.4, py, unit * 2.8, item.color);
    }
    ctx.fillStyle = palette.text;
    ctx.fillText(fit(legendName(item), width - margin * 2 - swatch), px + swatch, py);
  }

  ctx.textAlign = 'right';
  setFont(font * 0.9);
  ctx.fillText(SOURCE, width - margin, height - margin * 0.9);

  drawLabels(ctx, o, { left, right, top, bottom, xOf, yOf: clampY, band, slots, slotWidth, unit });

  if (o.hover !== undefined && o.hover >= 0 && o.hover < n) {
    ctx.strokeStyle = palette.axis;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = unit;
    line(xOf(o.hover), top, xOf(o.hover), bottom);
    ctx.globalAlpha = 1;
    for (const item of items.filter(i => !isBar(i.type))) {
      const v = item.to[o.hover];
      if (v !== null) dot(ctx, xOf(o.hover), yOf(v, item.axis), unit * 3.5, item.color);
    }
  }

  return { indexAt: (px: number) => (px < left - band / 2 || px > right + band / 2 ? -1 : Math.min(n - 1, Math.max(0, Math.round((px - xOf(0)) / band)))) };
}

/** Tramos continuos de datos. */
function runs(values: (number | null)[], connect?: boolean) {
  const out: number[][] = [[]];
  values.forEach((v, i) => {
    if (v !== null) out[out.length - 1].push(i);
    else if (!connect && out[out.length - 1].length) out.push([]);
  });
  return out.filter(r => r.length);
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

type Geometry = { left: number; right: number; top: number; bottom: number; band: number; slots: string[]; slotWidth: number; unit: number; xOf: (i: number) => number; yOf: (v: number, a: Axis) => number };

/** Etiquetas sin superposición: primero todos los últimos, luego máximos y mínimos. */
function drawLabels(ctx: CanvasRenderingContext2D, o: DrawOptions, g: Geometry) {
  const size = o.font * 0.95;
  ctx.font = `600 ${size}px "DM Sans", Arial, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const order = { last: 0, max: 1, min: 2 };
  const all: { item: Item; point: LabelPoint }[] = o.model.items
    .filter(i => i.label)
    .flatMap(item => labelPoints(item.shown).map(point => ({ item, point })))
    .sort((a, b) => order[a.point.kind] - order[b.point.kind]);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const marks: { item: Item; text: string; px: number; py: number; box: { x: number; y: number; w: number; h: number } }[] = [];

  for (const { item, point } of all) {
    let px = g.xOf(point.index);
    if (isBar(item.type)) px += -g.band * 0.4 + (g.slots.indexOf(item.group) + 0.5) * g.slotWidth;
    const py = g.yOf(item.to[point.index]!, item.axis);
    const percent = item.type === 'areaPercent' || item.type === 'barPercent';
    const text = `${PREFIX[point.kind]} ${formatValue(point.value)}${percent || item.unit === '%' ? '%' : ''}`;
    const w = ctx.measureText(text).width + size * 0.7;
    const h = size * 1.35;
    const preferUp = point.kind !== 'min';
    const candidates: [number, number][] = [];
    for (let k = 1; k <= 7; k++) {
      const dy = h * (0.9 + (k - 1) * 0.95);
      for (const dir of preferUp ? [-1, 1] : [1, -1]) {
        candidates.push([0, dir * dy], [-w * 0.65, dir * dy], [w * 0.65, dir * dy]);
      }
    }
    const boxes = candidates.map(([dx, dy]) => ({ x: Math.min(g.right - w, Math.max(g.left, px + dx - w / 2)), y: py + dy - h / 2, w, h }));
    const inside = boxes.filter(b => b.y >= g.top - h && b.y + b.h <= g.bottom);
    const box = inside.find(b => !placed.some(p => b.x < p.x + p.w + 2 && b.x + b.w + 2 > p.x && b.y < p.y + p.h + 2 && b.y + b.h + 2 > p.y)) ?? inside[0] ?? boxes[0];
    placed.push(box);
    marks.push({ item, text, px, py, box });
  }

  // Primero las líneas guía y los puntos; las cajas van encima para que nada cruce el texto.
  for (const { item, px, py, box } of marks) {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = g.unit;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(Math.min(box.x + box.w, Math.max(box.x, px)), box.y + box.h / 2 > py ? box.y : box.y + box.h); ctx.stroke();
    dot(ctx, px, py, g.unit * 2.8, item.color);
  }
  for (const { item, text, box } of marks) {
    ctx.fillStyle = o.palette.bg;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.strokeStyle = item.color;
    ctx.lineWidth = g.unit * 1.4;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = o.palette.text;
    ctx.fillText(text, box.x + box.w / 2, box.y + box.h / 2);
  }
}
