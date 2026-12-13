// Comprueba contra la API real que los 19 servicios respondan con las columnas del catálogo.
// Uso: npm run verificar-api   (lee INDEC_API_TOKEN de .env.local)
import { datasets } from '../lib/catalog.ts';

const base = (process.env.INDEC_API_BASE_URL || 'https://api.indec.gob.ar/v1').replace(/\/+$/, '');
const token = process.env.INDEC_API_TOKEN;
if (!token) { console.error('Falta INDEC_API_TOKEN en .env.local'); process.exit(1); }

async function get(endpoint, params) {
  const res = await fetch(`${base}/${endpoint}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

let failures = 0;
for (const ds of datasets) {
  try {
    const params = { select: ds.fields.join(','), limit: '1' };
    if (ds.dateField) params.order = `${ds.dateField}.desc`;
    const rows = await get(ds.endpoint, params);
    if (!rows.length) throw new Error('sin filas');
    let extra = ds.dateField ? `último período: ${rows[0][ds.dateField]}` : '';
    if (ds.aggregate) {
      const [last] = await get(ds.endpoint, { select: `${ds.dateField},total:${ds.measures[0].field}.sum()`, order: `${ds.dateField}.desc`, limit: '1' });
      extra += ` · total: ${last.total}`;
    }
    console.log(`OK     ${ds.endpoint}  ${extra}`);
    if (ds.id === 'nomenclaturas') {
      const all = await get(ds.endpoint, { select: 'nombre_columna', limit: '1000' });
      console.log(`         nombre_columna (primeras 1000 filas): ${[...new Set(all.map(r => r.nombre_columna))].join(' | ')}`);
    }
    const values = ds.dims.filter(d => /tipo_de_indicador|region|serie|area/.test(d));
    if (values.length) {
      const sample = await get(ds.endpoint, { select: values.join(','), [ds.dateField]: `eq.${rows[0][ds.dateField]}`, limit: '1000' });
      for (const v of values) console.log(`         ${v}: ${[...new Set(sample.map(r => r[v]))].slice(0, 8).join(' | ')}`);
    }
  } catch (e) {
    failures++;
    console.log(`ERROR  ${ds.endpoint}  ${e.message}`);
  }
}
console.log(failures ? `\n${failures} servicios con error.` : '\nLos 19 servicios respondieron correctamente.');
process.exit(failures ? 1 : 0);
