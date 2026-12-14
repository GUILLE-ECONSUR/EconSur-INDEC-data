'use client';
import { useState } from 'react';
import { Info, Search } from 'lucide-react';
import BarChart from './BarChart';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { byId, fetchAll, fmt, loadOptions, query, toNumber } from '@/lib/series';
import { formatBar, type Bar } from '@/lib/draw-bars';

export const TRADE_VIEWS = [
  { id: 'exportaciones-detalle', base: 'exportaciones', category: 'Comercio exterior', title: 'Exportaciones por rubro, subrubro y país' },
  { id: 'importaciones-detalle', base: 'importaciones', category: 'Comercio exterior', title: 'Importaciones por rubro, subrubro y país' }
] as const;

// INDEC no publica importaciones por rubro: los dos niveles equivalentes son uso económico y gran categoría.
const CONFIG = {
  exportaciones: { level1: 'rubro_cod', level2: 'subrubro_cod', one: 'Rubro', two: 'Subrubro', ones: 'rubros', twos: 'subrubros', value: 'valor_FOB', basis: 'FOB', country: 'destino' },
  importaciones: { level1: 'uso_economico_cod', level2: 'gce_cod', one: 'Uso económico', two: 'Gran categoría económica', ones: 'usos económicos', twos: 'grandes categorías', value: 'valor_CIF', basis: 'CIF', country: 'origen' }
};
type Period = 'month' | 'year12' | 'ytd';
const PERIODS: Record<Period, string> = { month: 'Último mes', year12: 'Últimos 12 meses', ytd: 'Acumulado del año' };

type Group = { code: string; total: number; suppressed: number };

