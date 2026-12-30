'use client';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useAsync } from '@/lib/hooks';
import { downloadCsv, downloadExcel } from '@/lib/export';
import { fmt, type Row } from '@/lib/series';
import { cards, loadCard, type Card } from './MetricCard';
import { surveyCards } from './survey-cards';

// Los indicadores del panel más los que no entran en las tarjetas.
const EXTRA: Card[] = [
  { dataset: 'ipi-minero', title: 'Minería (IPI)', kind: 'index', prefs: { serie: [/original/], descripcion: [/nivel general/, /ipi minero/] } },
  { dataset: 'sipm', title: 'Precios mayoristas (IPIM)', kind: 'index' },
  { dataset: 'icc', title: 'Costo de la construcción', kind: 'index' },
  { dataset: 'importaciones', title: 'Importaciones (USD)', kind: 'index', flow: true },
  { dataset: 'mercado-trabajo', title: 'Actividad laboral', kind: 'rate', measure: 'tasa_de_actividad' },
  { dataset: 'mercado-trabajo', title: 'Empleo', kind: 'rate', measure: 'tasa_de_empleo' },
  { dataset: 'pobreza', title: 'Indigencia (personas)', kind: 'rate', measure: 'tasa_indigencia_personas' }
];
const ALL = [...cards, ...EXTRA];

/** Meses máximos esperables entre el cierre del período y hoy, según la frecuencia. */
const LIMIT: Record<number, number> = { 12: 3, 4: 5, 2: 8, 1: 18 };

export default function Summary({ version }: { version: number }) {
  const { data, loading } = useAsync(`summary:${version}`, async signal =>
    Promise.all([...ALL, ...await surveyCards(signal)].map(async card => {
      try { return { card, data: await loadCard(card, signal), error: '' }; }
      catch (e) { return { card, data: undefined, error: e instanceof Error ? e.message : 'Error' }; }
    })));
  const now = new Date();
  const month = now.getFullYear() * 12 + now.getMonth();
  const change = (l?: { value: number | undefined; unit: string; label: string }) =>
    !l || l.value === undefined ? '—' : `${l.value > 0 ? '+' : ''}${fmt(l.value)}${l.unit} (${l.label})`;
  const rows: Row[] = (data ?? []).map(({ card, data: d, error }) => {
    if (!d) return { indicador: card.title, periodo: '—', valor: '—', variacion: error, interanual: '—', otra: '—', rezago_meses: null, estado: 'Sin datos' };
    const yearly = d.lines.find(l => /^Interanual$/.test(l.label));
    const [main, ...rest] = d.lines.filter(l => l !== yearly);
    const lag = Math.max(0, month - d.endMonth);
    return {
      indicador: card.title, periodo: d.period, valor: d.value, variacion: change(main), interanual: change(yearly),
      otra: rest.map(change).join(' · ') || '—', rezago_meses: lag, estado: lag > LIMIT[d.freq] ? 'Atrasado' : 'Al día'
    };
  });
  const fields = ['indicador', 'periodo', 'valor', 'variacion', 'interanual', 'otra', 'rezago_meses', 'estado'];
  const headers = ['Indicador', 'Último período', 'Valor', 'Variación', 'Interanual', 'Otras', 'Meses desde el cierre', 'Estado'];

  return (
    <div className="data-panel" data-testid="coyuntura">
      <div className="data-title">
        <div><p>Último dato de cada indicador. “Atrasado” es una referencia según su frecuencia, no el calendario oficial de INDEC.</p></div>
        <div className="export-actions">
          <button className="download" disabled={!rows.length} onClick={() => downloadCsv('econsur-coyuntura', fields, rows)}><Download size={14} /> CSV</button>
          <button className="download" disabled={!rows.length} onClick={() => downloadExcel('econsur-coyuntura', fields, rows)}><FileSpreadsheet size={14} /> Excel</button>
        </div>
      </div>
      {loading ? <div className="chart-empty">Consultando indicadores…</div> : (
        <div className="table-wrap summary-table">
          <table>
            <thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(r => (
              <tr key={String(r.indicador)}>{fields.map(f => <td key={f} className={f === 'estado' && r[f] !== 'Al día' ? 'late' : ''}>{r[f] === null ? '—' : String(r[f])}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
