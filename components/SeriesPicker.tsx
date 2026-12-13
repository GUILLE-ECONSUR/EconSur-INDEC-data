'use client';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAsync } from '@/lib/hooks';
import { labDatasets } from '@/lib/analysis';
import { byId, loadOptions, optionLabel, resolveSelection, type Selection } from '@/lib/series';

export default function SeriesPicker({ onAdd, disabled }: { onAdd: (dataset: string, chosen: Selection, measure: string) => void; disabled: boolean }) {
  const [id, setId] = useState('ipc');
  const [chosen, setChosen] = useState<Selection>({});
  const [measure, setMeasure] = useState('');
  const ds = byId(id);
  const options = useAsync(`lab-options:${id}`, signal => loadOptions(ds, signal));
  const resolved = options.data ? resolveSelection(ds, options.data, chosen) : undefined;
  const field = ds.measures.some(m => m.field === measure) ? measure : ds.measures[0].field;

  return (
    <div className="filters">
      <label className="dim">Conjunto
        <select value={id} onChange={e => { setId(e.target.value); setChosen({}); }}>{labDatasets.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select>
      </label>
      {ds.measures.length > 1 && (
        <label className="dim">Variable
          <select value={field} onChange={e => setMeasure(e.target.value)}>{ds.measures.map(m => <option key={m.field} value={m.field}>{m.label}</option>)}</select>
        </label>
      )}
      {resolved?.choices.map(({ dim, options: values }) => (
        <label className="dim" key={dim}>{dim.replace(/_cod$/, '').replace(/_/g, ' ')}
          <select value={resolved.selection[dim] ?? ''} onChange={e => setChosen(c => ({ ...c, [dim]: e.target.value }))}>
            {ds.aggregate && <option value="">Total (todos)</option>}
            {values.map(v => <option key={v} value={v}>{optionLabel(v, options.data?.labels[dim])}</option>)}
          </select>
        </label>
      ))}
      <button className="primary" disabled={disabled || !resolved} onClick={() => onAdd(id, resolved!.selection, field)}>
        <Plus size={14} /> {options.loading ? 'Cargando…' : 'Agregar serie'}
      </button>
      {options.error && <div className="notice error">{options.error}</div>}
    </div>
  );
}
