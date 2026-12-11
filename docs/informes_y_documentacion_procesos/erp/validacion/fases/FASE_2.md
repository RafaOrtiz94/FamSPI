# Registro de fase 2 · Auxiliares, tesorería, activos fijos y cierre

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Versión | `fam-erp` **sin commit**: migraciones ERP-003 y ERP-004, API, web y pruebas |
| Estado | **E2.1 a E2.5 construidos y probados en el ambiente local** (con plan borrador). E2.6 y las bajas de activos pendientes. Ninguna ejecución formal |

## 1. Qué se construyó

| Épica | Entregable | Estado |
|---|---|---|
| E2.1 | Terceros con cédula y RUC validados; cuentas por cobrar y por pagar con partidas abiertas, antigüedad por vencimiento, cobros y pagos como borrador, cruces totales y parciales (manual y automático), deshacer con motivo; control auxiliar = mayor | ✅ |
| E2.2 | Auxiliar de empleados (préstamos y anticipos) | ✅ (falta la integración de viáticos por liquidar con el SPI) |
| E2.3 | Cuentas bancarias, importación de extractos CSV con control de saldos y SHA-256, conciliación automática y manual, explicación de la diferencia, flujo de caja proyectado | ✅ (formato de extracto genérico; falta el de cada banco) |
| E2.4 | Registro de activos con depreciación acumulada migrada, tabla de depreciación en línea recta exacta, borrador mensual sin duplicados | ✅ · ❌ bajas y ventas (URS-ERP-FA-003) |
| E2.5 | Cierre mensual guiado (C13) y estados financieros con verificación de la ecuación contable (C14) | ✅ (formato oficial pendiente del plan firmado) |
| E2.6 | Saldos abiertos de clientes y proveedores migrados desde Oracle | ❌ Pendiente (requiere la Fase 0 y el acceso a Oracle) |

## 2. Validación realizada

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | Suite de la API: 4 archivos, **45 pruebas** (15 nuevas de la Fase 2, plan aislado con prefijo 7 y ejercicio 2033) | 45/45 PASS, estable en 3 corridas | `evidencias/fase2/OQ-ERP-F2_vitest_api_20261122T150118.json` |
| OQ | Recorrido en navegador con la contadora y el jefe contable: 21 capturas | PASS tras la observación DEV-ERP-004 | `evidencias/fase2/OQ-ERP-*.png` |
| OQ | Verificación en la base: C6 sin excepciones, auxiliar = mayor en las 4 cuentas de control, cruces cuadrados, saldos del extracto, mayor de activos = registro, 0 violaciones de C16, cuadre global | PASS | `evidencias/fase2/OQ-ERP-DB-002_verificacion_base_20261122T150118.log` |
| OQ | Tipos y compilación de producción | PASS | `evidencias/fase2/OQ-ERP-QA-002_tipos_y_compilacion_20261122T150118.log` |

**Casos controlados (pruebas automáticas):**

| Caso | Resultado |
|---|---|
| Cartera | Facturas de 1.150,00 y 300,00 y cobro de 400,00. Al 05/03/2033: 300,00 por vencer y 750,00 en 1–30 días. El cruce automático deja 750,00 y 300,00 |
| Banco | Saldo inicial 0 + 5.000,00 − 150,00 + 400,00 − 3,50 = 5.246,50. Se rechaza el saldo 5.250,00. La conciliación automática encuentra 3 de 4 y deja la comisión sin asiento |
| Activos | 1.000,00 en 3 meses = 333,33 + 333,33 + 333,34. Activo migrado con 300,00 al 31/01/2033: genera 100,00 desde marzo y nada antes del corte |
| Estados financieros | Ingresos 1.450,00, gastos 533,33, resultado 916,67; la ecuación contable cuadra |

**Recorrido (resumen):**

1. Pantalla de módulos con 9 disponibles.
2. Cartera por antigüedad.
3. La contadora registra un cobro, que queda como borrador hasta que lo contabiliza el jefe.
4. Cliente con su cruce registrado.
5. Proveedores y empleados.
6. Cédula inválida rechazada.
7. Extracto antes y después de la conciliación automática, con la comisión no registrada señalada.
8. Activos con saldo migrado, tabla de depreciación, borrador de depreciación y su contabilización.
9. Cruce parcial automático y deshacer con motivo.
10. Cierre guiado de noviembre: 4 de 6 controles, cierre bloqueado.
11. Estados financieros y flujo de caja.
12. Factura con cliente y vencimiento.

## 3. Desviaciones, observaciones y cambios

- **DEV-ERP-004** (menor): las partidas abiertas mostraban la descripción del asiento en lugar de la de la línea. Corregido con la migración ERP-004, sin editar ERP-003, que ya estaba aplicada.
- **CC-ERP-004:** construcción de la Fase 2 en el prototipo, más dos decisiones de diseño:
  - la sección de los estados financieros se define en las cuentas raíz (`fs_section`), no por el primer dígito del código;
  - los activos migrados llevan su depreciación acumulada de apertura.
- **Detectado en la revisión del código antes de ejecutar** (no llegó a ninguna ejecución):
  - el control de sobre-aplicación se evaluaba sin restar el importe nuevo, porque el disparador `BEFORE INSERT` todavía no ve la fila;
  - en la fórmula de la cuota faltaban paréntesis (`× (idx − 1)`).
- **Instrumento de prueba:**
  - el rol de la aplicación ni siquiera tiene permiso de UPDATE sobre las líneas de un cruce, así que se agregó la verificación con el dueño de la base para probar el disparador;
  - la lista de cierre de la prueba esperaba 1 de 1 cuotas, pero el activo migrado de la prueba nueva también deprecia en febrero: el control encontró 1 de 2, como corresponde, y se corrigió la expectativa.
- **Entorno:** la base local se recreó con los datos de demostración nuevos (solo local y ficticia).

## 4. Riesgos revisados

Nuevos R-16 a R-19 (VAL-ERP-03): cruces erróneos, extracto alterado, depreciación duplicada e identificación inválida. Todos con control implementado y probado (preliminar).

## 5. Pendientes

1. E2.6: saldos abiertos desde Oracle (requiere la Fase 0).
2. Bajas y ventas de activos.
3. Formato de extracto de cada banco.
4. Viáticos por liquidar desde el SPI.
5. Commit, etiqueta y OQ formal en staging; PQ con un cierre en paralelo.

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
