# VAL-LC-02 · Especificación de requisitos de usuario (URS)

| Campo | Valor |
|---|---|
| Versión | 0.7 · 2026-11-22 |
| Estado | Borrador por aprobar |
| Fuente | Generado desde `registros/requisitos.yaml`. No editar a mano |
| Requisitos | 34 (17 críticos; 27 de integridad de datos) |

## Seguridad

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-SEC-001 | El sistema debe impedir que un usuario de un cliente lea, cree, modifique o elimine datos de otro cliente, también ante errores del programa. | Crítica | Sí | OQ | Prueba de fuga con 9 casos PASS y 0 tablas con tenant_id sin RLS forzada, en cada despliegue. | Plan §1 regla 1; Propuesta §7.2 |
| URS-LC-SEC-002 | El sistema debe exigir doble factor de autenticación a los administradores del cliente y al personal de Famproject. | Crítica | Sí | OQ | Un administrador sin segundo factor no puede iniciar sesión; evento registrado. | Propuesta §7.2 |
| URS-LC-SEC-003 | El sistema debe asignar permisos por rol (administrador, jefe de laboratorio, analista, bodega, lectura y roles de Famproject) y negar toda acción no permitida. | Crítica | Sí | OQ | Matriz rol × acción probada; toda acción no permitida responde 403 y se registra. | Modelo de configuración §Roles |
| URS-LC-SEC-004 | La comunicación con el SPI debe autenticarse con token OIDC de la cuenta de servicio y firma HMAC, rechazando firmas inválidas o de más de 5 minutos. | Crítica | Sí | OQ | Peticiones sin token, con firma inválida o vencida reciben 401; cliente no habilitado recibe 403. | ADR-002 §2 |

## Privacidad

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-PRIV-001 | El sistema no debe recibir ni almacenar datos de pacientes; el conector del LIS debe rechazar archivos con columnas de identificación. | Crítica | Sí | OQ | Archivo con columnas de identificación es rechazado y registrado; esquema de base sin columnas de paciente (inspección). | Propuesta §8; Acuerdo de datos §3 |

## Integridad de datos

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-DI-001 | Los movimientos de inventario deben ser inmutables; una corrección debe hacerse con un movimiento de reversa que conserve el original, autor, fecha y motivo. | Crítica | Sí | OQ | UPDATE y DELETE sobre inv.movements son rechazados por la base; la reversa conserva el original. | Plan §1 regla 3; ADR-001 decisión 7 |
| URS-LC-DI-002 | El sistema debe registrar en una pista de auditoría toda creación, modificación y eliminación (quién, qué, cuándo, valor anterior y nuevo), sin que la aplicación pueda borrarla. | Crítica | Sí | OQ | Cada escritura genera registro en audit.logs; DELETE sobre audit.logs por la aplicación es denegado. | Plan §3.4; ADR-001 |
| URS-LC-DI-003 | Toda escritura originada en escaneo, evento o SPI debe ser idempotente; un reintento no debe duplicar movimientos ni pedidos. | Crítica | Sí | OQ | Reenviar la misma operación N veces produce un solo registro; el SPI responde con el resultado original. | Plan S5; ADR-002 §2 |
| URS-LC-DI-004 | Las horas deben guardarse con zona horaria y mostrarse en la zona del cliente; las fechas de vencimiento como fecha sin hora. | Mayor | Sí | IQ, OQ | Inspección del esquema (timestamptz / date) y prueba de visualización en dos zonas. | Plan S6 |

