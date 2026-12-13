// Cálculos de los gráficos de barras: períodos, variaciones acumuladas y aportes.

/** Meses como entero consecutivo, para sumar y restar sin errores de calendario. */
export const monthIndex = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(4, 6)) - 1;
export const periodOf = (index: number) => `${Math.floor(index / 12)}${String((index % 12) + 1).padStart(2, '0')}`;
export const toInput = (period: string) => `${period.slice(0, 4)}-${period.slice(4, 6)}`;
export const fromInput = (value: string) => (/^\d{4}-\d{2}$/.test(value) ? value.replace('-', '') : '');

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const short = (i: number) => `${MONTHS[i % 12]} ${Math.floor(i / 12)}`;
export function rangeLabel(from: number, to: number) {
  if (from === to) return short(to);
  return Math.floor(from / 12) === Math.floor(to / 12) ? `${MONTHS[from % 12]}–${short(to)}` : `${short(from)} a ${short(to)}`;
}

/** `yoy`: suma del período contra los mismos meses del año anterior. `ends`: último mes contra el primero. */
export type Mode = 'yoy' | 'ends';
export const MODES: Record<Mode, string> = { yoy: 'Acumulada vs. igual período del año anterior', ends: 'Punta a punta (último vs. primer mes)' };

export type Values = Map<number, number>;

/** Base de comparación y valor actual; `null` si falta algún mes. */
export function compare(values: Values, from: number, to: number, mode: Mode) {
  if (mode === 'ends') {
    const previous = values.get(from);
    const current = values.get(to);
    return previous === undefined || current === undefined || from >= to ? null : { previous, current };
  }
  let previous = 0;
  let current = 0;
  for (let t = from; t <= to; t++) {
    const a = values.get(t - 12);
    const b = values.get(t);
    if (a === undefined || b === undefined) return null;
    previous += a;
    current += b;
  }
  return { previous, current };
}

export function variation(values: Values, from: number, to: number, mode: Mode) {
  const c = compare(values, from, to, mode);
  return c && c.previous ? (c.current / c.previous - 1) * 100 : null;
}

/** Meses que hay que consultar para calcular un período. */
export const firstNeeded = (from: number, mode: Mode) => (mode === 'yoy' ? from - 12 : from);

export const normalize = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Participación de cada sector en el PIB a precios de 2004, base del EMAE.
 * Fuente: INDEC, Metodología N° 20, EMAE base 2004. El resto (15,7 %) corresponde
 * a impuestos netos de subsidios.
 */
export const EMAE_SECTORS = [
  { code: 'A', weight: 8.1, match: /agricultura/, name: 'Agro, ganadería, caza y silvicultura' },
  { code: 'B', weight: 0.3, match: /pesca/, name: 'Pesca' },
  { code: 'C', weight: 5.0, match: /minas|canteras/, name: 'Minas y canteras' },
  { code: 'D', weight: 18.9, match: /manufactur/, name: 'Industria manufacturera' },
  { code: 'E', weight: 1.8, match: /electricidad/, name: 'Electricidad, gas y agua' },
  { code: 'F', weight: 3.1, match: /construccion/, name: 'Construcción' },
  { code: 'G', weight: 12.4, match: /comercio/, name: 'Comercio y reparaciones' },
  { code: 'H', weight: 1.4, match: /hotel|restaur/, name: 'Hoteles y restaurantes' },
  { code: 'I', weight: 6.1, match: /transporte/, name: 'Transporte y comunicaciones' },
  { code: 'J', weight: 3.1, match: /financier/, name: 'Intermediación financiera' },
  { code: 'K', weight: 11.0, match: /inmobiliari/, name: 'Actividades inmobiliarias, empresariales y de alquiler' },
  { code: 'L', weight: 4.4, match: /administracion publica/, name: 'Administración pública y defensa' },
  { code: 'M', weight: 3.5, match: /ensenanza/, name: 'Enseñanza' },
  { code: 'N', weight: 2.7, match: /salud/, name: 'Servicios sociales y de salud' },
  { code: 'O', weight: 2.5, match: /comunitari|otras actividades/, name: 'Otros servicios comunitarios, sociales y personales' }
];

export function emaeSector(code: unknown, description: unknown) {
  const text = normalize(description);
  if (/impuesto/.test(text)) return null;
  const letter = String(code ?? '').trim().toUpperCase();
  return EMAE_SECTORS.find(s => s.code === letter) ?? EMAE_SECTORS.find(s => s.match.test(text)) ?? null;
}

/** Aporte en puntos porcentuales: ponderación × cambio del sector / nivel general de la base. */
export function contribution(sector: Values, general: Values, weight: number, from: number, to: number, mode: Mode) {
  const s = compare(sector, from, to, mode);
  const g = compare(general, from, to, mode);
  return s && g && g.previous ? ((weight / 100) * (s.current - s.previous) / g.previous) * 100 : null;
}
