# Series AR · Observatorio económico INDEC

Dashboard web con Next.js 14, TypeScript, Recharts y SheetJS. Preparado para GitHub y despliegue en Vercel.

## Funcionalidades de esta versión

- Cuatro tarjetas de indicadores destacados: IPC, EMAE, exportaciones y salarios. Cada tarjeta consulta el último período disponible y muestra un minigráfico.
- Explorador organizado por categorías estadísticas: precios, precios y canastas, construcción, actividad económica, industria, comercio exterior y trabajo e ingresos.
- Filtros por texto y columna, tipo de indicador, región, serie y rango anual cuando el endpoint dispone de esos campos.
- Gráfico histórico de hasta 1.000 observaciones por consulta, indicadores del último valor y variación contra la observación previa.
- Tabla de resultados con paginación de API, ordenamiento, CSV y Excel.
- Comparador de conjuntos: reescala cada serie a base 100 en su primera observación disponible. La comparación es de trayectorias relativas, no de niveles ni unidades.
- Catálogo de conjuntos con endpoint, campos y longitud de clave primaria.
- Referencia de signos convencionales del INDEC.
- Proxy backend: el token nunca se envía al navegador. Validación de campos, HTTPS, paginación máxima de 1.000 filas y timeout de 30 segundos.

## Catálogo incluido

Los 11 recursos incluidos se basan en los esquemas identificados en el material aportado: `ipc_nacional`, `valorizacion_canastas_cba_cbt`, `icc_precios_construccion`, `sipm_precios_mayoristas`, `indice_salarios`, `estimador-mensual-de-actividad-economica-sectores`, `ipi_manufacturero`, `ipi_minero`, `comercio_exterior_exportacion_bienes`, `comercio_exterior_importacion_bienes` y `comercio_exterior_nomenclaturas`.

El nombre del recurso EMAE se conserva del proyecto inicial, pero queda marcado como pendiente de confirmación contra la documentación autenticada. El sitio público del catálogo puede mostrar temporalmente cero resultados en su índice web, por lo que no se inventaron endpoints para completar otros temas (pobreza, EPH, ISAC, supermercados, turismo, etc.). Se incorporan cuando se disponga del identificador y esquema oficial de cada servicio.

## Requisito de conexión API-INDEC

1. Crear una cuenta gratuita en https://api.indec.gob.ar/register.
2. Obtener el token de acceso.
3. Consultar en la documentación de la cuenta la URL base REST exacta y el endpoint de cada conjunto.
4. Copiar `.env.example` a `.env.local` y completar:

```env
INDEC_API_BASE_URL=https://HOST-REST-OFICIAL/BASE
INDEC_API_TOKEN=TOKEN_PRIVADO
```

El proxy usa `Authorization: Bearer <token>`. El token vence automáticamente a los seis meses según las preguntas frecuentes del Catálogo API-INDEC. Nunca subir `.env.local` a GitHub.

## Desarrollo local

```bash
npm install
cp .env.example .env.local
npm run dev
```

Abrir http://localhost:3000.

Verificación estática:

```bash
npm run typecheck
npm run build
```

## Deploy en Vercel

1. Crear un repositorio GitHub y subir el contenido de esta carpeta.
2. En Vercel, importar el repositorio. Framework preset: Next.js.
3. En Settings → Environment Variables, agregar `INDEC_API_BASE_URL` e `INDEC_API_TOKEN` para Production y Preview según corresponda.
4. Ejecutar Deploy.

## Agregar un conjunto

Editar `lib/catalog.ts`. Cada dataset debe declarar `id`, `endpoint`, `fields`, `dateField`, `valueField`, `order` y `primaryKey`. `order` debe incluir la clave primaria completa indicada por INDEC para mantener paginación estable. La interfaz construye los filtros a partir de los campos declarados.

## Criterios estadísticos

- Se conservan los valores, unidades, dimensiones y signos que devuelve la API.
- No se convierten signos convencionales a cero ni se interpretan como valores numéricos.
- Las variaciones que muestra el tablero son cálculos propios sobre observaciones consecutivas; no reemplazan las tasas publicadas por INDEC.
- El comparador transforma cada serie a base 100 en su primer dato consultado; sirve para comparar evolución relativa, no magnitudes.
- Exportaciones e importaciones utilizan los campos `valor_FOB` y `valor_CIF`, respectivamente, expresados en dólares estadounidenses.
- El API devuelve como máximo 1.000 filas por respuesta; para más datos se utiliza `offset` con paginación estable.

## Fuente y licencia

Fuente primaria: Catálogo API-INDEC, https://api.indec.gob.ar/. El INDEC indica licencia Creative Commons CC BY-SA 4.0 y exige citar la fuente primaria.
