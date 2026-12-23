// Modelo de gráficos (puro): tipos, apilado, participaciones y etiquetas.

export const CHART_TYPES = {
  line: 'Línea continua',
  markers: 'Línea con marcadores',
  dashed: 'Línea discontinua',
  area: 'Área',
  areaStacked: 'Área apilada',
  areaPercent: 'Área 100%',
  bar: 'Columnas',
  barStacked: 'Columnas apiladas',
  barPercent: 'Columnas 100%'
} as const;

export type ChartType = keyof typeof CHART_TYPES;
export type Axis = 'left' | 'right';
export type ChartStyle = { type: ChartType; label: boolean };
export type ChartSeries = { key: string; name: string; color: string; axis: Axis; unit: string; values: (number | null)[] };

export type Item = ChartSeries & ChartStyle & {
  /** Valor que se grafica (participación en los tipos 100%). */
  shown: (number | null)[];
  /** Base y techo de cada dato apilado, en área o en columna. */
  from: (number | null)[];
  to: (number | null)[];
  group: string;
};
export type AxisModel = { min: number; max: number; ticks: number[]; unit: string };
export type Model = { items: Item[]; axes: Partial<Record<Axis, AxisModel>>; warnings: string[] };

export const isBar = (t: ChartType) => t === 'bar' || t === 'barStacked' || t === 'barPercent';
export const isArea = (t: ChartType) => t === 'area' || t === 'areaStacked' || t === 'areaPercent';
const isStack = (t: ChartType) => t === 'areaStacked' || t === 'areaPercent' || t === 'barStacked' || t === 'barPercent';
const isPercent = (t: ChartType) => t === 'areaPercent' || t === 'barPercent';

export function niceScale(min: number, max: number, count = 5) {
  if (min === max) { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad; }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw)!;
  const low = Math.floor(min / step + 1e-9) * step;
  const high = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = low; v <= high + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return { min: low, max: high, ticks };
}

/** `align`: misma escala en los dos ejes (series en % y p.p.), para que el cero coincida. */
export function buildModel(series: ChartSeries[], styles: Record<string, ChartStyle>, { align = false } = {}): Model {
  const warnings: string[] = [];
  const items: Item[] = series.map(s => {
    const style = styles[s.key] ?? { type: 'line', label: false };
    return { ...s, ...style, shown: [...s.values], from: s.values.map(() => null), to: s.values.map(() => null), group: isStack(style.type) ? `${s.axis}:${style.type}` : s.key };
  });

  for (const group of new Set(items.filter(i => isStack(i.type)).map(i => i.group))) {
    const members = items.filter(i => i.group === group);
    const percent = isPercent(members[0].type);
    const negative = percent && members.some(m => m.values.some(v => v !== null && v < 0));
    if (negative) warnings.push('Los gráficos 100% no admiten valores negativos.');
    if (percent && members.length < 2) warnings.push('El gráfico 100% necesita al menos dos series del mismo tipo y eje.');
    if (new Set(members.map(m => m.unit)).size > 1) warnings.push(`Se están apilando unidades distintas (${members.map(m => m.unit).join(', ')}).`);
    const length = members[0].values.length;
    for (let i = 0; i < length; i++) {
      // Solo se apilan períodos con dato en todas las series: un faltante no equivale a cero.
      const complete = !negative && members.every(m => m.values[i] !== null);
      const total = complete ? members.reduce((a, m) => a + m.values[i]!, 0) : 0;
      let up = 0;
      let down = 0;
      for (const m of members) {
        if (!complete || (percent && total === 0)) { m.shown[i] = null; continue; }
        const v = percent ? (m.values[i]! / total) * 100 : m.values[i]!;
        m.shown[i] = v;
        m.from[i] = v >= 0 ? up : down;
        m.to[i] = m.from[i]! + v;
        if (v >= 0) up += v; else down += v;
      }
    }
  }
  for (const item of items.filter(i => !isStack(i.type))) {
    item.shown.forEach((v, i) => { item.from[i] = v === null ? null : 0; item.to[i] = v; });
  }

  const axes: Model['axes'] = {};
  const extent = (own: Item[]) => {
    const values = own.flatMap(i => [...i.to, ...(isStack(i.type) ? i.from : [])]).filter((v): v is number => v !== null);
    if (own.some(i => isBar(i.type) || isArea(i.type))) values.push(0);
    return values;
  };
  const shared = align ? extent(items) : null;
  for (const axis of ['left', 'right'] as const) {
    const own = items.filter(i => i.axis === axis);
    if (!own.length) continue;
    const percent = own.every(i => isPercent(i.type));
    if (!percent && own.some(i => isPercent(i.type))) warnings.push('Un eje combina participaciones (100%) con valores: pasá las otras series al otro eje.');
    const values = shared ?? extent(own);
    const units = Array.from(new Set(own.map(i => (isPercent(i.type) ? '%' : i.unit))));
    const scale = percent ? { min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100] } : niceScale(values.length ? Math.min(...values) : 0, values.length ? Math.max(...values) : 1);
    axes[axis] = { ...scale, unit: units.join(' / ') };
  }
  return { items, axes, warnings: Array.from(new Set(warnings)) };
}

export type LabelPoint = { kind: 'last' | 'max' | 'min'; index: number; value: number };

/** Último, máximo y mínimo, en ese orden. Si coinciden con el último, prevalece el último. */
export function labelPoints(values: (number | null)[]): LabelPoint[] {
  const valid = values.map((value, index) => ({ value, index })).filter((p): p is { value: number; index: number } => p.value !== null);
  if (!valid.length) return [];
  const last = valid[valid.length - 1];
  // Ante valores repetidos se toma la ocurrencia más reciente.
  const max = valid.reduce((a, b) => (b.value >= a.value ? b : a));
  const min = valid.reduce((a, b) => (b.value <= a.value ? b : a));
  const points: LabelPoint[] = [{ kind: 'last', ...last }];
  if (max.value !== last.value) points.push({ kind: 'max', ...max });
  if (min.value !== last.value && min.value !== max.value) points.push({ kind: 'min', ...min });
  return points;
}