export default function TradeBreakdown({ view, version }: { view: (typeof TRADE_VIEWS)[number]; version: number }) {
  const ds = byId(view.base);
  const c = CONFIG[view.base];
  const [period, setPeriod] = useState<Period>('month');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [breakdown, setBreakdown] = useState('');
  const [top, setTop] = useState(15);
  const [order, setOrder] = useState<'value' | 'change'>('value');
  const [against, setAgainst] = useState<'previous' | 'year'>('previous');
  const [search, setSearch] = useState('');

  const names = useAsync(`options:${ds.id}:${version}`, signal => loadOptions(ds, signal));
  const name = (dim: string, code: string) => names.data?.labels[dim]?.[code] ?? `Código ${code || 'sin dato'}`;
  const latest = useAsync(`trade-latest:${ds.id}:${version}`, async signal => {
    const { rows } = await query(ds.id, new URLSearchParams({ select: ds.dateField, order: `${ds.dateField}.desc`, limit: '1' }), signal);
    if (!rows.length) throw new Error('INDEC no devolvió datos de comercio exterior.');
    return B.monthIndex(String(rows[0][ds.dateField]));
  });
  const to = latest.data;
  const from = to === undefined ? undefined : period === 'month' ? to : period === 'year12' ? to - 11 : Math.floor(to / 12) * 12;

  // Período contra el que se compara. El último mes admite además la comparación interanual.
  const lag = period === 'month' && against === 'previous' ? 1 : 12;
  const prevFrom = from === undefined ? undefined : from - lag;
  const prevTo = to === undefined ? undefined : to - lag;

  /** Suma del valor agrupada por una columna; INDEC agrega en el servidor. */
  const group = async (dim: string, filters: [string, string][], signal: AbortSignal, start = from!, end = to!): Promise<Group[]> => {
    const p = new URLSearchParams({ select: `${dim},total:${c.value}.sum(),filas:count(),con_dato:${c.value}.count()`, order: dim });
    p.append(ds.dateField, `gte.${B.periodOf(start)}`);
    p.append(ds.dateField, `lte.${B.periodOf(end)}`);
    for (const [k, v] of filters) p.append(k, v);
    const { rows } = await fetchAll(ds.id, p, 3, signal);
    return rows.map(r => ({ code: String(r[dim] ?? ''), total: toNumber(r.total) ?? 0, suppressed: Number(r.filas) - Number(r.con_dato) }));
  };
  const f1: [string, string][] = first ? [[c.level1, `eq.${first}`]] : [];
  const f12: [string, string][] = second ? [...f1, [c.level2, `eq.${second}`]] : f1;
  const ready = from !== undefined;
  const base = `trade:${ds.id}:${version}:${from}:${to}`;

  // Listados de cada paso: solo lo que tiene operaciones en el período elegido.
  const level1 = useAsync(ready ? `${base}:l1` : '', s => group(c.level1, [], s));
  const level2 = useAsync(ready && first ? `${base}:l2:${first}` : '', s => group(c.level2, f1, s));
  const partners = useAsync(ready ? `${base}:p:${first}:${second}` : '', s => group('pais_cod', f12, s));

  // El gráfico abre el nivel siguiente a lo que ya se eligió, salvo que se pida otro.
  const automatic = countries.length || second ? 'pais_cod' : first ? c.level2 : c.level1;
  const dim = breakdown || automatic;
  const selected = countries.length ? `in.(${[...countries].sort().join(',')})` : '';
  const filters: [string, string][] = [...(dim === c.level1 && !first ? [] : f12)];
  if (selected) filters.push(['pais_cod', selected]);
  const chart = useAsync(ready ? `${base}:c:${dim}:${JSON.stringify(filters)}` : '', s => group(dim, filters, s));

  const before = useAsync(ready ? `${base}:prev:${lag}:${dim}:${JSON.stringify(filters)}` : '', s => group(dim, filters, s, prevFrom!, prevTo!));

  const sorted = (groups: Group[] | undefined, d: string) => [...(groups ?? [])].sort((a, b) => name(d, a.code).localeCompare(name(d, b.code), 'es'));
  const ranked = [...(chart.data ?? [])].filter(g => g.total > 0).sort((a, b) => b.total - a.total);
  const limited = top && ranked.length > top + 1 ? ranked.slice(0, top) : ranked;
  const sum = (list: Group[]) => list.reduce((n, g) => n + g.total, 0);
  const millions = (v: number) => v / 1e6;

  const previous = new Map((before.data ?? []).map(g => [g.code, g.total]));
  const change = (current: number, prior: number) => (prior > 0 ? (current / prior - 1) * 100 : null);
  const note = (v: number | null) => (v === null ? 's/d' : `${v > 0.05 ? '▲' : v < -0.05 ? '▼' : '='} ${formatBar(v, { signed: true, suffix: '%' })}`);
  const bar = (label: string, current: number, prior: number, kind?: Bar['kind']): Bar => {
    const v = change(current, prior);
    return { label, value: millions(current), change: v, note: note(v), kind };
  };
  const bars: Bar[] = limited.map(g => bar(name(dim, g.code), g.total, previous.get(g.code) ?? 0));
  // El orden por variación reordena las barras mostradas, que se eligen siempre por monto.
  if (order === 'change') bars.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
  const priorTotal = sum(before.data ?? []);
  if (limited.length < ranked.length) {
    const shownPrior = limited.reduce((n, g) => n + (previous.get(g.code) ?? 0), 0);
    bars.push(bar(`Resto (${ranked.length - limited.length})`, sum(ranked.slice(limited.length)), priorTotal - shownPrior, 'rest'));
  }
  const totalChange = change(sum(ranked), priorTotal);
  const suppressed = (chart.data ?? []).reduce((n, g) => n + g.suppressed, 0);
  const versus = ready ? B.rangeLabel(prevFrom!, prevTo!) : '';

  const detail = [
    first ? `${c.one}: ${name(c.level1, first)}` : '',
    second ? `${c.two}: ${name(c.level2, second)}` : '',
    countries.length ? `${countries.length > 4 ? `${countries.length} países` : countries.map(x => name('pais_cod', x)).join(', ')}` : ''
  ].filter(Boolean).join(' · ');
  const span = ready ? `${PERIODS[period]}: ${B.rangeLabel(from!, to!)}` : '';
  const caption = `US$ millones ${c.basis} y variación % vs. ${versus} · ${view.base === 'exportaciones' ? 'Exportaciones' : 'Importaciones'} argentinas · ${span}${detail ? ` · ${detail}` : ''} · Total: US$ ${fmt(Math.round(millions(sum(ranked))))} millones (${note(totalChange)})`;

  const needle = B.normalize(search);
  const partnerList = sorted(partners.data, 'pais_cod');
  // Los países elegidos siguen visibles aunque no tengan operaciones con los filtros actuales.
  const listed = [...countries.filter(x => !partnerList.some(g => g.code === x)), ...partnerList.map(g => g.code)]
    .filter(x => !needle || B.normalize(name('pais_cod', x)).includes(needle));
  const error = latest.error || names.error || level1.error || level2.error || partners.error || chart.error || before.error;

  return (
    <div className="data-panel">
      <div className="data-title">
        <div>
          <div className="eyebrow">COMERCIO EXTERIOR</div>
          <h3>{view.title}</h3>
          <p>Elegí el período, el {c.one.toLowerCase()}, el nivel siguiente ({c.two.toLowerCase()}) y los países de {c.country}.</p>
          {view.base === 'importaciones' && <p className="catalog-note"><Info size={12} /> INDEC no publica las importaciones por rubro y subrubro: los niveles disponibles son uso económico y gran categoría económica.</p>}
        </div>
      </div>
      {error && <div className="notice error"><strong>No se pudo consultar la API.</strong><span>{error}</span></div>}

      <div className="filters trade-filters">
        <label className="dim">1. Período
          <select value={period} onChange={e => setPeriod(e.target.value as Period)}>{Object.entries(PERIODS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
        <label className="dim">2. {c.one}
          <select value={first} onChange={e => { setFirst(e.target.value); setSecond(''); setBreakdown(''); }}>
            <option value="">Todos los {c.ones}</option>
            {sorted(level1.data, c.level1).map(g => <option key={g.code} value={g.code}>{name(c.level1, g.code)}</option>)}
          </select>
        </label>
        <label className="dim">3. {c.two}
          <select value={second} disabled={!first} onChange={e => { setSecond(e.target.value); setBreakdown(''); }}>
            <option value="">{first ? `Todos (${c.twos})` : `Elegí primero el ${c.one.toLowerCase()}`}</option>
            {sorted(level2.data, c.level2).map(g => <option key={g.code} value={g.code}>{name(c.level2, g.code)}</option>)}
          </select>
        </label>
        <div className="dim multi-field">4. Países de {c.country}
          <details className="multi">
            <summary>{countries.length ? `${countries.length} elegidos` : 'Todos los países'}</summary>
            <div className="multi-panel">
              <label className="searchbox"><Search size={14} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar país…" /></label>
              {countries.length > 0 && <button className="clear-filters" onClick={() => setCountries([])}>Quitar selección</button>}
              <div className="multi-list">
                {listed.map(code => (
                  <label className="check" key={code}>
                    <input type="checkbox" checked={countries.includes(code)} onChange={e => { setCountries(list => (e.target.checked ? [...list, code] : list.filter(x => x !== code))); setBreakdown(''); }} />
                    {name('pais_cod', code)}
                  </label>
                ))}
              </div>
            </div>
          </details>
        </div>
      </div>

      <div className="chart-card">
        <div className="chart-head">
          <div><strong>{span || 'Consultando…'}</strong><small>Total seleccionado: US$ {fmt(Math.round(millions(sum(ranked))))} millones {c.basis}{before.data ? ` · ${note(totalChange)} vs. ${versus}` : ''}</small></div>
        </div>
        <div className="filters">
          <label className="dim">Barras por
            <select value={breakdown} onChange={e => setBreakdown(e.target.value)}>
              <option value="">Automático</option>
              <option value={c.level1}>{c.one}</option>
              {first && <option value={c.level2}>{c.two}</option>}
              <option value="pais_cod">País</option>
            </select>
          </label>
          <label className="dim">Ordenar por
            <select value={order} onChange={e => setOrder(e.target.value as typeof order)}>
              <option value="value">Monto en US$</option>
              <option value="change">Variación %</option>
            </select>
          </label>
          {period === 'month' && (
            <label className="dim">Comparar con
              <select value={against} onChange={e => setAgainst(e.target.value as typeof against)}>
                <option value="previous">Mes anterior</option>
                <option value="year">Mismo mes del año anterior</option>
              </select>
            </label>
          )}
          <label className="dim">Mostrar
            <select value={top} onChange={e => setTop(Number(e.target.value))}>
              {[10, 15, 25, 50].map(n => <option key={n} value={n}>Primeros {n} y resto</option>)}
              <option value={0}>Todas las barras</option>
            </select>
          </label>
        </div>
        {order === 'change' && limited.length < ranked.length && <div className="notice">Se ordenan por variación los {limited.length} de mayor monto. Para ordenar todos, elegí "Todas las barras".</div>}
        {suppressed > 0 && <div className="notice">{fmt(suppressed)} celdas están bajo secreto estadístico y no suman: el total puede ser inferior al oficial.</div>}
        {bars.length && !names.loading && before.data ? (
          <BarChart name={`econsur-${view.id}-${B.periodOf(from!)}-${B.periodOf(to!)}`} bars={bars} caption={caption} decimals={bars.some(b => b.value < 10) ? 2 : 0} />
        ) : <div className="chart-empty">{chart.loading || before.loading || latest.loading || names.loading ? 'Consultando INDEC…' : 'No hay operaciones publicadas con estos filtros.'}</div>}
      </div>
    </div>
  );
}
