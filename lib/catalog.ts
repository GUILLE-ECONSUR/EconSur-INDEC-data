// Catálogo de los 19 servicios de la API-INDEC (https://api.indec.gob.ar/v1).
// Columnas y claves primarias según la especificación OpenAPI del catálogo.
// Los nombres distinguen mayúsculas: no normalizarlos.

export type Measure = { field: string; label: string; unit?: string };

export type Dataset = {
  id: string;
  title: string;
  category: string;
  description: string;
  endpoint: string;
  /** Columna temporal. Vacío = tabla de referencia sin serie. */
  dateField: string;
  primaryKey: string[];
  fields: string[];
  /** Columnas numéricas (no admiten búsqueda por texto). */
  numeric: string[];
  /** Columnas que identifican una serie, en el orden en que se eligen. */
  dims: string[];
  measures: Measure[];
  /** Apto para el comparador base 100 (series de nivel). */
  comparable?: boolean;
  /** Comercio exterior: se suman las filas por período en el servidor de INDEC. */
  aggregate?: boolean;
  notes?: string;
};

type Def = Omit<Dataset, 'numeric' | 'dims' | 'measures' | 'dateField'> &
  Partial<Pick<Dataset, 'numeric' | 'dims' | 'measures' | 'dateField'>>;

const cols = (s: string) => s.split(',');
const VALOR: Measure[] = [{ field: 'valor', label: 'Valor' }];

/** Tablas "largas": una fila por serie y período, con una sola columna `valor`. */
function long(d: Def & { dims: string[] }): Dataset {
  return { dateField: 'periodo', numeric: ['anio', 'mes', 'valor'], measures: VALOR, comparable: true, ...d };
}

const PRECIOS_PK = cols('clasificador,nivel,codigo,descripcion,periodo,anio,mes,indicador,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida');
const PRECIOS_FIELDS = [...PRECIOS_PK, 'valor', 'observaciones'];
const PRECIOS_DIMS = cols('region,clasificador,nivel,descripcion,codigo,indicador,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida');

const pct = (field: string, label: string): Measure => ({ field, label, unit: '%' });
const ars = (field: string, label: string): Measure => ({ field, label, unit: 'ARS' });

