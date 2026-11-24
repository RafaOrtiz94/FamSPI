# Registro de fase 4 · Maestros e inventario por lote (GxP)

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Versión | `fam-erp` **sin commit**: migración ERP-007, módulo de inventario de la API, pantallas de existencias, lotes, movimientos, kardex, toma física y maestros |
| Orden del plan | En producción entra después del acta de estabilización contable. Este avance es de prototipo |
| Estado | **Construido y probado en el ambiente local.** Pendiente para su mes o para producción (CC-ERP-006): validación GxP con Calidad, migración del inventario real, reemplazo del CSV del SPI, equivalencia con los 6 catálogos reales |

## 1. Qué se construyó

| Épica del plan | Estado |
|---|---|
| Producto único con equivalencias a los catálogos del SPI | ✅ Tabla de equivalencias (fuente + código); la carga real con los 6 catálogos, diferida |
| Bodegas y ubicaciones | ✅ Con temperatura |
| Lotes con estados (cuarentena, liberado, bloqueado, vencido) | ✅ Nacen en cuarentena; Calidad libera o bloquea con motivo; la automatización marca los vencidos |
| Movimientos inmutables de doble entrada | ✅ Sin negativos, serializados por producto |
| FEFO | ✅ Sugerencia y despacho automático |
| Toma física | ✅ Foto, conteo, aprobación de otra persona y ajuste con asiento |
| Kardex valorado con costo promedio ponderado | ✅ Exacto, con el residuo en la última salida |
| Asientos de inventario | ✅ En borrador; kardex = mayor verificado a diario |
| Reemplazo del CSV en `product-inventory` | ❌ Diferido (requiere producción y un mes de operación de Logística) |

## 2. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | Suite de la API: 7 archivos, **71 pruebas** (9 de inventario) | 71/71 PASS, también en 6 órdenes aleatorios | `evidencias/fase4/OQ-ERP-F4_vitest_api_20261122T161307.json`, `evidencias/fase4/OQ-ERP-QA-004_tipos_compilacion_orden_20261122T161307.log` |
| OQ | Recorrido con Bodega, Calidad y el jefe contable: 14 capturas | PASS tras DEV-ERP-009 y 010 | `evidencias/fase4/OQ-ERP-INV-*.png` |
| OQ | Verificación en la base: 0 negativos, 0 despachos indebidos, kardex = suma de movimientos = mayor (111.800,00), estados con motivo y usuario, toma aprobada por otra persona | PASS | `evidencias/fase4/OQ-ERP-DB-004_verificacion_base_20261122T161307.log` |

**Caso de la demostración:**

| Movimiento | Importe |
|---|---|
| Saldo inicial migrado (igual a la cuenta del mayor) | 113.800,00 |
| Recepción del lote ALB2709B: 120 × 63,00 | + 7.560,00 |
| Despacho FEFO de 180 kits de glucosa: 150 del lote que vence en diciembre y 30 del de marzo, a 52,00 | − 9.360,00 |
| Toma física con 2 controles de menos, a 100,00 | − 200,00 |
| **Kardex = mayor** | **111.800,00** |

## 3. Desviaciones y cambios

- **DEV-ERP-009 (mayor):** los roles nuevos (bodega y calidad) no podían leer los centros de costo, las cuentas ni sus avisos (403). Sin centro de costo, el asiento de un despacho habría fallado. Se amplió el acceso de lectura y se agregó una prueba de regresión.
- **DEV-ERP-010 (menor):**
  - el botón "Iniciar conteo" podía pulsarse antes de cargar las bodegas y enviaba una bodega vacía;
  - el mensaje de error de validación llegaba en inglés;
  - el título decía "Nueva despacho".

  Se corrigieron; los mensajes de validación ahora se configuran en español.
- **CC-ERP-007:** construcción de la Fase 4 en el prototipo, con dos roles nuevos: bodega y calidad.

## 4. Riesgos

Nuevos R-25 a R-27 (VAL-ERP-03): despacho de un lote no liberado o vencido, kardex que no cuadra con el mayor, y equivalencias erróneas con el SPI.

## 5. Pendientes diferidos (CC-ERP-006)

1. IQ/OQ/PQ GxP con Calidad contra la resolución ARCSA vigente (URS-ERP-INV-009).
2. Migración del inventario real, equivalencia con los 6 catálogos del SPI y fin del CSV.
3. Política de costeo D4 firmada (hoy, promedio ponderado en borrador).

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Jefe de Logística | | | |
| Calidad | | | |
| Finance Business Operations Head | | | |
