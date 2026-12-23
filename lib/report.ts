'use client';
// Paquete de informe: gráficos elegidos (PNG + planilla) que se descargan juntos en un ZIP.
import { useSyncExternalStore } from 'react';
import { zip } from './zip';

export type ReportItem = { id: number; name: string; title: string; png: Blob; csv: string };

let items: ReportItem[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
const EMPTY: ReportItem[] = [];

export const useReport = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => items, () => EMPTY);
export function addToReport(item: Omit<ReportItem, 'id'>) { items = [...items, { ...item, id: next++ }]; emit(); }
export function removeFromReport(id: number) { items = items.filter(i => i.id !== id); emit(); }
export function clearReport() { items = []; emit(); }

export async function downloadReport() {
  const encoder = new TextEncoder();
  const files: { name: string; data: Uint8Array }[] = [];
  const index = ['Fuente: EconSur en base a INDEC', ''];
  for (const [i, item] of items.entries()) {
    const file = `${String(i + 1).padStart(2, '0')}-${item.name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}`;
    files.push({ name: `${file}.png`, data: new Uint8Array(await item.png.arrayBuffer()) }, { name: `${file}.csv`, data: encoder.encode(item.csv) });
    index.push(`${file}: ${item.title}`);
  }
  files.push({ name: 'indice.txt', data: encoder.encode(index.join('\r\n')) });
  const url = URL.createObjectURL(new Blob([zip(files)], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `econsur-informe-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
