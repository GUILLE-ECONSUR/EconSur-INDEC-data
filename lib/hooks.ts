'use client';
import { useEffect, useState } from 'react';

/** Ejecuta una carga asíncrona, cancelando la anterior cuando cambia `key`. */
export function useAsync<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error: string }>({ key: '', error: '' });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    load(controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({ key, data, error: '' }); })
      .catch(e => { if (!controller.signal.aborted) setState({ key, error: e instanceof Error ? e.message : 'No se pudo consultar la API.' }); });
    return () => controller.abort();
    // `key` resume todas las dependencias de `load`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = state.key === key;
  return { data: current ? state.data : undefined, error: current ? state.error : '', loading: !!key && !current };
}

export function useDebounced<T>(value: T, delay = 400) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const t = setTimeout(() => setDebounced(value), delay); return () => clearTimeout(t); }, [value, delay]);
  return debounced;
}
