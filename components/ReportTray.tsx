'use client';
import { FileArchive, Trash2 } from 'lucide-react';
import { clearReport, downloadReport, removeFromReport, useReport } from '@/lib/report';

export default function ReportTray() {
  const items = useReport();
  return (
    <details className="report-tray">
      <summary className="refresh"><FileArchive size={14} /> Informe ({items.length})</summary>
      <div className="report-panel">
        {!items.length ? <p className="updated">Usá “Agregar al informe” en cada gráfico y descargá todos juntos (PNG y CSV).</p> : (
          <>
            <ol>{items.map(i => (
              <li key={i.id}><span>{i.title}</span><button className="icon-button" aria-label={`Quitar ${i.title}`} onClick={() => removeFromReport(i.id)}><Trash2 size={13} /></button></li>
            ))}</ol>
            <div className="export-actions">
              <button className="primary" onClick={downloadReport}><FileArchive size={14} /> Descargar ZIP</button>
              <button className="clear-filters" onClick={clearReport}>Vaciar</button>
            </div>
            <p className="updated">El informe se pierde al recargar la página.</p>
          </>
        )}
      </div>
    </details>
  );
}
