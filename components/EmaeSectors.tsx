'use client';
import { useState } from 'react';
import BarChart from './BarChart';
import PeriodRange, { rangeError, resolveRange } from './PeriodRange';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { byId, fetchAll, fmt, loadOptions, query, resolveSelection, selectionParams, toNumber, type Row } from '@/lib/series';
import type { Bar } from '@/lib/draw-bars';

const isIndex = (row: Row) => {
  const type = B.normalize(row.tipo_de_indicador);
  return !/var|inciden|acum|desest|tendencia/.test(type);
};

export default function EmaeSectors({ version }: { version: number }) {
  const [metric, setMetric] = useState<'variation' | 'contribution'>('variation');
  const [fromText, setFrom] = useState('');
  const [toText, setTo] = useState('');
  const [mode, setMode] = useState<B.Mode>('yoy');

  const latest = useAsync(`emae-latest:${version}`, async signal => {
    const { rows } = await query('emae-sectores', new URLSearchParams({ select: 'periodo', order: 'periodo.desc', limit: '1' }), signal);
    if (!rows.length) throw new Error('INDEC no devolvió datos por sector.');
    return B.monthIndex(String(rows[0].periodo));
  });
  const range = latest.data === undefined ? undefined : resolveRange(latest.data, fromText, toText, mode);
  const invalid = range ? rangeError(range) : '';

  const key = range && !invalid ? `emae-sectors:${version}:${range.from}:${range.to}:${range.mode}` : '';
  const data = useAsync(key, async signal => {
    const start = B.periodOf(B.firstNeeded(range!.from, range!.mode));
    const end = B.periodOf(range!.to);
    const between = (p: URLSearchParams) => { p.append('periodo', `gte.${start}`); p.append('periodo', `lte.${end}`); return p; };
    const general = byId('emae');
    const options = await loadOptions(general, signal);
    const { selection } = resolveSelection(general, options, {});
    const [sectorRows, generalRows] = await Promise.all([
      fetchAll('emae-sectores', between(new URLSearchParams({ select: 'codigo,descripcion,periodo,tipo_de_indicador,valor', order: 'periodo,codigo,descripcion' })), 20, signal),
      fetchAll('emae', between(selectionParams(general, selection)), 2, signal)
    ]);

    const sectors = new Map<string, B.Values>();
    for (const r of sectorRows.rows.filter(isIndex)) {
      const sector = B.emaeSector(r.codigo, r.descripcion);
      const value = toNumber(r.valor);
      if (!sector || value === null) continue;
      if (!sectors.has(sector.code)) sectors.set(sector.code, new Map());
      sectors.get(sector.code)!.set(B.monthIndex(String(r.periodo)), value);
    }
    const total: B.Values = new Map();
    for (const r of generalRows.rows) {
      const value = toNumber(r.valor);
      if (value !== null) total.set(B.monthIndex(String(r.periodo)), value);
    }
    return { sectors, total };
  });

  let bars: Bar[] = [];
  let missing: string[] = [];
  let general: number | null = null;
  if (range && data.data) {
    const { sectors, total } = data.data;
    general = B.variation(total, range.from, range.to, range.mode);
    const found: Bar[] = [];
    for (const s of B.EMAE_SECTORS) {
      const values = sectors.get(s.code);
      const value = !values ? null : metric === 'variation'
        ? B.variation(values, range.from, range.to, range.mode)
        : B.contribution(values, total, s.weight, range.from, range.to, range.mode);
      if (value === null) missing.push(s.name);
      else found.push({ label: `${s.code}. ${s.name}`, value });
    }
    found.sort((a, b) => b.value - a.value);
    if (found.length && general !== null) {
      if (metric === 'contribution') {
        // Lo que no explican los sectores: impuestos netos de subsidios y diferencias de cálculo.
        found.push({ label: 'Impuestos netos de subsidios y ajustes (resto)', value: general - found.reduce((n, b) => n + b.value, 0), kind: 'rest' });
      }
      found.push({ label: 'EMAE nivel general', value: general, kind: 'total' });
    }
    bars = found;
  }

  const error = latest.error || data.error;
  const caption = !range ? '' : `${metric === 'variation' ? 'Variación acumulada (%)' : 'Aporte a la variación del EMAE (puntos porcentuales)'} · EMAE por sector, serie original · ${B.rangeLabel(range.from, range.to)}${range.mode === 'yoy' ? ` vs. ${B.rangeLabel(range.from - 12, range.to - 12)}` : ' (punta a punta)'}`;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div><strong>Sectores del EMAE</strong><small>Barras horizontales para el período que elijas</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {range && (
        <div className="filters">
          <label className="dim">Graficar
            <select value={metric} onChange={e => setMetric(e.target.value as typeof metric)}>
              <option value="variation">Variación acumulada %</option>
              <option value="contribution">Aporte de cada sector al EMAE (p.p.)</option>
            </select>
          </label>
          <PeriodRange range={range} onFrom={setFrom} onTo={setTo} onMode={setMode} />
        </div>
      )}
      {invalid && <div className="notice error">{invalid}</div>}
      {range?.mode === 'ends' && !invalid && <div className="notice">Punta a punta compara dos meses de la serie original: incluye el efecto estacional.</div>}
      {missing.length > 0 && data.data && <div className="notice">Sin datos completos para el período: {missing.join(', ')}.</div>}
      {bars.length && general !== null && range && !invalid ? (
        <>
          <BarChart name={`econsur-emae-${metric === 'variation' ? 'sectores' : 'aportes'}-${B.periodOf(range.from)}-${B.periodOf(range.to)}`} bars={bars} caption={caption} signed decimals={metric === 'variation' ? 1 : 2} suffix={metric === 'variation' ? '%' : ' p.p.'} />
          {metric === 'contribution' && <p className="catalog-note">Cálculo propio: ponderación del sector × variación de su índice ÷ índice general del período base. Ponderaciones 2004 de la metodología EMAE de INDEC ({B.EMAE_SECTORS.map(s => `${s.code} ${fmt(s.weight)}%`).join(', ')}; impuestos netos de subsidios 15,7%). Puede diferir levemente de la incidencia publicada en los informes.</p>}
        </>
      ) : !invalid && !error && <div className="chart-empty">{data.loading || latest.loading ? 'Calculando…' : 'No hay datos completos para ese período.'}</div>}
    </div>
  );
}
