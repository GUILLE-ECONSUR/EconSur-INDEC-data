'use client';
import { fromInput, MODES, monthIndex, periodOf, toInput, type Mode } from '@/lib/breakdown';

export type Range = { from: number; to: number; mode: Mode };

/** Desde enero del último año publicado, salvo que el usuario elija otra cosa. */
export function resolveRange(latest: number, from: string, to: string, mode: Mode): Range {
  const end = to ? monthIndex(to) : latest;
  return { to: end, from: from ? monthIndex(from) : Math.floor(end / 12) * 12, mode };
}

export default function PeriodRange({ range, onFrom, onTo, onMode }: { range: Range; onFrom: (p: string) => void; onTo: (p: string) => void; onMode: (m: Mode) => void }) {
  return (
    <>
      <label className="dim">Desde<input type="month" className="date-input" value={toInput(periodOf(range.from))} onChange={e => onFrom(fromInput(e.target.value))} /></label>
      <label className="dim">Hasta<input type="month" className="date-input" value={toInput(periodOf(range.to))} onChange={e => onTo(fromInput(e.target.value))} /></label>
      <label className="dim">Comparación
        <select value={range.mode} onChange={e => onMode(e.target.value as Mode)}>{Object.entries(MODES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </label>
    </>
  );
}

export const rangeError = (range: Range) =>
  range.from > range.to ? 'La fecha "Desde" debe ser anterior a "Hasta".'
    : range.mode === 'ends' && range.from === range.to ? 'Para comparar punta a punta elegí dos meses distintos.'
      : range.to - range.from > 119 ? 'El período máximo es de 10 años.' : '';
