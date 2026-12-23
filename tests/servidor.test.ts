import { describe, expect, it } from 'vitest';
import { datasets } from '../lib/catalog';
import { rateLimiter } from '../lib/rate-limit';
import { freshBucket, validateQuery } from '../lib/validate';
import { zip } from '../lib/zip';

const ipc = datasets.find(d => d.id === 'ipc')!;
const exp = datasets.find(d => d.id === 'exportaciones')!;
const check = (query: string, ds = ipc, now = Date.now()) => validateQuery(ds, new URLSearchParams(query), now);

describe('proxy', () => {
  it('acepta las consultas de la app', () => {
    expect(check('select=periodo,valor&region=eq.Nacional&order=periodo.desc&limit=1000&offset=0&count=1')).toHaveProperty('out');
    expect(check('select=Periodo,total:valor_FOB.sum(),filas:count()&Periodo=gte.202401&pais_cod=in.(1,2)', exp)).toHaveProperty('out');
    expect(check(`fresh=${freshBucket(Date.now())}`)).toHaveProperty('out');
  });
  it.each(['basura=123', 'limit=0001', 'limit=1&limit=1', 'count=2', 'fresh=1', 'region=Nacional', 'select=otra'])('rechaza %s', q => {
    expect(check(q)).toHaveProperty('error');
  });
  it('no reenvía el parámetro de actualización a INDEC', () => {
    const r = check(`fresh=${freshBucket(Date.now())}`);
    expect('out' in r && r.out.has('fresh')).toBe(false);
  });
  it('limita pedidos por ventana', () => {
    const limit = rateLimiter(2, 1000);
    expect([limit('a', 0), limit('a', 0), limit('a', 0), limit('a', 2000)]).toEqual([0, 0, 1, 0]);
  });
});

it('el ZIP tiene firmas y cantidad de archivos correctas', () => {
  const z = zip([{ name: 'a.txt', data: new TextEncoder().encode('hola') }]);
  const v = new DataView(z.buffer);
  expect(v.getUint32(0, true)).toBe(0x04034b50);
  expect(v.getUint16(z.length - 12, true)).toBe(1);
});
