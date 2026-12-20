# Registro de fase 3 · Alertas, push y pedidos

| Campo | Valor |
|---|---|
| Fechas | Inicio 22/11/2026. Construcción técnica en curso |
| Versión | `fam-labcontrol` sobre `v0.2.0-oq` (`ceda3d0`) + cambios **sin commit** (migración LC-004). En el SPI: bridge con 3 rutas nuevas, también sin commit |
| Peso en el avance | 17 % · **Avance logrado: ≈ 8 %** (3 de 5 entregables completos y 2 parciales; se retiene 1/6 del peso hasta cumplir el criterio de salida) |
| Avance total del proyecto | **≈ 38 %** (F0 1 % + F1 14 % + F2 15 % + F3 8 %) |

## 1. Qué se construyó

| # | Entregable (plan §6) | Dónde | Estado |
|---|---|---|---|
| 1 | Motor de reglas: cobertura, consumo anómalo, vencimiento, estabilidad, pedido y contrato. Umbral, destinatarios, canales, horario y escalamiento, configurables por cliente | `migrations/LC-004`, `src/alerts/engine.ts`, `PUT /v1/alerts/rules/:type`, job `/v1/jobs/alerts`, web `Alerts.tsx` (Reglas) | ✅ |
| 2 | Despachador por canal: app, push (incluido iOS), correo; agrupación, distintivo y preferencias por usuario | `src/push/sender.ts`, `flushPush`, `/v1/push/*`, web `push.ts` y tarjeta "Activar avisos" | ⚠️ App, push, agrupación y distintivo (`badge_count`) listos. **Correo:** se registra como omitido hasta elegir proveedor. **Preferencias por usuario:** hoy cada usuario elige sus dispositivos; lo demás se configura por cliente y rol |
| 3 | Pedido sugerido con tope por saldo del SPI y explicación visible | `src/orders/suggest.ts`, `/v1/orders/suggestions/*`, web `Orders.tsx` ("¿Por qué esta cantidad?") | ✅ |
| 4 | Aprobación → pedido en el SPI; seguimiento en Pedidos | `sendSuggestion`, bridge `POST /processes/:id/orders` y `GET …/orders/:orderId`; el job de despachos actualiza saldo y estado | ✅ El despacho llega como recepción (Fase 2) |
| 5 | Copia de alertas a Famproject en el SPI | — | ❌ Pendiente: requiere una tabla y una ruta en el SPI (`POST /alerts` del contrato) |

**Criterio de salida de la Fase 3:**

| Condición | Estado |
|---|---|
| Un ciclo completo pedido → despacho → recepción desde LabControl en un piloto | ❌ Sin pilotos (D2), bridge sin desplegar (C1-6) y usuario técnico sin crear en el SPI |
| Push recibido en iPhone instalado y en Android; tasa de entrega ≥ 95 % | ❌ Requiere staging con HTTPS (C1-2) y dispositivos reales |

## 2. Validación realizada en la fase

**Todas las ejecuciones son preliminares:** el código de la Fase 3 no tiene commit ni etiqueta.

| Etapa | Prueba | Requisitos | Resultado | Evidencia |
|---|---|---|---|---|
| DQ | DQ-09 (diseño detallado) y re-ejecución de DQ-LC-INT-001 sobre el contrato v0.3.0 | ALR-001, PUSH-001, ORD-001/002 | Revisado por TI · contrato PASS (15 rutas, 4 POST con idempotencia) | `VAL-LC-05 §DQ-09`, `evidencias/fase3/DQ-LC-INT-001_reejecucion_contrato_v0.3.0.log` |
| OQ | Suite de la API (8 archivos, **101 pruebas**, 14 nuevas de la Fase 3) | ALR-001, PUSH-001a, ORD-001, ORD-002 y aislamiento | 101/101 PASS (estable en 3 corridas) | `evidencias/fase3/OQ-LC-F3_vitest_api_*.json` |
| OQ | Suite del bridge del SPI (**24 pruebas**, 7 nuevas) | ORD-002 | 24/24 PASS | `evidencias/fase3/OQ-LC-ORD-002_jest_spi_bridge_*.json` |
| OQ | Recorrido en navegador (compilación de producción, 390 px): centro de avisos, reglas, cálculo con explicación, ajuste, confirmación, envío, recálculo con lo que está en camino | ALR-001/002, ORD-001/002, UI-002 | PASS tras corregir 3 observaciones de UI (CC-LC-011) | `evidencias/fase3/OQ-LC-*.png` |
| OQ | Verificación en base: lo que recibió el SPI simulado, auditoría con usuario de cada paso y push programado para el fin del silencio | ORD-002, DI-002, ALR-001 | PASS | `evidencias/fase3/OQ-LC-ORD-002_03_verificacion_spi_y_auditoria_*.log` |

