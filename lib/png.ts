// Exportación PNG a 300 ppp, para insertar en documentos sin reescalar la tipografía.
import { drawChart, EXPORT_PALETTE, type DrawOptions } from './draw';

export const FORMATS = {
  page: { label: 'PNG página (17 cm)', width: 2000, height: 1250, font: 42 },
  half: { label: 'PNG media página (10 cm)', width: 1200, height: 1000, font: 36 }
} as const;

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = (bytes: Uint8Array) => (bytes.reduce((c, b) => CRC[(c ^ b) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

/** Agrega el bloque pHYs (resolución) después de la cabecera del PNG. */
async function withDpi(blob: Blob, dpi: number) {
  const data = new Uint8Array(await blob.arrayBuffer());
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4); // "pHYs"
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  return new Blob([data.subarray(0, 33), chunk, data.subarray(33)], { type: 'image/png' });
}

export const loadFonts = (font: number) =>
  Promise.all([`400 ${font}px "DM Sans"`, `600 ${font}px "DM Sans"`].map(f => document.fonts.load(f))).catch(() => {});

export async function toPng(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('El navegador no pudo generar la imagen.');
  return withDpi(blob, 300);
}

export async function savePng(name: string, canvas: HTMLCanvasElement) {
  const url = URL.createObjectURL(await toPng(canvas));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function renderChart(format: keyof typeof FORMATS, options: Pick<DrawOptions, 'labels' | 'model' | 'connect' | 'categorical'>) {
  const { width, height, font } = FORMATS[format];
  await loadFonts(font);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  drawChart(canvas.getContext('2d')!, { ...options, width, height, font, palette: EXPORT_PALETTE });
  return canvas;
}

export async function exportPng(name: string, format: keyof typeof FORMATS, options: Parameters<typeof renderChart>[1]) {
  await savePng(name, await renderChart(format, options));
}
