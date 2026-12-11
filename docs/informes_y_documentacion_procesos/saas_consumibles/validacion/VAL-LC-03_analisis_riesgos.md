# VAL-LC-03 · Análisis de riesgos (FMEA)

| Campo | Valor |
|---|---|
| Estado | Borrador 0.1 · 21/11/2026 · Revisión en cada cierre de fase |
| Método | FMEA: Severidad (S) × Probabilidad (P) × Detectabilidad (D), cada una de 1 a 5. **NPR = S × P × D** |
| Regla | NPR ≥ 40 o S = 5 → requisito **Crítica**, con prueba formal obligatoria. NPR de 15 a 39 → **Mayor**. NPR < 15 → **Menor** |

Escalas:

- **S:** 5 = pérdida o exposición de datos de otro cliente, o registro de lote falso; 4 = quiebre o vencido no detectado; 3 = pedido erróneo corregible; 2 = molestia operativa; 1 = cosmético.
- **P:** 5 = casi seguro sin control; 1 = remoto.
- **D:** 5 = no se detectaría; 1 = se detecta de inmediato.

| ID | Modo de falla | Efecto | S | P | D | NPR inicial | Controles (diseño / prueba) | P' | D' | NPR residual | Requisitos |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R-01 | Un cliente ve o modifica datos de otro | Exposición de datos comerciales; pérdida de confianza; incumplimiento LOPDP | 5 | 3 | 4 | 60 | RLS forzada; tenant desde el JWT; rol sin BYPASSRLS; FK compuestas; prueba de fuga en cada despliegue | 1 | 1 | 5 | SEC-001, INF-001 |
| R-02 | La app se conecta con un rol privilegiado (RLS anulada) | Igual que R-01 | 5 | 2 | 4 | 40 | Rol `lc_app_login`; verificación IQ `current_user` y `rolbypassrls` | 1 | 1 | 5 | INF-001 |
| R-03 | Movimiento de inventario editado o borrado | Trazabilidad por lote falsa | 5 | 2 | 4 | 40 | Trigger de inmutabilidad; reversas; auditoría | 1 | 2 | 10 | DI-001, DI-002 |
| R-04 | Duplicación por reintento (escaneo sin red, outbox) | Existencias y pedidos inflados | 4 | 4 | 3 | 48 | Idempotency-Key único; prueba de reenvío N veces | 1 | 1 | 4 | DI-003, PWA-001 |
| R-05 | Despacho del SPI que no llega a LabControl | Recepción faltante; existencias bajas falsas; pedido de más | 4 | 3 | 3 | 36 | Evento en la misma transacción; reintentos; conciliación nocturna `/changes` | 1 | 2 | 8 | INT-001, INV-001 |
| R-06 | Pedido mayor que el saldo del contrato | Pedido fuera de contrato | 4 | 3 | 2 | 24 | Saldo leído del SPI; límite en la UI; el SPI valida de nuevo | 1 | 1 | 4 | ORD-001, ORD-002 |
| R-07 | Cálculo del pedido sugerido erróneo | Quiebre o sobrestock | 4 | 3 | 3 | 36 | Fórmula probada con casos controlados; explicación visible; el cliente ajusta y aprueba | 2 | 2 | 16 | ORD-001 |
| R-08 | Escaneo asocia un GTIN al producto equivocado | Consumo y lote mal registrados | 4 | 3 | 3 | 36 | `gtin_map` con verificación de soporte; validación de lote y vencimiento contra el despacho | 2 | 2 | 16 | INV-003 |
| R-09 | Se cargan datos de pacientes desde el LIS | Incumplimiento LOPDP | 5 | 2 | 3 | 30 | Validador de columnas; solo totales; inspección del esquema | 1 | 1 | 5 | PRIV-001 |
| R-10 | Acceso no autorizado a cuenta de administrador | Cambios de configuración o pedidos fraudulentos | 5 | 2 | 3 | 30 | Doble factor; auditoría; alertas de acceso | 1 | 2 | 10 | SEC-002, SEC-003 |
| R-11 | API interna del SPI suplantada | Pedidos falsos en el SPI | 5 | 2 | 3 | 30 | OIDC + HMAC + marca de tiempo; lista de clientes habilitados | 1 | 1 | 5 | SEC-004 |
| R-12 | Pérdida de datos (falla o borrado) | Pérdida del historial de consumo | 5 | 2 | 2 | 20 | PITR de 7 días; respaldo diario; restauración mensual probada | 1 | 1 | 5 | CONT-001 |
| R-13 | Alerta crítica que no llega (push revocado, iOS sin instalar) | Quiebre no anticipado | 4 | 3 | 3 | 36 | Correo de respaldo; escalamiento; monitoreo de entrega; guía de instalación | 2 | 2 | 16 | ALR-001, PUSH-001 |
| R-14 | Conciliación con diferencias no detectadas | Consumo real falso → predicción errada | 4 | 3 | 4 | 48 | Consulta de conciliación automática diaria; PQ de un mes sin diferencias | 1 | 2 | 8 | INV-004, CONS-001 |
| R-15 | Cambio del método de medición para mejorar el número | Metas de precisión engañosas | 3 | 2 | 4 | 24 | Método M1 versionado; cambio con aprobación del GM y del SM | 1 | 1 | 3 | PRED-002 |
| R-16 | UI confusa: el usuario registra mal o no registra | Datos incompletos | 3 | 3 | 3 | 27 | Bocetos probados con usuarios; recepción en ≤ 3 toques; estados vacíos guiados | 2 | 2 | 12 | UI-001 |
| R-17 | Hora o fecha mal interpretada (zona horaria) | Vencimiento o consumo en el día equivocado | 3 | 2 | 3 | 18 | `timestamptz`/`date`; prueba en dos zonas | 1 | 2 | 6 | DI-004 |
| R-18 | Código generado por IA con defecto no detectado | Cualquiera de los anteriores | 4 | 3 | 3 | 36 | Revisión humana obligatoria; revisor senior; pruebas automatizadas; OQ formal | 2 | 2 | 16 | (transversal) |

**Conclusión de la Fase 0:** todos los riesgos con NPR inicial ≥ 40 o S = 5 tienen controles de diseño definidos y una prueba formal asignada. Los NPR residuales son estimaciones de diseño y **se confirman con la ejecución de la OQ y la PQ**. R-01 ya tiene ejecución preliminar exitosa (9/9).

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Calidad | | | |
