// Límite de pedidos por IP. Vive en la memoria de cada instancia del servidor: frena abusos
// simples. Para un sitio con mucho tráfico conviene sumar la regla de Vercel Firewall (README).
export function rateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  /** Devuelve 0 si el pedido pasa; si no, los segundos que hay que esperar. */
  return (key: string, now = Date.now()) => {
    if (hits.size > 5000) for (const [k, h] of hits) if (h.reset <= now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset <= now) { hits.set(key, { n: 1, reset: now + windowMs }); return 0; }
    h.n++;
    return h.n <= limit ? 0 : Math.ceil((h.reset - now) / 1000);
  };
}

export const clientKey = (headers: Headers) =>
  headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
