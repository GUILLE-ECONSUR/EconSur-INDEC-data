// Validación de los parámetros del proxy. Todo lo que no se reconoce se rechaza: cada variante de
// la dirección es una entrada distinta en la caché y, por lo tanto, un consumo de la cuota de INDEC.
import type { Dataset } from './catalog';

const MAX_LIMIT = 1000;
const MAX_OFFSET = 2_000_000;
const MAX_PARAM_LENGTH = 300;
/** Ventana del botón "Actualizar": como mucho una variante nueva cada 5 minutos por consulta. */
export const FRESH_WINDOW = 5 * 60 * 1000;
export const freshBucket = (now: number) => Math.floor(now / FRESH_WINDOW);

/** `columna`, o en comercio exterior `alias:columna.sum()`, `alias:columna.count()` y `alias:count()`. */
function validSelect(item: string, ds: Dataset) {
  if (ds.fields.includes(item)) return true;
  if (!ds.aggregate) return false;
  if (/^[a-z_]+:count\(\)$/.test(item)) return true;
  const m = item.match(/^[a-z_]+:([A-Za-z_]+)\.(sum|count)\(\)$/);
  return !!m && ds.measures.some(x => x.field === m[1]);
}

const FILTER = /^(?:(?:eq|gte|lte|ilike)\.[\s\S]*|in\.\([\s\S]*\)|is\.null)$/;
const integer = (value: string, min: number, max: number) =>
  /^(0|[1-9]\d*)$/.test(value) && Number(value) >= min && Number(value) <= max;

export function validateQuery(ds: Dataset, incoming: URLSearchParams, now = Date.now()): { out: URLSearchParams } | { error: string } {
  const out = new URLSearchParams();
  for (const [key, value] of incoming.entries()) {
    const single = ['select', 'order', 'limit', 'offset', 'count', 'fresh'].includes(key);
    if (single && incoming.getAll(key).length > 1) return { error: `Parámetro repetido: ${key}.` };
    // Las listas `in.(…)` (varios países o períodos) pueden ser largas.
    const factor = key === 'order' || key === 'select' ? 4 : value.startsWith('in.(') ? 8 : 1;
    if (value.length > MAX_PARAM_LENGTH * factor) return { error: 'Parámetro demasiado largo.' };
    if (key === 'select') {
      if (!value.split(',').every(c => validSelect(c, ds))) return { error: 'La selección contiene columnas no habilitadas.' };
      out.set(key, value);
    } else if (key === 'order') {
      const ok = value.split(',').every(part => {
        const [column, direction, ...rest] = part.split('.');
        return ds.fields.includes(column) && !rest.length && (!direction || direction === 'asc' || direction === 'desc');
      });
      if (!ok) return { error: 'El orden contiene columnas no habilitadas.' };
      out.set(key, value);
    } else if (key === 'limit') {
      if (!integer(value, 1, MAX_LIMIT)) return { error: 'Límite no válido.' };
    } else if (key === 'offset') {
      if (!integer(value, 0, MAX_OFFSET)) return { error: 'Desplazamiento no válido.' };
    } else if (key === 'count') {
      if (value !== '1') return { error: 'Parámetro count no válido.' };
    } else if (key === 'fresh') {
      const bucket = Number(value);
      if (bucket !== freshBucket(now) && bucket !== freshBucket(now) - 1) return { error: 'Parámetro de actualización vencido.' };
    } else if (ds.fields.includes(key)) {
      if (!FILTER.test(value)) return { error: `Filtro no válido en ${key}.` };
      // `append` conserva filtros repetidos sobre una columna (p. ej. rango de años).
      out.append(key, value);
    } else {
      return { error: 'Parámetro no reconocido.' };
    }
  }
  out.set('limit', incoming.get('limit') ?? '100');
  out.set('offset', incoming.get('offset') ?? '0');
  if (!out.has('order') && !ds.aggregate) out.set('order', ds.primaryKey.join(','));
  return { out };
}
