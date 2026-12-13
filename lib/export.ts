import type { Row } from './series';

/** CSV para Excel en español: separador `;` y coma decimal. */
export function downloadCsv(name: string, fields: string[], rows: Row[]) {
  const escape = (v: unknown) => {
    let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
    if (typeof v === 'string' && /^[=+@\t\r]/.test(s)) s = `'${s}`; // evita fórmulas inyectadas
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [fields.map(escape).join(';'), ...rows.map(r => fields.map(f => escape(r[f])).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
