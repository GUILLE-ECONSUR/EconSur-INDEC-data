import type { Dataset } from './catalog';
import { ApiError, query, type Row } from './series';

function csvLine(values: unknown[]) {
  return values.map(v => {
    let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
    if (typeof v === 'string' && /^[=+@\t\r]/.test(s)) s = `'${s}`; // evita fórmulas inyectadas
    return `"${s.replace(/"/g, '""')}"`;
  }).join(';') + '\r\n';
}

export const toCsv = (fields: string[], rows: Row[]) => ['\ufeff' + csvLine(fields), ...rows.map(r => csvLine(fields.map(f => r[f])))].join('');

function save(name: string, parts: BlobPart[]) {
  const url = URL.createObjectURL(new Blob(parts, { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** CSV para Excel en español: separador `;` y coma decimal. */
export function downloadCsv(name: string, fields: string[], rows: Row[]) {
  save(name, [toCsv(fields, rows)]);
}

/** Recorre toda la tabla de a 1.000 filas, ordenada por clave primaria. */
export async function downloadFullDataset(ds: Dataset, onProgress: (rows: number) => void) {
  const parts: string[] = ['\ufeff' + csvLine(ds.fields)];
  let count = 0;
  for (let offset = 0; ; offset += 1000) {
    const params = new URLSearchParams({ limit: '1000', offset: String(offset), order: ds.primaryKey.join(',') });
    let rows: Row[];
    for (let attempt = 0; ; attempt++) {
      try { rows = (await query(ds.id, params, undefined, { cached: false })).rows; break; }
      catch (e) {
        // Límite de consultas: se espera lo que pide el servidor y se continúa.
        if (!(e instanceof ApiError) || e.status !== 429 || attempt >= 3) throw e;
        await new Promise(resolve => setTimeout(resolve, (e.retryAfter || 30) * 1000));
      }
    }
    parts.push(rows.map(r => csvLine(ds.fields.map(f => r[f]))).join(''));
    count += rows.length;
    onProgress(count);
    if (rows.length < 1000) break;
  }
  save(`series-ar-${ds.id}-completa`, parts);
  return count;
}

export async function downloadExcel(name: string, fields: string[], rows: Row[]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const data = [
    fields.map(f => ({ value: f, fontWeight: 'bold' as const })),
    ...rows.map(r => fields.map(f => {
      const v = r[f];
      return v === null || v === undefined ? null : typeof v === 'number' ? { value: v, type: Number } : { value: String(v), type: String };
    }))
  ];
  await writeXlsxFile(data).toFile(`${name}.xlsx`);
}
