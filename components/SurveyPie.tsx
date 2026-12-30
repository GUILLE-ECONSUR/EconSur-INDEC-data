'use client';
import { useUrlState } from '@/lib/url-state';
import BarChart from './BarChart';
import * as B from '@/lib/breakdown';
import { useAsync } from '@/lib/hooks';
import { answersByMonth, isShare, loadAnswers, surveyOptions } from '@/lib/surveys';

export default function SurveyPie({ version }: { version: number }) {
  const [sectorChosen, setSector] = useUrlState('etn.sector', '');
  const [questionChosen, setQuestion] = useUrlState('etn.pregunta', '');
  const [monthText, setMonth] = useUrlState('etn.mes', '');

  const options = useAsync(`survey-options:tendencia-comercio:${version}`, signal => surveyOptions('tendencia-comercio', signal));
  const shares = (options.data?.rows ?? []).filter(isShare);
  const unique = (values: unknown[]) => Array.from(new Set(values.map(String))).sort((a, b) => a.localeCompare(b, 'es'));
  const sectors = unique(shares.map(r => r.sector_encuestado));
  const sector = sectors.includes(sectorChosen) ? sectorChosen : sectors[0];
  const ofSector = shares.filter(r => String(r.sector_encuestado) === sector);
  const questions = unique(ofSector.map(r => r.pregunta_respondida));
  const question = questions.includes(questionChosen) ? questionChosen : questions[0];
  const data = useAsync(sector ? `etn:${version}:${sector}` : '', signal => loadAnswers(sector, ofSector[0], signal));

  const months = data.data && question ? answersByMonth(data.data, question) : new Map<number, { answers: Map<string, number>; reference: string }>();
  const available = [...months.keys()].sort((a, b) => b - a);
  const wanted = monthText ? B.monthIndex(monthText) : NaN;
  const month = months.has(wanted) ? wanted : available[0];
  const current = months.get(month);
  const bars = current ? [...current.answers].map(([label, value]) => ({ label, value })) : [];
  const sum = bars.reduce((a, b) => a + b.value, 0);
  const label = (t: number) => B.rangeLabel(t, t);
  const error = options.error || data.error;
  const caption = current ? `Porcentaje de respuesta · ${sector} · ${question} · ${label(month)}${current.reference ? ` · período de referencia: ${current.reference}` : ''}` : '';

  return (
    <div className="chart-card" data-testid="encuesta-torta">
      <div className="chart-head">
        <div><strong>Distribución de las respuestas</strong><small>Porcentaje de respuesta por sector encuestado y pregunta · gráfico de torta</small></div>
      </div>
      {error && <div className="notice error">{error}</div>}
      {!!sectors.length && (
        <div className="filters">
          <label className="dim">Sector encuestado
            <select value={sector} onChange={e => setSector(e.target.value)}>{sectors.map(s => <option key={s}>{s}</option>)}</select>
          </label>
          <label className="dim">Pregunta respondida
            <select value={question} onChange={e => setQuestion(e.target.value)}>{questions.map(q => <option key={q}>{q}</option>)}</select>
          </label>
          {!!available.length && (
            <label className="dim">Mes de la encuesta
              <select value={month} onChange={e => setMonth(B.periodOf(Number(e.target.value)))}>{available.map(t => <option key={t} value={t}>{label(t)}</option>)}</select>
            </label>
          )}
        </div>
      )}
      {bars.length && Math.abs(sum - 100) > 1.5 ? <div className="notice">Las respuestas publicadas suman {sum.toFixed(1).replace('.', ',')}%: cada porción muestra su participación sobre ese total.</div> : null}
      {bars.length ? (
        <BarChart pie name={`econsur-tendencia-comercio-respuestas-${B.periodOf(month)}`} bars={bars} caption={caption} suffix="%" />
      ) : !error && (
        <div className="chart-empty">{options.loading || data.loading ? 'Cargando…' : 'INDEC no publica porcentajes de respuesta en el último período.'}</div>
      )}
    </div>
  );
}
