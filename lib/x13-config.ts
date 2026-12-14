// Opciones de X-13ARIMA-SEATS, compartidas por la pantalla y el servidor.
export type X13Config = {
  transform: 'auto' | 'log' | 'none';
  model: 'auto' | 'airline';
  /** Efecto calendario: feriados argentinos, días hábiles estándar o ninguno (solo mensual). */
  days: 'ar' | 'td' | 'none';
  easter: boolean;
  outliers: boolean;
  seasonal: 's3x3' | 's3x5' | 's3x9';
  henderson: 9 | 13 | 23;
};

export const X13_DEFAULTS: X13Config = { transform: 'auto', model: 'auto', days: 'ar', easter: false, outliers: true, seasonal: 's3x5', henderson: 13 };

export const X13_OPTIONS = {
  transform: { auto: 'Automática', log: 'Logarítmica (multiplicativa)', none: 'Sin transformación (aditiva)' },
  model: { auto: 'Selección automática', airline: 'Aerolínea (0 1 1)(0 1 1)' },
  days: { ar: 'Días hábiles de Argentina', td: 'Días de la semana (estándar)', none: 'Sin efecto calendario' },
  seasonal: { s3x3: '3x3', s3x5: '3x5', s3x9: '3x9' },
  henderson: { 9: '9 términos', 13: '13 términos', 23: '23 términos' }
} as const;

export type X13Request = { freq: 12 | 4; start: number; values: number[]; config: X13Config };
export type X13Response = { sa: number[]; tc: number[]; seasonal: number[]; model: string; transform: string };
