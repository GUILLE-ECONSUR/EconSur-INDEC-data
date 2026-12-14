import { NextRequest, NextResponse } from 'next/server';
import { runX13, X13Error } from '@/lib/x13';
import { X13_OPTIONS, type X13Request } from '@/lib/x13-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_OBSERVATIONS = 780; // límite de X-13

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });
const option = (list: object, value: unknown) => Object.prototype.hasOwnProperty.call(list, String(value));

/** Solo números y opciones de una lista cerrada llegan al archivo de especificación. */
function parse(body: any): X13Request | null {
  const { freq, start, values, config: c } = body ?? {};
  if ((freq !== 12 && freq !== 4) || !Number.isInteger(start) || start < 1900 * freq || start > 2100 * freq) return null;
  if (!Array.isArray(values) || values.length > MAX_OBSERVATIONS || !values.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15)) return null;
  if (!c || !option(X13_OPTIONS.transform, c.transform) || !option(X13_OPTIONS.model, c.model) || !option(X13_OPTIONS.days, c.days)
    || !option(X13_OPTIONS.seasonal, c.seasonal) || !option(X13_OPTIONS.henderson, c.henderson)) return null;
  return {
    freq, start, values,
    config: { transform: c.transform, model: c.model, days: c.days, easter: c.easter === true, outliers: c.outliers === true, seasonal: c.seasonal, henderson: Number(c.henderson) as 9 | 13 | 23 }
  };
}

export async function POST(req: NextRequest) {
  const text = await req.text();
  if (text.length > 40_000) return fail(413, 'La serie es demasiado larga.');
  let request: X13Request | null = null;
  try { request = parse(JSON.parse(text)); } catch {}
  if (!request) return fail(400, 'Datos no válidos para desestacionalizar.');
  const minimum = request.freq === 12 ? 36 : 20;
  if (request.values.length < minimum) return fail(422, `Muy pocas observaciones (${request.values.length}): X-13 necesita al menos ${minimum}.`);
  try {
    return NextResponse.json(await runX13(request), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof X13Error) return fail(422, error.message);
    console.error(error);
    return fail(500, 'Error al ejecutar X-13.');
  }
}
