// Cálculos puros sobre flujos mensuales (mes = año × 12 + mes − 1).
export type Monthly = Map<number, number>;
export type Accumulation = 'month' | 'months3' | 'year12' | 'ytd';

/** Valor mensual, suma móvil de 3 o 12 meses o acumulado del año; `null` si falta algún mes. */
export function accumulate(values: Monthly, t: number, mode: Accumulation): number | null {
  const from = mode === 'month' ? t : mode === 'months3' ? t - 2 : mode === 'year12' ? t - 11 : Math.floor(t / 12) * 12;
  let sum = 0;
  for (let m = from; m <= t; m++) {
    const v = values.get(m);
    if (v === undefined) return null;
    sum += v;
  }
  return sum;
}

/** Valor unitario = valor ÷ cantidad. */
export function unitValue(value: Monthly, quantity: Monthly, t: number, mode: Accumulation): number | null {
  const v = accumulate(value, t, mode);
  const q = accumulate(quantity, t, mode);
  return v === null || !q ? null : v / q;
}
