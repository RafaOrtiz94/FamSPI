# VAL-ERP-08 · Protocolo de cualificación de desempeño (PQ)

| Campo | Valor |
|---|---|
| Estado | **Pendiente.** Requiere el plan de cuentas firmado, saldos iniciales desde Oracle y la interfaz contable (E1.5 y E1.6) |
| Responsable de aprobación | Finance Business Operations Head |

## Diseño

Cierre de prueba en paralelo con Oracle durante un mes real:

- saldos iniciales migrados;
- asientos importados desde Oracle y generados en el ERP;
- conciliación automática por cuenta y período.

**Criterio:** 0 diferencias sin explicar, con el balance de comprobación del ERP igual al de Oracle, firmado por el FBOH. La puerta de estabilización exige 2 cierres seguidos sin diferencias (plan §6).

## Pruebas y estado (generado desde requisitos.yaml)

<!-- TABLA:PQ -->
| Prueba | Requisito | Criterio de aceptación | Estado | Evidencia |
|---|---|---|---|---|
| PQ-ERP-001 (cierre de prueba) | URS-ERP-PQ-001 | 0 diferencias sin explicar al cierre de prueba, firmado por el FBOH. | Pendiente | – |
| PQ-ERP-INV-001 | URS-ERP-INV-009 | Toma física real = ERP; Logística opera un mes sin CSV; dictamen de Calidad. | Pendiente | – |
| PQ-ERP-SRI-R-001 | URS-ERP-SRI-R-007 | Un TXT real del mes se importa y todas sus claves quedan autorizadas o con su motivo. | Pendiente | – |
| PQ-ERP-CRE-001 | URS-ERP-CRE-007 | Correo real recibido por un cliente piloto; política firmada; SPI con la bandera activa en staging. | Pendiente | – |
<!-- /TABLA:PQ -->
