import { NextRequest, NextResponse } from 'next/server';
import { datasets } from '@/lib/catalog';
import { clientKey, rateLimiter } from '@/lib/rate-limit';
import { validateQuery } from '@/lib/validate';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DEFAULT_BASE = 'https://api.indec.gob.ar/v1';
// Un recorrido normal usa decenas de consultas; la base completa, cientos (el navegador espera y sigue).
const limiter = rateLimiter(1200, 60_000);

const fail = (status: number, error: string, extra: Record<string, string> = {}) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store', ...extra } });

export async function GET(req: NextRequest, { params }: { params: Promise<{ dataset: string }> }) {
  const { dataset: id } = await params;
  const ds = datasets.find(d => d.id === id);
  if (!ds) return fail(404, 'Conjunto de datos no reconocido.');

  const base = (process.env.INDEC_API_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/+$/, '');
  const token = process.env.INDEC_API_TOKEN?.trim();
  if (!token) return fail(503, 'Falta configurar la variable de entorno INDEC_API_TOKEN en el servidor.');
  if (!/^https:\/\/|^http:\/\/localhost(:\d+)?(\/|$)/.test(base)) return fail(500, 'INDEC_API_BASE_URL debe utilizar HTTPS.');

  const wait = limiter(clientKey(req.headers));
  if (wait) return fail(429, 'Demasiadas consultas seguidas. Probá de nuevo en un momento.', { 'Retry-After': String(wait) });

  const incoming = req.nextUrl.searchParams;
  const checked = validateQuery(ds, incoming);
  if ('error' in checked) return fail(400, checked.error);
  const { out } = checked;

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
        // Hora en que se consultó INDEC: la CDN la conserva junto con la respuesta.
        'X-Fetched-At': new Date().toISOString(),
        // Caché compartida: protege la cuota del token.
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=600'
      }
    });
  } catch (error) {
    console.error(error);
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return fail(timeout ? 504 : 502, timeout ? 'INDEC tardó demasiado en responder.' : 'No se pudo conectar con la API de INDEC.');
  }
}
