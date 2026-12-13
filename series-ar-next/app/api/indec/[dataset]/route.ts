import { NextRequest, NextResponse } from 'next/server';
import { datasets } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
const MAX_LIMIT = 1000;

export async function GET(req: NextRequest, { params }: { params: { dataset: string } }) {
  const dataset = datasets.find(d => d.id === params.dataset);
  if (!dataset) return NextResponse.json({ error: 'Conjunto de datos no reconocido.' }, { status: 404 });

  const base = process.env.INDEC_API_BASE_URL?.trim().replace(/\/+$/, '');
  const token = process.env.INDEC_API_TOKEN?.trim();
  if (!base || !token) return NextResponse.json({ error: 'Falta configurar INDEC_API_BASE_URL e INDEC_API_TOKEN en las variables de entorno del servidor.' }, { status: 503 });
  if (!base.startsWith('https://') && !base.startsWith('http://localhost')) return NextResponse.json({ error: 'INDEC_API_BASE_URL debe utilizar HTTPS.' }, { status: 500 });

  const incoming = req.nextUrl.searchParams;
  const allowed = new Set([...dataset.fields, 'select', 'limit', 'offset', 'order']);
  const outgoing = new URLSearchParams();
  for (const [key, value] of incoming.entries()) {
    if (!allowed.has(key)) continue;
    if (key === 'select') {
      const columns = value.split(',').map(v => v.trim());
      if (columns.some(c => !dataset.fields.includes(c))) return NextResponse.json({ error: 'La selección contiene columnas no habilitadas para este conjunto.' }, { status: 400 });
    }
    if (key === 'order') {
      const columns = value.split(',').map(v => v.trim().split('.')[0]);
      if (columns.some(c => !dataset.fields.includes(c))) return NextResponse.json({ error: 'El orden contiene columnas no habilitadas para este conjunto.' }, { status: 400 });
    }
    outgoing.set(key, value);
  }
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(outgoing.get('limit') || 100)));
  const offset = Math.max(0, Number(outgoing.get('offset') || 0));
  outgoing.set('limit', String(Number.isFinite(limit) ? limit : 100));
  outgoing.set('offset', String(Number.isFinite(offset) ? offset : 0));
  if (!outgoing.has('order') && dataset.order) outgoing.set('order', dataset.order);

  try {
    const url = `${base}/${dataset.endpoint}?${outgoing.toString()}`;
    const upstream = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Prefer: 'count=exact' },
      cache: 'no-store', signal: AbortSignal.timeout(30000)
    });
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json',
        'Content-Range': upstream.headers.get('content-range') || '',
        'Cache-Control': 'no-store'
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error consultando INDEC.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
