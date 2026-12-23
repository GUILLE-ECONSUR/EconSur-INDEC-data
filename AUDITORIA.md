# Auditoría de Series AR (versión 2.0 → 3.0)

## Errores críticos: mostraban datos incorrectos o los ocultaban

| # | Problema en la versión 2.0 | Corrección |
|---|---|---|
| 1 | El gráfico y las tarjetas mezclaban regiones, categorías e indicadores distintos en una sola línea. "Último dato" y "variación" comparaban filas sin relación. | Cada serie fija todas sus dimensiones antes de graficar. |
| 2 | El gráfico pedía 1.000 filas en orden ascendente: en tablas grandes mostraba las más antiguas. | Orden descendente sobre una serie única. |
| 3 | La tabla cortaba en 12 columnas: `valor` no se veía en IPC, canastas, ICC ni mayoristas. | Se muestran todas. |
| 4 | Todo texto terminado en `s`, `e`, `i`, `u`, `-` o `.` se marcaba como signo convencional (p. ej. "dato confidencial"). | Solo se interpreta la columna `observaciones`, con coincidencia exacta. |
| 5 | Un valor faltante se mostraba como `0`. | Se muestra `—`. |
| 6 | El comparador tomaba la primera fila de cada período y cada serie usaba una base distinta. | Serie definida y un mismo período base. |
| 7 | El filtro de serie enviaba `eq.original`; los clientes consultados indican que la API publica "Serie original". | Las opciones se leen de la API. |
| 8 | "Año desde" y "Año hasta" se pisaban entre sí. | Ambos se aplican. |
| 9 | "Actualizar" no recargaba la tabla. | Recarga tarjetas, series y tabla. |
| 10 | La búsqueda permitía columnas numéricas, que no admiten `ilike`. | Solo columnas de texto. |

## Seguridad y despliegue

- `next` 14 y `xlsx` 0.18.5 tenían vulnerabilidades (`npm audit`: 1 crítica y 2 altas). Ahora: Next 16, `write-excel-file` 4.1.1 y 0 vulnerabilidades.
- Sin caché, cada visita consumía cuota del token: se agregó caché de 1 hora.
- Faltaba `package-lock.json`: se agregó y la integración continua usa `npm ci` con Node 22.
- La URL base ya no es obligatoria (`https://api.indec.gob.ar/v1`).
- Se agregaron cabeceras de seguridad y mensajes claros para token vencido y límite de consultas.
- El CSV usa coma decimal; CSV y Excel descargan hasta 50.000 filas filtradas, no solo la página visible.

## Series agregadas (8)

`pobreza_eph`, `mercado_trabajo_eph`, `canasta-crianza`, EMAE nivel general, `redeterminacion_precios_contratos_obras_publicas`, población nacional, por jurisdicción y por departamento.

## Qué se verificó y qué no

- Verificado: chequeo de tipos, compilación de producción, `npm audit` y recorrido en navegador de los 19 conjuntos, descargas y comparador **contra una API simulada**.
- **No verificado: la API real de INDEC** (bloqueada en el entorno de trabajo y requiere tu token). URL, columnas y claves salen de copias de la especificación OpenAPI publicadas en clientes no oficiales
  ([jonymusky/indec-api-skill](https://github.com/jonymusky/indec-api-skill), [SantinoSpingola/indec-mcp](https://github.com/SantinoSpingola/indec-mcp), [julianmantel/indec-mcp](https://github.com/julianmantel/indec-mcp)).
- Antes de publicar, ejecutá `npm run verificar-api`.
- Revisá con datos reales: los totales de comercio exterior contra el informe ICA de un mes, y que aparezcan los selectores de rubro y país (dependen de cómo nombra las columnas el diccionario).

## Versión 8 (diciembre 2026)

Se implementaron las correcciones de prioridad 1 y 2, las optimizaciones y las seis funcionalidades propuestas (detalle en el README).

- Verificado: chequeo de tipos, 21 pruebas automáticas, compilación de producción, `npm audit` sin vulnerabilidades y recorrido en Chrome de las pantallas **contra una API simulada**.
- **No verificado: la API real de INDEC ni el despliegue en Vercel.**
- Revisá con datos reales: la balanza de un mes contra el informe ICA y los valores por kilo del comercio exterior.
