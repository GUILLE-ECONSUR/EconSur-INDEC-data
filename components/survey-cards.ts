// Filas de comercio y servicios del tablero de coyuntura.
import type { Card } from './MetricCard';
import type { Options } from '@/lib/series';
import { headlineRow, isTotal, selectionOf, surveyOptions, type Headline } from '@/lib/surveys';
import { normalize } from '@/lib/series';

const pick = (dataset: string, kind: Headline) => (options: Options) => {
  const row = headlineRow(options.rows, kind);
  if (!row) throw new Error('INDEC no publica esta serie en el último período.');
  return selectionOf(dataset, row);
};

const sales = (dataset: string, name: string): Card[] => [
  { dataset, title: `${name} · ventas a precios constantes`, kind: 'index', flow: true, choose: pick(dataset, 'constant'), chooseAdjusted: pick(dataset, 'adjusted') },
  { dataset, title: `${name} · ventas a precios corrientes`, kind: 'index', flow: true, real: true, choose: pick(dataset, 'current') }
];

/** El indicador de confianza de cada sector que informa la encuesta de tendencia. */
async function confidence(signal?: AbortSignal): Promise<Card[]> {
  const dataset = 'tendencia-comercio';
  const title = 'Confianza empresarial del comercio';
  const wanted = (r: Record<string, unknown>) => /confianza/.test(normalize(String(r.tipo_de_indicador_descripcion)));
  try {
    const rows = (await surveyOptions(dataset, signal)).rows.filter(wanted);
    const sectors = Array.from(new Set(rows.map(r => String(r.sector_encuestado))));
    if (!sectors.length) throw new Error('sin indicador');
    return sectors.map(sector => ({
      dataset, kind: 'points' as const, title: isTotal(sector) || sectors.length === 1 ? title : `${title} · ${sector}`,
      choose: () => selectionOf(dataset, rows.find(r => String(r.sector_encuestado) === sector)!)
    }));
  } catch {
    return [{ dataset, title, kind: 'points', choose: () => { throw new Error('INDEC no devolvió el indicador de confianza.'); } }];
  }
}

export async function surveyCards(signal?: AbortSignal): Promise<Card[]> {
  return [
    ...sales('supermercados', 'Supermercados'),
    ...sales('autoservicios-mayoristas', 'Autoservicios mayoristas'),
    ...sales('centros-compras', 'Centros de compras'),
    // Los electrodomésticos solo se publican a precios corrientes.
    sales('electrodomesticos', 'Electrodomésticos')[1],
    ...await confidence(signal)
  ];
}
