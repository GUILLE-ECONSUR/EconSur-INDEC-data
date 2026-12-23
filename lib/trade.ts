// Sumas de comercio exterior agrupadas por una columna; INDEC agrega en el servidor.
import type { Dataset } from './catalog';
import * as B from './breakdown';
import { fetchAll, toNumber } from './series';

export type Group = { code: string; total: number; suppressed: number };

export async function groupTotals(ds: Dataset, value: string, dim: string, filters: [string, string][], from: number, to: number, signal?: AbortSignal): Promise<Group[]> {
  const p = new URLSearchParams({ select: `${dim},total:${value}.sum(),filas:count(),con_dato:${value}.count()`, order: dim });
  p.append(ds.dateField, `gte.${B.periodOf(from)}`);
  p.append(ds.dateField, `lte.${B.periodOf(to)}`);
  for (const [k, v] of filters) p.append(k, v);
  const { rows } = await fetchAll(ds.id, p, 3, signal);
  return rows.map(r => ({ code: String(r[dim] ?? ''), total: toNumber(r.total) ?? 0, suppressed: Number(r.filas) - Number(r.con_dato) }));
}

/** Balance de cada socio: exportaciones menos importaciones. */
export function balanceByPartner(exports: Group[], imports: Group[]) {
  const out = new Map<string, { code: string; exports: number; imports: number; balance: number }>();
  const row = (code: string) => {
    if (!out.has(code)) out.set(code, { code, exports: 0, imports: 0, balance: 0 });
    return out.get(code)!;
  };
  for (const g of exports) row(g.code).exports += g.total;
  for (const g of imports) row(g.code).imports += g.total;
  return Array.from(out.values()).map(r => ({ ...r, balance: r.exports - r.imports })).sort((a, b) => b.balance - a.balance);
}