## Funcional

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-CFG-001 | El sistema debe permitir configurar por cliente sedes, áreas, ubicaciones con temperatura, equipos, procesos y condiciones del proceso sin programar. | Mayor | – | OQ, PQ | Un cliente piloto queda configurado con el asistente de 6 pasos en menos de 30 minutos. | Propuesta §5.1; modelo de configuración |
| URS-LC-CFG-002 | El asistente debe precargar desde el SPI los datos del cliente, sus equipos, procesos y techos, indicando el origen de cada dato. | Mayor | Sí | OQ | Los datos precargados coinciden con el SPI (comparación campo a campo) y muestran su origen. | Modelo de configuración §Principio |
| URS-LC-CFG-003 | El sistema debe soportar varios procesos simultáneos sobre los mismos equipos, con saldo separado por proceso e inventario físico único. | Mayor | Sí | OQ | Escenario de dos procesos sobre un equipo: saldos independientes y existencias únicas correctas. | Propuesta §5.1; modelo de configuración caso 1 |
| URS-LC-INV-001 | Cada despacho de Famproject debe aparecer como recepción pendiente con producto, lote, vencimiento y cantidad tomados del SPI. | Crítica | Sí | OQ | Cada despacho del SPI genera una recepción pendiente con sus líneas; si el despacho no trae lote, LabControl exige lote y vencimiento al recibir y nunca registra envases sin lote (CC-LC-009). | Propuesta §5.2; ADR-002 §3 |
| URS-LC-INV-002 | La confirmación de recepción en LabControl debe registrarse también en el SPI como respuesta de recepción (recibido o con diferencia). | Mayor | Sí | OQ | La recepción confirmada actualiza consumable_dispatch_receipts.status en el SPI. | ADR-002 §3 |
| URS-LC-INV-003 | El sistema debe registrar la apertura de un kit por escaneo GS1 (GTIN, lote, vencimiento), validar contra lo recibido y controlar la estabilidad desde la apertura. | Mayor | Sí | OQ | Escaneo de un kit recibido descuenta 1 envase del lote correcto; lote o vencimiento no coincidentes generan advertencia. | Propuesta §5.2; ADR-002 (GTIN) |
| URS-LC-INV-004 | Las existencias por producto, lote y ubicación deben ser iguales a la suma de entradas menos salidas en cualquier fecha. | Crítica | Sí | OQ, PQ | Consulta de conciliación sin diferencias sobre los datos del piloto durante un mes. | Plan F1 |
| URS-LC-INV-005 | El sistema debe sugerir usar primero el lote que vence primero (FEFO) y alertar lotes que vencerán antes de usarse al ritmo actual. | Mayor | – | OQ | Con dos lotes, la apertura sugiere el de vencimiento más próximo. | Plan F4 |
| URS-LC-INV-006 | El sistema debe permitir conteos por ubicación y ajustes o traspasos con motivo obligatorio. | Mayor | Sí | OQ | Un ajuste sin motivo es rechazado; el ajuste queda como movimiento con motivo y autor. | Propuesta §5.2 |
| URS-LC-CONS-001 | El sistema debe calcular el consumo conciliado del período (existencia inicial + recepciones − existencia final − bajas) por producto, equipo y proceso, guardando su fuente. | Crítica | Sí | OQ | Cálculo coincide con el recálculo manual en un caso de prueba controlado. | Plan F2; Propuesta §5.3 |
| URS-LC-LIS-001 | El sistema debe recibir totales diarios de pruebas por prueba y equipo desde el LIS (archivo diario o servicio) y comparar consumo teórico con real. | Mayor | Sí | PQ | 30 días de datos del LIS de un piloto cargados sin errores. | Propuesta §5.3; Plan Fase 4 |
| URS-LC-PRED-001 | Cada pronóstico debe guardar método, versión del modelo, rango P10–P90 y, después, el error medido. | Mayor | Sí | OQ | Inspección de forecast.values y forecast.metrics tras una corrida. | Plan P3 |
| URS-LC-PRED-002 | La precisión debe medirse cada mes con el método fijo M1 (±10 %, WAPE, sesgo, RMSSE), cuyo cambio requiere aprobación del GM y del SM. | Mayor | Sí | PQ | Informe mensual generado con M1; cambio de método sin aprobación bloqueado. | Plan P1–P2; linea_base_precision |
| URS-LC-ALR-001 | El cliente debe poder configurar alertas de cobertura, consumo anómalo, vencimiento, estabilidad, pedido y contrato con umbral, destinatarios, canal, horario y escalamiento. | Mayor | – | OQ | Cada tipo dispara con su umbral en un escenario controlado y respeta destinatario, horario y escalamiento. | Propuesta §5.4; modelo de configuración |
| URS-LC-PUSH-001 | El sistema debe enviar notificaciones push a navegadores compatibles e iPhone/iPad con iOS 16.4+ con la app instalada, pidiendo permiso solo tras un gesto del usuario. | Mayor | – | OQ | Push recibido y abierto en 2 iPhone reales y 1 Android; tasa de entrega ≥ 95 %. | ADR-003 |
| URS-LC-ORD-001 | El pedido sugerido debe calcularse como consumo pronosticado + stock de seguridad − existencias − en camino, redondeado a empaques, y nunca superar el saldo del proceso leído del SPI. | Crítica | Sí | OQ | Casos de cálculo controlados coinciden; una cantidad mayor al saldo es rechazada por LabControl y por el SPI. | Propuesta §5.5; Plan F3 |
| URS-LC-ORD-002 | Un pedido aprobado en LabControl debe crearse en el expediente del SPI siguiendo sus reglas (período mensual, extras) y mostrar su estado al cliente. | Crítica | Sí | OQ, PQ | Ciclo pedido → despacho → recepción completo desde LabControl en un piloto. | ADR-002 §4 |
| URS-LC-PWA-001 | La aplicación debe poder instalarse como PWA en iOS y Android y guardar los escaneos sin conexión para enviarlos al volver la red sin duplicar. | Mayor | Sí | OQ | Instalada en iPhone y Android; escaneo sin red se sincroniza una sola vez. | ADR-003 §1 |
| URS-LC-ORD-003 | Antes de aprobar un pedido sugerido, LabControl consulta el estado de crédito del cliente en FAM ERP; si está bloqueado (mora sobre su plazo de gracia, cupo superado o cartera castigada) no se aprueba ni se envía y se muestra el motivo; lo que respondió el ERP queda en el pedido. Si el ERP no responde se permite y se registra. El SPI aplica la misma verificación al crear pedidos (apagada por omisión). | Crítica | Sí | OQ, PQ | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | CC-LC-012; CC-ERP-009 |

