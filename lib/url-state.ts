'use client';
// Enlaces compartibles: cada filtro distinto de su valor inicial se guarda en la dirección, después del "#".
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

const read = () => new URLSearchParams(typeof location === 'undefined' ? '' : location.hash.slice(1));
const write = (p: URLSearchParams) => {
  const hash = p.toString();
  history.replaceState(null, '', `${location.pathname}${location.search}${hash ? `#${hash}` : ''}`);
};

export function readUrl<T>(name: string): T | undefined {
  try { const v = read().get(name); return v === null ? undefined : JSON.parse(v) as T; } catch { return undefined; }
}

export function writeUrl(name: string, value: unknown) {
  const p = read();
  p.set(name, JSON.stringify(value));
  write(p);
}

/** Al cambiar de vista o conjunto se borran los filtros del anterior; quedan las claves de navegación. */
export function clearFilters(keep: string[]) {
  const p = read();
  for (const key of Array.from(p.keys())) if (!keep.includes(key)) p.delete(key);
  write(p);
}

export function useUrlState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const start = useRef(JSON.stringify(initial));
  const [value, setValue] = useState<T>(() => readUrl<T>(name) ?? initial);
  useEffect(() => {
    const p = read();
    const text = JSON.stringify(value);
    if (text === start.current) p.delete(name);
    else p.set(name, text);
    write(p);
  }, [name, value]);
  return [value, setValue];
}
