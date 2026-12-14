'use client';
import { X13_DEFAULTS, X13_OPTIONS, type X13Config } from '@/lib/x13-config';

const LABELS = { transform: 'Transformación', model: 'Modelo ARIMA', days: 'Efecto calendario (mensual)', seasonal: 'Filtro estacional', henderson: 'Tendencia Henderson' };

export default function X13Settings({ config = X13_DEFAULTS, onChange }: { config?: X13Config; onChange: (c: X13Config) => void }) {
  return (
    <details className="x13-settings">
      <summary>Configuración de X-13</summary>
      <div className="filters">
        {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map(field => (
          <label className="dim" key={field}>{LABELS[field]}
            <select value={config[field]} onChange={e => onChange({ ...config, [field]: field === 'henderson' ? Number(e.target.value) : e.target.value })}>
              {Object.entries(X13_OPTIONS[field]).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        ))}
        <label className="check"><input type="checkbox" checked={config.easter} onChange={e => onChange({ ...config, easter: e.target.checked })} /> Efecto Pascua</label>
        <label className="check"><input type="checkbox" checked={config.outliers} onChange={e => onChange({ ...config, outliers: e.target.checked })} /> Detectar valores atípicos</label>
        <button className="clear-filters" onClick={() => onChange(X13_DEFAULTS)}>Restablecer</button>
      </div>
      <p className="updated">Metodología X-13ARIMA-SEATS con módulo X-11, la que usa INDEC. INDEC no publica sus parámetros por serie, por lo que el resultado puede diferir de su serie desestacionalizada.</p>
    </details>
  );
}