## Usabilidad

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-UI-001 | Un usuario nuevo debe poder recibir un despacho, consultar la cobertura, aprobar un pedido, identificar el lote FEFO y activar avisos sin ayuda. | Mayor | – | DQ, PQ | ≥ 4 de 5 tareas sin ayuda en la prueba de bocetos (Fase 0) y en la PQ. | Plan §4.1; guía de usabilidad |
| URS-LC-UI-002 | La interfaz debe ser responsive (360, 768 y 1280 px), cumplir WCAG 2.2 AA y no usar solo el color para comunicar estado. | Menor | – | OQ | axe sin violaciones AA; capturas en 3 anchos; estados con icono y texto. | Plan U2, U4, U10 |

## Rendimiento

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-PERF-001 | La pantalla inicial debe cargar con LCP < 2,5 s en 4G y responder a interacciones con INP < 200 ms. | Menor | – | OQ | Lighthouse CI dentro de umbrales en cada versión. | Plan U11 |

## Continuidad

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-CONT-001 | Los datos deben respaldarse diariamente con recuperación a un punto en el tiempo de al menos 7 días y probarse la restauración cada mes. | Crítica | Sí | IQ, PQ | Restauración mensual exitosa documentada en una rama de Neon. | Plan §10; checklist de infraestructura |

## Infraestructura

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-INF-001 | La aplicación debe conectarse a la base con un rol sin superusuario ni BYPASSRLS, y los secretos deben vivir solo en Secret Manager. | Crítica | Sí | IQ, OQ | SELECT current_user devuelve lc_app_login; rolbypassrls = false; sin secretos en el repositorio (escaneo). | ADR-001 decisión 4; checklist de infraestructura |

## Interfaz

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-LC-INT-001 | Los despachos del SPI deben aparecer en LabControl como recepciones pendientes en 10 minutos o menos, sin pérdidas ni duplicados, aunque una de las partes haya estado caída (enmienda 1 del ADR-002). | Crítica | Sí | OQ | Un despacho nuevo aparece tras la siguiente sincronización (cada 5 min); reejecutar no duplica; tras una caída se recupera desde el último cursor. | ADR-002 §3 y enmienda 1 (CC-LC-006) |

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Propietario del proceso (Sales Manager) | | | |
| Calidad | | | |
