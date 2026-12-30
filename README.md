# Series AR · Observatorio económico INDEC

Tablero web (Next.js 16, React 19, TypeScript) sobre los **19 servicios** de la [API-INDEC](https://api.indec.gob.ar/datasets).

## Versión 8.4

- Electrodomésticos: barras horizontales por tipo de indicador, área geográfica, grupo de artículos, artículo, canal de venta y medio de pago. Los montos en pesos se deflactan por IPC Nacional; las cantidades no.
- Tendencia de negocios · Comercio: gráfico de torta del porcentaje de respuesta, con selector de sector encuestado, pregunta y mes.

## Versión 8.3

- Tablero de coyuntura: ventas a precios constantes y corrientes (con variación real) de supermercados, autoservicios mayoristas y centros de compras; ventas de electrodomésticos; índice de confianza de la encuesta de tendencia por sector.
- Supermercados, autoservicios mayoristas y centros de compras: barras horizontales con la variación real (deflactada por IPC Nacional) del último mes, del acumulado del año o entre fechas, por cada apertura.

## Versión 8.2

- Categoría nueva "Comercio y servicios": supermercados, autoservicios mayoristas, centros de compras, electrodomésticos y tendencia de negocios del comercio.
- En ellas: filtros, selector de fechas, medias móviles de 3 y 12 meses, base 100, ajuste por IPC de los montos corrientes y descargas.

## Versión 8.1

- Botón para contraer las tarjetas de "Últimos datos publicados".
- Exportaciones e importaciones: selector de fechas y medias móviles de 3 y 12 meses.
- Balanza y precios y cantidades: suma móvil de 3 meses. En la balanza se corrigieron los selectores de tipo de gráfico y etiquetas.
- Comparador: se agregan salarios privados registrados y públicos, mano de obra del ICC, precios mayoristas y canasta básica total en términos reales (IPC Nacional). Se quitan EMAE sectores, canasta de crianza y redeterminación.

## Versión 8

**Pantallas y funciones nuevas**
- **Tablero de coyuntura:** los indicadores principales en una tabla, con descarga CSV y Excel.
- **Balanza comercial:** exportaciones (FOB), importaciones (CIF), saldo y saldo por país.
- **Precios y cantidades del comercio:** valor, peso neto y valor por kilo. El valor unitario no es un índice de precios.
- **Poder de compra:** salarios deflactados por la canasta básica total o por la canasta de crianza.
- **Informe:** "Agregar al informe" en cada gráfico y descarga de un ZIP con los PNG, las planillas CSV y un índice.
- **Enlaces compartibles:** vista, filtros y fechas quedan en la dirección ("Copiar enlace").
- **Tasas laborales** en puntos porcentuales, aporte del "resto" en el EMAE y selector de período para ver series discontinuadas.

**Correcciones**
- Los aportes del EMAE usan la misma escala en los dos ejes; las columnas del ICC muestran todos los nombres.
- El proxy rechaza parámetros desconocidos y limita consultas por IP (1200 por minuto; X-13: 120). El contador vive en cada instancia del servidor: para un límite global, agregá una regla en Vercel Firewall.
- "Actualizar" vuelve a consultar y se muestra la hora de la consulta a INDEC.

**Mantenimiento**
- Pruebas automáticas (`npm test`) y revisión en GitHub Actions (`.github/workflows/ci.yml`).

## Versión 7

- **Laboratorio · X-13**: serie desestacionalizada o tendencia-ciclo calculada en el servidor (`app/api/x13`) con X-13ARIMA-SEATS (`bin/x13ashtml`, ver `bin/LEEME.txt`). Configuración por defecto: transformación y modelo automáticos, días hábiles de Argentina, atípicos AO/LS/TC, filtro 3x5 y Henderson 13. Si se deflacta, X-13 se aplica sobre la serie real. No requiere variables de entorno.
- **Comercio exterior**: cada barra muestra la variación % contra el período anterior (mes, 12 meses previos o mismo acumulado del año anterior) y se puede ordenar por esa variación.

## Versión 6: gráficos de barras horizontales

- **Comercio exterior**: "Exportaciones por rubro, subrubro y país" e "Importaciones por rubro, subrubro y país" (en importaciones INDEC publica uso económico y gran categoría económica). Período: último mes, últimos 12 meses o acumulado del año.
- **EMAE · Nivel general**: variación acumulada o aporte de cada sector. El aporte es un cálculo propio: ponderación 2004 del sector × cambio de su índice ÷ índice general del período base; el resto corresponde a impuestos netos de subsidios y ajustes. Las ponderaciones están en `lib/breakdown.ts`.
- **IPI manufacturero y minero**: variación de cada componente en el período elegido.

Todos se exportan como PNG a 300 ppp (con alto según la cantidad de barras) y CSV.

## Publicar en Vercel

1. Registrate en <https://api.indec.gob.ar>, verificá el correo y generá el token en **Gestionar la cuenta**. Se muestra una sola vez; vence a los 180 días. Generar otro anula el anterior.
2. Probá la conexión en tu computadora (Node 22.18 o superior):
   ```bash
   npm ci
   cp .env.example .env.local   # completar INDEC_API_TOKEN
   npm run verificar-api        # debe terminar sin errores
   npm run dev                  # http://localhost:3000
   ```
3. Subí el proyecto a GitHub (nunca `.env.local`).
4. En Vercel: **Add New → Project → Import**. Framework: Next.js.
5. En **Environment Variables** agregá `INDEC_API_TOKEN` (Production y Preview). Marcalo como *Sensitive*.
6. **Deploy**. Si cambiás el token, hay que volver a desplegar.

## Servicios integrados

| Categoría | Endpoints |
|---|---|
| Precios | `ipc_nacional`, `valorizacion_canastas_cba_cbt`, `canasta-crianza`, `sipm_precios_mayoristas` |
| Condiciones de vida | `pobreza_eph` |
| Trabajo e ingresos | `mercado_trabajo_eph`, `indice_salarios` |
| Actividad | `estimador-mensual-de-actividad-economica-nivel-general`, `estimador-mensual-de-actividad-economica-sectores` |
| Industria y minería | `ipi_manufacturero`, `ipi_minero` |
| Construcción | `icc_precios_construccion`, `redeterminacion_precios_contratos_obras_publicas` |
| Comercio exterior | `comercio_exterior_exportacion_bienes`, `comercio_exterior_importacion_bienes`, `comercio_exterior_nomenclaturas` |
| Población | `proyecciones_poblacion_nacional_2022_2040`, `proyecciones_poblacion_jurisdiccion_2022_2040`, `estimaciones_poblacion_departamento_2022_2035` |

## Laboratorio de análisis

- **Series:** hasta 6, de cualquier conjunto, con sus filtros.
- **Transformaciones:** deflactar por IPC (solo series en pesos o índices de precios), promedio móvil, variación intermensual, interanual, acumulada contra diciembre, acumulado del año contra igual tramo anterior, índice con base elegible.
- **Frecuencia:** original, trimestral o anual (promedio; suma en comercio exterior). Solo períodos completos.
- **Gráfico:** dos ejes. La configuración se guarda en el navegador de cada usuario.
- **Descargas:** resultados en CSV o Excel, detalle de fuentes y base completa de cada conjunto.

Valor real = nominal × IPC(período base) / IPC(período). El IPC nacional comienza en diciembre de 2016.

Las series desestacionalizadas que publica INDEC (EMAE, IPI) siguen disponibles; X-13 del laboratorio es un cálculo propio y puede diferir de ellas.

## Gráficos

- **Tipos por serie:** línea continua, con marcadores o discontinua; área, apilada o 100%; columnas, apiladas o 100%.
- **Etiqueta:** último valor, máximo y mínimo. Si el último coincide con uno de ellos, se muestra solo el último.
- **Base 100:** en la fecha que ingreses. Si la serie no tiene ese dato, usa el siguiente y lo avisa.
- **PNG a 300 ppp:** página (17 cm) o media página (10 cm), con fondo claro, ejes negros, sin título y "Fuente: EconSur en base a INDEC". Insertalo en el documento sin agrandarlo ni achicarlo para conservar el tamaño de letra.
- **Temas:** claro, intermedio y oscuro. No afectan el PNG.

## Cómo funciona

- El navegador consulta `/api/indec/[dataset]`; el servidor agrega el token, valida columnas y cachea cada respuesta 1 hora en la CDN.
- Las series disponibles se leen de la API (combinaciones del último período). Para una serie discontinuada, elegí un mes en "Series publicadas en".
- Comercio exterior suma filas por período con las funciones de agregación de la API. Las celdas bajo secreto estadístico no se suman.
- Para agregar un conjunto, editá `lib/catalog.ts`.

## Limitaciones

- El proxy es público: cualquier visitante consume la cuota de tu token. El límite por IP es parcial; para un sitio con tráfico, activá en Vercel Firewall una regla sobre `/api/*` o protegé el despliegue.
- El tablero no reemplaza las publicaciones oficiales. Cotejá cifras clave con los informes técnicos.

## Fuente y licencia

INDEC, Catálogo API-INDEC. Licencia Creative Commons CC BY-SA 4.0, salvo contenidos indicados.
