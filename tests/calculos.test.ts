import { describe, expect, it } from 'vitest';
import * as S from '../lib/stats';
import { contribution, variation } from '../lib/breakdown';
import { buildModel, type ChartSeries } from '../lib/chart';
import { accumulate, unitValue } from '../lib/flows';
import { balanceByPartner } from '../lib/trade';
import { classify } from '../lib/emae';
import { workingDays } from '../lib/dias-habiles';

const series = (values: number[], start = S.indexOf(2024, 1, 12)): S.TimeSeries => ({ freq: 12, values: new Map(values.map((v, i) => [start + i, v])) });

describe('transformaciones', () => {
  it('variación y acumulada contra diciembre', () => {
    const s = series([100, 110, 121], S.indexOf(2024, 12, 12));
    expect([...S.percentChange(s, 1).values.values()].map(v => +v.toFixed(6))).toEqual([10, 10]);
    expect(S.sinceDecember(s).values.get(S.indexOf(2025, 2, 12))).toBeCloseTo(21);
  });
  it('deflacta a precios del mes base', () => {
    const real = S.deflate(series([100, 120]), series([50, 60]), S.indexOf(2024, 2, 12));
    expect([...real.values.values()]).toEqual([120, 120]);
  });
  it('base 100 y frecuencia trimestral solo con períodos completos', () => {
    expect(S.rebase(series([50, 75]), [S.indexOf(2024, 1, 12)]).values.get(S.indexOf(2024, 2, 12))).toBe(150);
    expect([...S.toFrequency(series([1, 2, 3, 4]), 4, 'sum').values.values()]).toEqual([6]);
  });
});

describe('EMAE', () => {
  const sector = new Map([[0, 100], [12, 110]]);
  const general = new Map([[0, 100], [12, 105]]);
  it('aporte = ponderación × cambio del sector / general de la base', () => {
    expect(contribution(sector, general, 20, 12, 12, 'yoy')).toBeCloseTo(2);
    expect(variation(general, 12, 12, 'yoy')).toBeCloseTo(5);
  });
  it('clasifica ganadores y perdedores', () => {
    const r = classify([10, 0, -10].map((growth, i) => ({ code: String(i), name: String(i), growth })), 0.5);
    expect(r.items.map(i => i.group)).toEqual(['winners', 'average', 'losers']);
  });
});

describe('gráficos', () => {
  const s = (key: string, axis: 'left' | 'right', values: number[]): ChartSeries => ({ key, name: key, color: '#000', axis, unit: '%', values });
  const styles = { a: { type: 'barStacked' as const, label: false }, b: { type: 'markers' as const, label: false } };
  it('con ejes alineados el cero coincide', () => {
    const m = buildModel([s('a', 'left', [6, -1]), s('b', 'right', [3.5, 4.8])], styles, { align: true });
    expect(m.axes.right).toMatchObject({ min: m.axes.left!.min, max: m.axes.left!.max });
  });
  it('sin alinear, cada eje tiene su escala', () => {
    const m = buildModel([s('a', 'left', [6, -1]), s('b', 'right', [3.5, 4.8])], styles);
    expect(m.axes.right!.min).not.toBe(m.axes.left!.min);
  });
});

describe('comercio exterior', () => {
  const v = new Map([[24000, 10], [24001, 20]]);
  it('acumula y no completa meses faltantes', () => {
    expect(accumulate(v, 24001, 'ytd')).toBe(30);
    expect(accumulate(v, 24001, 'year12')).toBeNull();
    expect(unitValue(v, new Map([[24000, 2], [24001, 3]]), 24001, 'ytd')).toBe(6);
  });
  it('saldo por país, ordenado', () => {
    const r = balanceByPartner([{ code: 'a', total: 5, suppressed: 0 }], [{ code: 'a', total: 8, suppressed: 0 }, { code: 'b', total: 1, suppressed: 0 }]);
    expect(r.map(x => [x.code, x.balance])).toEqual([['b', -1], ['a', -3]]);
  });
});

it('días hábiles: enero de 2024', () => expect(workingDays(2024 * 12)).toBe(22));

import { COMPARE_OPTIONS, findRow, compareOption } from '../lib/compare';

describe('suma móvil de 3 meses y comparador', () => {
  it('suma tres meses y devuelve null si falta alguno', () => {
    const v = new Map([[24000, 1], [24001, 2], [24002, 3]]);
    expect(accumulate(v, 24002, 'months3')).toBe(6);
    expect(accumulate(v, 24001, 'months3')).toBeNull();
  });
  it('ofrece las series reales y no las quitadas', () => {
    const ids = COMPARE_OPTIONS.map(o => o.id);
    for (const id of ['salarios-privados-reales', 'salarios-publicos-reales', 'icc-mano-obra-real', 'mayoristas-real', 'cbt-real']) expect(ids).toContain(id);
    for (const id of ['emae-sectores', 'crianza', 'redeterminacion']) expect(ids).not.toContain(id);
  });
  it('no reemplaza una serie que no está publicada', () => {
    const options = { rows: [{ descripcion: 'Sector privado no registrado', tipo_de_indicador: 'indice' }], labels: {}, latest: '', truncated: false };
    expect(() => findRow(options, compareOption('salarios-privados-reales')!)).toThrow();
  });
});

import { vi } from 'vitest';
import { loadCompare } from '../lib/compare';