**Caso de cálculo controlado (prueba automática):**

- Datos: 10 aperturas en 30 días (1/3 de envase por día, σ = 0,471), 2 envases en stock, entrega de 7 días y nivel de servicio del 95 %.
- Cálculo: necesidad = 1/3 × 37 + 1,645 × 0,471 × √7 − 2 = **12,385**, que se redondea a 13 envases.
- Resultado: el contrato permite **10**, así que la sugerencia es 10 y la explicación lo dice.
- Se aprobaron 8. Al recalcular, LabControl descuenta esos 8 en camino y sugiere **5**.

**Calidad del código:**

- TypeScript estricto sin errores en la API y la web.
- ESLint del SPI limpio en los archivos tocados.
- Compilación de producción correcta.

## 3. Desviaciones, observaciones y cambios

- **CC-LC-010 (SPI):** bridge de saldo y pedidos, y contrato v0.3.0. La auditoría del código encontró que `createOrder` **siempre crea un pedido nuevo**; el diseño de la Fase 0 suponía otra cosa (corrección 2 del ADR-002).
- **CC-LC-011:** tres observaciones de UI (OQ-OBS-006 a 008), corregidas. Además, el máximo de cada línea se toma del SPI.
- **Defectos encontrados por las pruebas antes del recorrido** (no llegaron a ninguna ejecución formal):
  - parámetros de fecha sin tipo en SQL;
  - GROUP BY con llave compuesta (mismo caso de la Fase 2);
  - un choque de nombres en la respuesta del job de despachos.
- **Instrumento de prueba:**
  - Dos aserciones dependían de otros archivos de prueba, porque el job recorre todos los clientes. Se corrigieron para contar solo el cliente de la prueba.
  - Una fecha de prueba fija en el futuro hacía que el escalamiento se cumpliera de inmediato. Se cambió a la fecha del día.
- **Incidencias del entorno (no son defectos):**
  - Cuatro capturas salieron con el indicador de carga. Se tomaron durante la recarga en caliente de desarrollo o durante el medio segundo de verificación de sesión tras una recarga completa. Se midió la secuencia de carga: no hay una segunda carga. Las capturas se descartaron y se repitieron con la página estable.
  - Datos de demostración en la base local (aperturas repartidas en 30 días), marcados en la nota de cada movimiento. Solo sirven para ver el cálculo en pantalla.
  - Después de guardar la evidencia, los lotes de demostración `DEMO-F3` y `DEMO-G3` se renombraron en la base local a `71422097` y `G1204` (con el trigger de inmutabilidad desactivado y reactivado en la misma transacción, solo en desarrollo) para tomar capturas de presentación. La evidencia ya guardada conserva los nombres originales.

## 4. Riesgos revisados

| Riesgo | Cambio |
|---|---|
| Pedido duplicado en el SPI por reintentos | Mitigado: clave de idempotencia guardada en el bridge y en LabControl. Probado con un fallo y un reintento |
| Pedir más que el contrato | Mitigado en dos capas: tope en LabControl (400 `OVER_BALANCE`) y regla de excedente del SPI |
| Notificaciones molestas | Mitigado: sin repetición, agrupación de 15 min, horario de silencio por cliente |
| Push en iOS | Sin cambio: requiere la app instalada (guía en la tarjeta) y prueba en dispositivos reales |

## 5. Pendientes

1. Copia de alertas a Famproject en el SPI (entregable 5).
2. Elegir el proveedor de correo (entregable 2).
3. Crear en el SPI el usuario técnico de LabControl con rol de `FILE_EDIT_ROLES` (antes de habilitar un cliente).
4. Commit, etiqueta y OQ formal de la Fase 3.
5. Push en dispositivos reales y medición de la tasa de entrega (requiere C1-2).
6. Ciclo completo en un piloto (requiere D2 y C1-6).

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Sales Manager | | | |
