// Único cliente de /api/x13: guarda cada resultado para no recalcular al cambiar de solapa.
import type { X13Request, X13Response } from './x13-config';

const cache = new Map<string, Promise<X13Response>>();
const CACHE_SIZE = 300;

async function post(body: string): Promise<X13Response> {
  const response = await fetch('/api/x13', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(payload?.error || `Error HTTP ${response.status} al desestacionalizar.`);
  return payload as X13Response;
}

export async function requestX13(request: X13Request, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const body = JSON.stringify(request);
  let hit = cache.get(body);
  if (!hit) {
    hit = post(body);
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(body, hit);
    hit.catch(() => cache.delete(body));
  }
  const result = await hit;
  signal?.throwIfAborted();
  return result;
}
