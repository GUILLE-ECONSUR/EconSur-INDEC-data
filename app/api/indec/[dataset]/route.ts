import { NextRequest, NextResponse } from 'next/server';
import { datasets, type Dataset } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DEFAULT_BASE = 'https://api.indec.gob.ar/v1';
const MAX_LIMIT = 1000;
const MAX_OFFSET = 2_000_000;
const MAX_PARAM_LENGTH = 300;

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

/** `columna`, o en comercio exterior `alias:columna.sum()`, `alias:columna.count()` y `alias:count()`. */
function validSelect(item: string, ds: Dataset) {
  if (ds.fields.includes(item)) return true;
  if (!ds.aggregate) return false;
  if (/^[a-z_]+:count\(\)$/.test(item)) return true;
  const m = item.match(/^[a-z_]+:([A-Za-z_]+)\.(sum|count)\(\)$/);
  return !!m && ds.measures.some(x => x.field === m[1]);
}

const toInt = (value: string | null, fallback: number, min: number, max: number) => {
  const n = Number(value ?? fallback);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ dataset: string }> }) {
  const { dataset: id } = await params;
  const ds = datasets.find(d => d.id === id);
  if (!ds) return fail(404, 'Conjunto de datos no reconocido.');

  const base = (process.env.INDEC_API_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, '');
  const token = process.env.INDEC_API_TOKEN?.trim();
  if (!token) return fail(503, 'Falta configurar la variable de entorno INDEC_API_TOKEN en el servidor.');
  if (!/^https:\/\/|^http:\/\/localhost(:\d+)?(\/|$)/.test(base)) return fail(500, 'INDEC_API_BASE_URL debe utilizar HTTPS.');

  const incoming = req.nextUrl.searchParams;
  const out = new URLSearchParams();

  for (const [key, value] of incoming.entries()) {
    // Las listas `in.(…)` (varios países) pueden ser largas.
    const factor = key === 'order' || key === 'select' ? 4 : value.startsWith('in.(') ? 8 : 1;
    if (value.length > MAX_PARAM_LENGTH * factor) return fail(400, 'Parámetro demasiado largo.');
    if (key === 'select') {
      if (!value.split(',').every(c => validSelect(c, ds))) return fail(400, 'La selección contiene columnas no habilitadas.');
      out.set(key, value);
    } else if (key === 'order') {
      const ok = value.split(',').every(part => {
        const [column, direction, ...rest] = part.split('.');
        return ds.fields.includes(column) && !rest.length && (!direction || direction === 'asc' || direction === 'desc');
      });
      if (!ok) return fail(400, 'El orden contiene columnas no habilitadas.');
      out.set(key, value);
    } else if (ds.fields.includes(key)) {
      // `append` conserva filtros repetidos sobre una columna (p. ej. rango de años).
      out.append(key, value);
    }
  }

  out.set('limit', String(toInt(incoming.get('limit'), 100, 1, MAX_LIMIT)));
  out.set('offset', String(toInt(incoming.get('offset'), 0, 0, MAX_OFFSET)));
  if (!out.has('order') && !ds.aggregate) out.set('order', ds.primaryKey.join(','));

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (incoming.get('count') === '1') headers.Prefer = 'count=exact';

  try {
    const upstream = await fetch(`${base}/${ds.endpoint}?${out}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    const body = await upstream.text();

    if (!upstream.ok) {
      console.error(`INDEC ${upstream.status} en ${ds.endpoint}: ${body.slice(0, 500)}`);
      if (upstream.status === 401) return fail(401, 'INDEC rechazó el token (vencido, revocado o mal copiado). Generá uno nuevo y actualizá INDEC_API_TOKEN.');
      if (upstream.status === 429) return fail(429, 'Se alcanzó el límite de consultas de INDEC. Probá de nuevo en unos minutos.');
      let message = `INDEC respondió con error HTTP ${upstream.status}.`;
      try { message = `${message} ${JSON.parse(body).message ?? ''}`.trim(); } catch {}
      return fail(upstream.status, message);
    }

    return new NextResponse(body, {
      status: 200, // INDEC usa 206 en respuestas parciales; la CDN solo cachea 200.
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Range': upstream.headers.get('content-range') || '',
        // Caché compartida de 1 hora: protege la cuota del token.
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600'
      }
    });
  } catch (error) {
    console.error(error);
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return fail(timeout ? 504 : 502, timeout ? 'INDEC tardó demasiado en responder.' : 'No se pudo conectar con la API de INDEC.');
  }
}
