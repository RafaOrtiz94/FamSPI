---
name: consumo-minimo
description: Reglas para gastar el mínimo de tokens en sesiones de FamSPI. Úsala al iniciar cualquier tarea larga (varias mejoras, E2E con Playwright, auditorías) y cuando el contexto pase de ~25 %. Cubre búsquedas acotadas, lectura parcial, ediciones en lote, Playwright sin snapshots grandes y cuándo cortar la sesión.
---

# Consumo mínimo de tokens — FamSPI

Cada llamada reenvía TODO el contexto acumulado: una sesión de 300k tokens cuesta 300k por llamada.
Lo que más gasta no es el código escrito, sino lo que se lee y la longitud de la sesión.

## 1. Sesión
- Una tarea grande = una sesión. Al cerrar un bloque (p. ej. "huecos de flujo" y luego "mejoras UI"), proponer `/compact` o una sesión nueva con un resumen corto.
- Contexto > 30 %: avisar al usuario y proponer cortar antes de seguir con otro bloque.
- No re-explorar lo que ya está en CONTEXT.md o en las skills de módulo: leerlos primero.

## 2. Búsquedas
- Grep SIEMPRE con `path` acotado (`backend/src/modules/<mod>`, `spi_front/src/modules/<area>`), nunca la raíz del repo.
- `head_limit` 20–40 y `output_mode: files_with_matches` para ubicar; `content` solo después, ya con el archivo concreto.
- El archivo `.ignore` de la raíz excluye los respaldos (`.codex-deploy-*`, `backups/`, `.playwright-mcp/`). No buscar dentro de ellos.
- Las consultas a la BD deben pedir solo las columnas necesarias; nada de `SELECT *` sobre tablas anchas, ni `console.table` de filas largas (usar `left(col, 80)`).

## 3. Lectura
- Read con `offset`/`limit` (≤ 80 líneas) alrededor de la línea encontrada; nunca archivos enteros grandes (`permisos.service.js`, `privatePurchases.service.js`, `equipmentPurchases.service.js`, `BusinessCaseWorkspace.jsx`).
- No volver a leer un archivo después de editarlo.
- Para entender un flujo largo, leer la función puntual (`sed -n "$(grep -n 'async fn' f | cut -d: -f1),+40p" f`), no el módulo.

## 4. Edición
- Varias ediciones en el mismo archivo: un solo script node (con soporte CRLF) o varios Edit en la misma respuesta, sin narrar cada uno.
- No reescribir archivos completos para cambios pequeños.

## 5. Playwright / E2E
- Evitar `browser_snapshot` de páginas completas (decenas de miles de tokens). Usar `browser_run_code_unsafe` / `browser_evaluate` para devolver solo el dato que se necesita (texto de un elemento, estado de un botón, conteo).
- Capturas solo como evidencia final, no para navegar.
- Datos de prueba por SQL/endpoint cuando la UI no es lo que se está probando.

## 6. Tests y comandos
- Correr solo las suites del módulo tocado y filtrar la salida: `npx jest <ruta> 2>&1 | tail -15`.
- Lint solo de los archivos tocados.

## 7. Respuestas
- Updates de una línea entre herramientas; el resumen final, compacto (tabla corta + pendientes).
- No repetir en el resumen lo que ya se dijo.