describe('comparador: deflactación', () => {
  it('deflacta solo las series reales', async () => {
    const dims = { region: 'Nacional', clasificador: 'c', nivel: 'Nivel general', descripcion: 'Nivel general', codigo: '0', indicador: 'IPC', tipo_de_indicador: 'indice', tipo_de_indicador_descripcion: 'Índice', unidad_de_medida: 'i' };
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url, 'http://x');
      const wages = u.pathname.endsWith('/salarios');
      const select = u.searchParams.get('select')!;
      const row = wages ? { ...dims, descripcion: 'Sector público' } : dims;
      const rows = select === 'periodo' ? [{ periodo: '202602' }]
        : select.includes('valor') ? [{ periodo: '202602', valor: wages ? 300 : 200 }, { periodo: '202601', valor: 100 }]
        : [row];
      return new Response(JSON.stringify(rows));
    });
    const [ipc, real] = await loadCompare(['ipc', 'salarios-publicos-reales']);
    expect(ipc.values.get('202602')! / ipc.values.get('202601')!).toBeCloseTo(2);
    expect(real.values.get('202602')! / real.values.get('202601')!).toBeCloseTo(1.5);
    vi.unstubAllGlobals();
  });
});

import { byId, resolveSelection } from '../lib/series';

describe('encuestas de comercio', () => {
  it('arranca en la serie original, en índice, a precios constantes y en el total', () => {
    const base = { serie: 'Original', tipo_de_indicador: 'indice', tipo_de_precios: 'Constantes', jurisdiccion_nom: 'Total', grupo_de_articulos: 'Total' };
    const rows = [
      { ...base, jurisdiccion_nom: 'Chaco' }, { ...base, grupo_de_articulos: 'Bebidas' }, { ...base, tipo_de_precios: 'Corrientes' },
      { ...base, serie: 'Desestacionalizada' }, base
    ];
    const { selection } = resolveSelection(byId('supermercados'), { rows, labels: {}, latest: '202610', truncated: false }, {});
    expect(selection).toEqual({ serie: "Original", tipo_de_precios: "Constantes", jurisdiccion_nom: "Total", grupo_de_articulos: "Total" });
  });
  it('no usa el período de referencia como filtro en la encuesta de tendencia', () => {
    const ds = byId('tendencia-comercio');
    expect(ds.dims).not.toContain('periodo_referencia');
    expect(ds.fields).toContain('periodo_referencia');
  });
});

import { headlineRow, measuresFor, realSales, isTotal } from '../lib/surveys';

describe('encuestas: aperturas y deflactación', () => {
  const sales = { tipo_de_indicador: 'ventas', tipo_de_indicador_descripcion: 'Ventas', tipo_de_precios: 'Corrientes', unidad_de_medida: 'miles de pesos', serie: 'original', cuadro_web: '1', jurisdiccion_nom: 'Total', grupo_de_articulos: 'Total' };
  const rows = [sales, { ...sales, jurisdiccion_nom: 'Chaco' }, { ...sales, jurisdiccion_nom: 'Chaco', grupo_de_articulos: 'Bebidas' },
    { ...sales, tipo_de_precios: 'Constantes', tipo_de_indicador: 'indice' }, { ...sales, jurisdiccion_nom: '24 partidos del Gran Buenos Aires' }];
  it('abre por una columna dejando las demás en el total', () => {
    const [measure] = measuresFor(rows, 'jurisdiccion_nom');
    expect(measure.categories).toBe(2);
    expect(measuresFor(rows, 'grupo_de_articulos')).toEqual([]);
    expect(isTotal('Total 24 partidos')).toBe(false);
  });
  it('no toma otra serie cuando la pedida no está', () => {
    expect(headlineRow(rows, 'current')).toEqual(sales);
    expect(headlineRow(rows, 'adjusted')).toBeUndefined();
  });
  it('deflacta y no duplica cuadros', () => {
    const data = [{ periodo: '202601', jurisdiccion_nom: 'Chaco', cuadro_web: '1', valor: 100 }, { periodo: '202601', jurisdiccion_nom: 'Chaco', cuadro_web: '2', valor: 999 }];
    expect(realSales(data, 'jurisdiccion_nom', new Map([[2026 * 12, 2]])).categories.get('Chaco')!.get(2026 * 12)).toBe(50);
  });
});

import { answersByMonth } from '../lib/surveys';

describe('electrodomésticos y tendencia', () => {
  const base = { tipo_de_indicador_descripcion: 'Ventas', tipo_de_precios: 'corrientes', unidad_de_medida: 'miles de pesos', tipo_de_indicador: 'ventas', area_geografica_nom: 'Total', grupo_de_articulos: 'Línea blanca', articulo: 'Cocinas' };
  const units = { ...base, tipo_de_indicador: 'cantidad', tipo_de_indicador_descripcion: 'Cantidad', unidad_de_medida: 'unidades', grupo_de_articulos: 'Total', articulo: 'Total' };
  it('no trata las cantidades como pesos', () => {
    const found = measuresFor([{ ...base, grupo_de_articulos: 'Total', articulo: 'Total' }, units], 'tipo_de_indicador', true);
    expect(found.map(m => m.money)).toEqual([true, false]);
    expect(measuresFor([units], 'tipo_de_indicador')).toEqual([]);
  });
  it('abre por artículo aunque pertenezca a un grupo', () => {
    expect(measuresFor([base], 'articulo', true)[0].categories).toBe(1);
    const data = [{ ...base, articulo: 'Total', periodo: '202601', valor: 5 }];
    expect(realSales(data, 'articulo', null, ['grupo_de_articulos']).total).toBeNull();
  });
  it('arma las respuestas de una pregunta', () => {
    const row = { periodo: '202601', pregunta_respondida: 'P', respuesta_seleccionada: 'Sube', unidad_de_medida: 'porcentaje', valor: 40 };
    expect(answersByMonth([row, { ...row, pregunta_respondida: 'Q' }], 'P').get(2026 * 12)!.answers.get('Sube')).toBe(40);
  });
});