export const datasets: Dataset[] = [
  long({ id: 'ipc', title: 'Índice de Precios al Consumidor (IPC)', category: 'Precios', description: 'Nivel general, divisiones y aperturas por región.', endpoint: 'ipc_nacional', primaryKey: PRECIOS_PK, fields: PRECIOS_FIELDS, dims: PRECIOS_DIMS }),
  long({ id: 'canastas', title: 'Canastas básicas (CBA y CBT)', category: 'Precios', description: 'Valorización de la canasta básica alimentaria y total.', endpoint: 'valorizacion_canastas_cba_cbt', primaryKey: PRECIOS_PK, fields: PRECIOS_FIELDS, dims: PRECIOS_DIMS }),
  {
    id: 'crianza', title: 'Canasta de crianza', category: 'Precios', description: 'Costo mensual de bienes, servicios y cuidado por tramo de edad.', endpoint: 'canasta-crianza',
    dateField: 'Periodo', primaryKey: ['Periodo'], dims: [], comparable: true,
    fields: cols('anio,Mes,Periodo,bys_men1,cuid_men1,tot_men1,bys_1a3,cuid_1a3,tot_1a3,bys_4a5,cuid_4a5,tot_4a5,bys_6a12,cuid_6a12,tot_6a12'),
    numeric: cols('anio,Mes,bys_men1,cuid_men1,tot_men1,bys_1a3,cuid_1a3,tot_1a3,bys_4a5,cuid_4a5,tot_4a5,bys_6a12,cuid_6a12,tot_6a12'),
    measures: ([['men1', 'menores de 1 año'], ['1a3', '1 a 3 años'], ['4a5', '4 a 5 años'], ['6a12', '6 a 12 años']] as const)
      .flatMap(([k, edad]) => [ars(`tot_${k}`, `Total · ${edad}`), ars(`bys_${k}`, `Bienes y servicios · ${edad}`), ars(`cuid_${k}`, `Cuidado · ${edad}`)])
  },
  long({ id: 'sipm', title: 'Precios mayoristas (SIPM)', category: 'Precios', description: 'IPIM, IPIB e IPP: precios internos al por mayor, básicos y del productor.', endpoint: 'sipm_precios_mayoristas',
    primaryKey: cols('operativo,indicador,clasificador,nivel,codigo_apertura,descripcion,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida'),
    fields: cols('operativo,indicador,clasificador,nivel,codigo_apertura,descripcion,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida,valor,observaciones'),
    dims: cols('operativo,indicador,region,clasificador,nivel,descripcion,codigo_apertura,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida') }),

  {
    id: 'pobreza', title: 'Pobreza e indigencia (EPH)', category: 'Condiciones de vida', description: 'Incidencia en hogares y personas, 31 aglomerados urbanos. Semestral desde el 2.º semestre de 2016.', endpoint: 'pobreza_eph',
    dateField: 'periodo', primaryKey: cols('area_geografica_nom,periodo'), dims: ['area_geografica_nom'],
    fields: cols('area_geografica_nom,area_geografica_cod,periodo,anio,semestre,tasa_pobreza_personas,tasa_pobreza_hogares,tasa_indigencia_personas,tasa_indigencia_hogares,observaciones'),
    numeric: cols('area_geografica_cod,anio,semestre,tasa_pobreza_personas,tasa_pobreza_hogares,tasa_indigencia_personas,tasa_indigencia_hogares'),
    measures: [pct('tasa_pobreza_personas', 'Pobreza · personas'), pct('tasa_pobreza_hogares', 'Pobreza · hogares'), pct('tasa_indigencia_personas', 'Indigencia · personas'), pct('tasa_indigencia_hogares', 'Indigencia · hogares')]
  },
  {
    id: 'mercado-trabajo', title: 'Mercado de trabajo (EPH)', category: 'Trabajo e ingresos', description: 'Actividad, empleo, informalidad, desocupación y subocupación. Trimestral desde el 2.º trimestre de 2016.', endpoint: 'mercado_trabajo_eph',
    dateField: 'periodo', primaryKey: cols('area_geografica_nom,periodo'), dims: ['area_geografica_nom'],
    fields: cols('area_geografica_nom,area_geografica_cod,periodo,anio,trimestre,tasa_de_actividad,tasa_de_empleo,tasa_de_empleo_formal,tasa_de_empleo_informal,tasa_de_desocupacion,tasa_de_ocupacion_demandante,tasa_de_subocupacion,tasa_de_subocupacion_demandante,tasa_de_subocupacion_no_demandante,observaciones'),
    numeric: cols('area_geografica_cod,anio,trimestre,tasa_de_actividad,tasa_de_empleo,tasa_de_empleo_formal,tasa_de_empleo_informal,tasa_de_desocupacion,tasa_de_ocupacion_demandante,tasa_de_subocupacion,tasa_de_subocupacion_demandante,tasa_de_subocupacion_no_demandante'),
    measures: [pct('tasa_de_desocupacion', 'Desocupación'), pct('tasa_de_actividad', 'Actividad'), pct('tasa_de_empleo', 'Empleo'), pct('tasa_de_empleo_formal', 'Empleo formal'), pct('tasa_de_empleo_informal', 'Empleo informal'), pct('tasa_de_ocupacion_demandante', 'Ocupados demandantes'), pct('tasa_de_subocupacion', 'Subocupación'), pct('tasa_de_subocupacion_demandante', 'Subocupación demandante'), pct('tasa_de_subocupacion_no_demandante', 'Subocupación no demandante')],
    notes: 'Las tasas de actividad y empleo se calculan sobre la población total; desocupación y subocupación, sobre la población económicamente activa.'
  },
  long({ id: 'salarios', title: 'Índice de salarios', category: 'Trabajo e ingresos', description: 'Salarios del sector privado registrado, no registrado y público.', endpoint: 'indice_salarios',
    primaryKey: cols('clasificador,nivel,codigo,descripcion,periodo,anio,mes,indicador,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida'),
    fields: cols('clasificador,nivel,codigo,descripcion,periodo,anio,mes,indicador,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida,valor,observaciones'),
    dims: cols('clasificador,nivel,descripcion,codigo,indicador,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida') }),

  long({ id: 'emae', title: 'EMAE · Nivel general', category: 'Actividad económica', description: 'Actividad económica mensual: original, desestacionalizada y tendencia-ciclo.', endpoint: 'estimador-mensual-de-actividad-economica-nivel-general',
    primaryKey: cols('tipo_de_indicador_descripcion,anio,mes,periodo,tipo_de_indicador'),
    fields: cols('periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,valor,observaciones'),
    dims: cols('tipo_de_indicador,tipo_de_indicador_descripcion') }),
  long({ id: 'emae-sectores', title: 'EMAE · Sectores', category: 'Actividad económica', description: 'Actividad económica mensual por sector.', endpoint: 'estimador-mensual-de-actividad-economica-sectores',
    primaryKey: cols('anio,mes,codigo,descripcion,periodo,tipo_de_indicador'),
    fields: cols('codigo,descripcion,periodo,anio,mes,tipo_de_indicador,valor,observaciones'),
    dims: cols('descripcion,codigo,tipo_de_indicador') }),

  long({ id: 'ipi-manufacturero', title: 'Producción industrial manufacturera (IPI)', category: 'Industria y minería', description: 'Producción industrial por rama y serie estadística.', endpoint: 'ipi_manufacturero',
    primaryKey: cols('periodo,indicador,cuadro_web,codigo_CLaNAE_2004,descripcion,serie,tipo_de_indicador'),
    fields: cols('periodo,anio,mes,indicador,cuadro_web,codigo_CLaNAE_2004,descripcion,serie,tipo_de_indicador,unidad_de_medida,valor'),
    dims: cols('indicador,cuadro_web,descripcion,codigo_CLaNAE_2004,serie,tipo_de_indicador') }),
  long({ id: 'ipi-minero', title: 'Producción industrial minera', category: 'Industria y minería', description: 'Series original, desestacionalizada y tendencia-ciclo.', endpoint: 'ipi_minero',
    primaryKey: cols('periodo,anio,mes,indicador,cuadro_web,codigo_ClaNAE_2010,codigo_CPC_2_1,serie,descripcion,tipo_de_indicador,unidad_de_medida'),
    fields: cols('periodo,anio,mes,indicador,cuadro_web,codigo_ClaNAE_2010,codigo_CPC_2_1,serie,descripcion,tipo_de_indicador,unidad_de_medida,valor'),
    dims: cols('indicador,cuadro_web,descripcion,codigo_ClaNAE_2010,codigo_CPC_2_1,serie,tipo_de_indicador,unidad_de_medida') }),

  long({ id: 'icc', title: 'Costo de la construcción (ICC)', category: 'Construcción', description: 'Materiales, mano de obra y gastos generales.', endpoint: 'icc_precios_construccion',
    primaryKey: cols('indicador,codigo_apertura,codigo_CPC_1,clasificador,nivel,descripcion,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida'),
    fields: cols('indicador,codigo_apertura,codigo_CPC_1,clasificador,nivel,descripcion,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida,valor,observaciones'),
    dims: cols('indicador,region,clasificador,nivel,descripcion,codigo_apertura,codigo_CPC_1,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida') }),
  long({ id: 'redeterminacion', title: 'Redeterminación de precios de obra pública', category: 'Construcción', description: 'Índices para redeterminar contratos de obras públicas.', endpoint: 'redeterminacion_precios_contratos_obras_publicas',
    primaryKey: cols('indicador,operativo,inciso,descripcion_inciso,codigo_apertura,clasificador,nivel,descripcion,origen,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida'),
    fields: cols('indicador,operativo,inciso,descripcion_inciso,codigo_apertura,codigo_CPC_1,codigo_CIUU_3,clasificador,nivel,descripcion,origen,periodo,anio,mes,tipo_de_indicador,tipo_de_indicador_descripcion,region,unidad_de_medida,valor,observaciones'),
    dims: cols('operativo,indicador,region,inciso,descripcion_inciso,clasificador,nivel,descripcion,codigo_apertura,origen,tipo_de_indicador,tipo_de_indicador_descripcion,unidad_de_medida') }),

  {
    id: 'exportaciones', title: 'Exportaciones de bienes', category: 'Comercio exterior', description: 'Exportaciones por rubro, subrubro y país de destino.', endpoint: 'comercio_exterior_exportacion_bienes',
    dateField: 'Periodo', aggregate: true, comparable: true,
    primaryKey: cols('Anio,Mes,Periodo,rubro_cod,subrubro_cod,pais_cod'),
    fields: cols('Anio,Mes,Periodo,rubro_cod,subrubro_cod,pais_cod,valor_FOB,Peso_Neto'),
    numeric: cols('Anio,Mes,valor_FOB,Peso_Neto'), dims: cols('rubro_cod,subrubro_cod,pais_cod'),
    measures: [{ field: 'valor_FOB', label: 'Valor FOB', unit: 'USD' }, { field: 'Peso_Neto', label: 'Peso neto', unit: 'kg' }],
    notes: 'Los totales suman las filas publicadas. Las celdas bajo secreto estadístico no tienen valor, por lo que el total puede ser inferior al oficial.'
  },
  {
    id: 'importaciones', title: 'Importaciones de bienes', category: 'Comercio exterior', description: 'Importaciones por uso económico, categoría y país de origen.', endpoint: 'comercio_exterior_importacion_bienes',
    dateField: 'Periodo', aggregate: true, comparable: true,
    primaryKey: cols('Anio,Mes,Periodo,uso_economico_cod,gce_cod,pais_cod'),
    fields: cols('Anio,Mes,Periodo,uso_economico_cod,gce_cod,pais_cod,valor_CIF,peso_neto'),
    numeric: cols('Anio,Mes,valor_CIF,peso_neto'), dims: cols('uso_economico_cod,gce_cod,pais_cod'),
    measures: [{ field: 'valor_CIF', label: 'Valor CIF', unit: 'USD' }, { field: 'peso_neto', label: 'Peso neto', unit: 'kg' }],
    notes: 'Las importaciones se valúan CIF y las exportaciones FOB: no son estrictamente comparables.'
  },
  { id: 'nomenclaturas', title: 'Nomenclaturas de comercio exterior', category: 'Comercio exterior', description: 'Diccionario de códigos y descripciones.', endpoint: 'comercio_exterior_nomenclaturas', dateField: '', primaryKey: cols('nombre_columna,codigo'), fields: cols('nombre_columna,codigo,codigo_descripcion'), numeric: [], dims: [], measures: [] },

  {
    id: 'poblacion-nacional', title: 'Proyección de población nacional', category: 'Población', description: 'Población por sexo y edad simple, 2022–2040.', endpoint: 'proyecciones_poblacion_nacional_2022_2040',
    dateField: 'fecha', primaryKey: cols('edad,sexo_cod,fecha'), fields: cols('fecha,edad,sexo_cod,sexo_nom,poblacion'),
    numeric: cols('fecha,edad,poblacion'), dims: cols('sexo_nom,sexo_cod,edad'), measures: [{ field: 'poblacion', label: 'Población', unit: 'personas' }], notes: 'Son proyecciones, no observaciones.'
  },
  {
    id: 'poblacion-jurisdiccion', title: 'Proyección de población por jurisdicción', category: 'Población', description: 'Población por jurisdicción, sexo y grupo de edad, 2022–2040.', endpoint: 'proyecciones_poblacion_jurisdiccion_2022_2040',
    dateField: 'fecha', primaryKey: cols('jurisdiccion_cod,sexo_cod,edad_cod,fecha'), fields: cols('fecha,jurisdiccion_cod,jurisdiccion_nom,sexo_cod,sexo_nom,edad_cod,edad_nom,poblacion'),
    numeric: ['poblacion'], dims: cols('jurisdiccion_nom,jurisdiccion_cod,sexo_nom,sexo_cod,edad_nom,edad_cod'), measures: [{ field: 'poblacion', label: 'Población', unit: 'personas' }], notes: 'Son proyecciones, no observaciones.'
  },
  {
    id: 'poblacion-departamento', title: 'Estimación de población por departamento', category: 'Población', description: 'Población por departamento y sexo, 2022–2035.', endpoint: 'estimaciones_poblacion_departamento_2022_2035',
    dateField: 'fecha', primaryKey: cols('departamento_cod,sexo_cod,fecha'), fields: cols('fecha,jurisdiccion_cod,jurisdiccion_nom,departamento_cod,departamento_nom,rmba,sexo_cod,sexo_nom,poblacion'),
    numeric: ['poblacion'], dims: cols('jurisdiccion_nom,departamento_nom,departamento_cod,sexo_nom,sexo_cod'), measures: [{ field: 'poblacion', label: 'Población', unit: 'personas' }], notes: 'Son estimaciones, no observaciones.'
  }
];

export const categories = ['Todas', ...Array.from(new Set(datasets.map(d => d.category)))];

export const conventionalSigns: Record<string, string> = {
  '*': 'Dato provisorio', '**': 'Dato preliminar', e: 'Dato estimado por extrapolación o proyección', i: 'Dato estimado por imputación', u: 'Dato de calidad inferior al estándar', '-': 'Cero absoluto', '.': 'Dato no registrado', '...': 'Dato no disponible a la fecha de presentación', '///': 'Dato que no corresponde presentar', s: 'Dato confidencial por secreto estadístico'
};
