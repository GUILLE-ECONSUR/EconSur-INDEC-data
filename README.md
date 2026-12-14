# Series AR · Observatorio económico INDEC

Tablero web (Next.js 16, TypeScript, Recharts) sobre los **19 servicios** de la [API-INDEC](https://api.indec.gob.ar/datasets).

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
- Las series disponibles se leen de la API (combinaciones del último período). Las series discontinuadas se ven en la tabla, con "Solo la serie elegida" desactivado.
- Comercio exterior suma filas por período con las funciones de agregación de la API. Las celdas bajo secreto estadístico no se suman.
- Para agregar un conjunto, editá `lib/catalog.ts`.

## Limitaciones

- El proxy es público: cualquier visitante consume la cuota de tu token. Para un sitio con tráfico, activá en Vercel una regla de *rate limiting* sobre `/api/indec/*` o protegé el despliegue.
- El tablero no reemplaza las publicaciones oficiales. Cotejá cifras clave con los informes técnicos.

## Fuente y licencia

INDEC, Catálogo API-INDEC. Licencia Creative Commons CC BY-SA 4.0, salvo contenidos indicados.
