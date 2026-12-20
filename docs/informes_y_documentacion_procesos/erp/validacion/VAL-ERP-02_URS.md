# VAL-ERP-02 · Especificación de requisitos de usuario (URS)

| Campo | Valor |
|---|---|
| Versión | 0.11 · 2026-11-22 |
| Estado | Borrador por aprobar |
| Fuente | Generado desde `registros/requisitos.yaml`. No editar a mano |
| Requisitos | 112 (69 críticos; 107 de integridad de datos) |

## Seguridad y acceso

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-SEC-001 | Cada persona entra con su propio usuario y contraseña; tras 5 intentos fallidos la cuenta se bloquea 15 minutos y el evento queda registrado. | Crítica | Sí | OQ | 5 intentos fallidos bloquean la cuenta (423); sin token ningún recurso responde (401); intentos registrados en auditoría. | Plan §4.2; Propuesta v1.5 §seguridad |
| URS-ERP-SEC-002 | El jefe contable y el administrador de TI deben usar doble factor (TOTP) en cada ingreso. | Crítica | Sí | OQ | Sin código válido no se emite token de acceso; el token intermedio no sirve como acceso; el segundo ingreso pide el código. | Plan §4.2 |
| URS-ERP-SEC-003 | Segregación de funciones (C16): quien registra un asiento no puede contabilizarlo; el contador no contabiliza; el auditor solo lee; el administrador de TI no registra ni consulta asientos. | Crítica | Sí | OQ | La base de datos rechaza que posted_by = created_by (ERP_C16_SEGREGATION); la matriz rol × acción responde 403 donde corresponde; 0 asientos con posted_by = created_by. | Plan §4.1 C16 |
| URS-ERP-SEC-004 | Cambiar el rol, desactivar a un usuario o cerrar sesión revoca de inmediato sus sesiones abiertas. Solo TI administra usuarios; la contraseña temporal no se guarda en claro. | Mayor | Sí | OQ | Tras el cambio, el token anterior responde 401; la contraseña se guarda como hash scrypt. | Plan §4.2 |
| URS-ERP-SEC-005 | Las credenciales de producción (base de datos, firma de tokens, cifrado del doble factor) viven en Google Secret Manager; nunca en el repositorio ni en un .env de producción. | Crítica | – | IQ | Inspección del despliegue: variables tomadas de Secret Manager; búsqueda de secretos en el repositorio sin hallazgos. | Plan §1 regla 5 |

## Núcleo contable

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-GL-001 | Partida doble garantizada por la base de datos (C1): no puede existir un asiento contabilizado cuyo debe no sea igual a su haber, ni con menos de dos líneas; cada línea tiene valor en una sola columna. | Crítica | Sí | OQ | Contabilizar un asiento descuadrado es rechazado por la base (ERP_C1_UNBALANCED); cuadre global de lo contabilizado = verdadero. | Plan §1 regla 2; §4.1 C1 |
| URS-ERP-GL-002 | Inmutabilidad (C2): un asiento contabilizado y sus líneas no se editan ni se borran, ni por la aplicación ni con SQL directo; las tablas contables no se vacían. | Crítica | Sí | OQ | UPDATE, DELETE, INSERT de líneas y TRUNCATE sobre asientos contabilizados son rechazados para el rol de la aplicación y para el dueño de la base. | Plan §1 regla 3; §4.1 C2 |
| URS-ERP-GL-003 | Reversa (C3): un asiento se corrige con una reversa que invierte exactamente sus líneas, queda enlazada al original, exige motivo, es única y la contabiliza otra persona; una reversa no se revierte. | Crítica | Sí | OQ | La base rechaza una reversa cuyas líneas no reflejan el original (ERP_C3_REVERSAL); segunda reversa y reversa de una reversa rechazadas; motivo en la auditoría. | Plan §4.1 C3 |
| URS-ERP-GL-004 | Períodos (C4): no se contabiliza en un período cerrado; cerrar exige que no queden borradores; reabrir exige un motivo que queda en la auditoría con el usuario y la hora. | Crítica | Sí | OQ | Contabilizar en período cerrado → ERP_C4_PERIOD_CLOSED; cerrar con borradores → ERP_PERIOD_DRAFTS; reabrir sin motivo → rechazo; motivo visible en la auditoría. | Plan §4.1 C4; E1.2 |
| URS-ERP-GL-005 | Numeración (C5): el número se asigna al contabilizar, es consecutivo y sin huecos por diario y año, también con contabilizaciones simultáneas; un borrador no tiene número y nadie puede imponerlo. | Crítica | Sí | OQ | 12 contabilizaciones simultáneas producen números 1..n sin huecos ni duplicados; un número impuesto en un borrador queda nulo. | Plan §4.1 C5 |
| URS-ERP-GL-006 | Solo las cuentas de movimiento activas reciben asientos (C8), y las cuentas que lo exigen llevan centro de costo activo (C12). | Mayor | Sí | OQ | Línea en cuenta de agrupación → ERP_C8_SUMMARY_ACCOUNT; cuenta inactiva → ERP_C8_INACTIVE; sin centro de costo cuando se exige → ERP_C12_COST_CENTER. | Plan §4.1 C8, C12 |
| URS-ERP-GL-007 | Los importes se manejan con exactamente dos decimales y sin coma flotante; un importe con más decimales se rechaza en lugar de redondearse en silencio. | Mayor | Sí | OQ | 0,10 + 0,20 = 0,30 exacto; '10.005' rechazado (400); los reportes devuelven siempre dos decimales. | Plan §4.2 (decimales) |
| URS-ERP-GL-008 | Registrar un asiento es idempotente: un reintento o un doble clic con la misma clave no crea un segundo asiento. | Mayor | Sí | OQ | Dos envíos con la misma Idempotency-Key devuelven el mismo asiento. | Plan §4.2 |
| URS-ERP-GL-009 | Flujo borrador → revisión → contabilizado visible en pantalla: lista con estado, formulario que muestra el cuadre en tiempo real y detalle con quién registró y quién contabilizó. | Menor | – | OQ | Recorrido en navegador: crear, guardar, revisar y contabilizar sin ayuda; estados y responsables visibles. | Plan E1.3 |

## Integridad de datos

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-DI-001 | La base registra automáticamente cada cambio (usuario, fecha y hora, valor anterior y nuevo, motivo) y ese registro no puede editarse ni borrarse, ni siquiera por el dueño de la base. | Crítica | Sí | OQ | Cada escritura genera registro; el rol de la aplicación no tiene UPDATE/DELETE sobre audit.logs; el dueño recibe ERP_AUDIT al intentar borrar. | Plan §4.4; WHO TRS 1033 |
| URS-ERP-DI-002 | Cada asiento guarda tres fechas (C10): contable (dentro del período), del documento y de registro (la pone el servidor), y su origen (C11: manual, reversa, apertura, Oracle, viático) con referencia al documento fuente. | Mayor | Sí | OQ | Fecha contable fuera del período → rechazo; sin ejercicio abierto → NO_PERIOD; created_at no se puede fijar desde fuera. | Plan §4.1 C10, C11 |

## Plan de cuentas y períodos

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-COA-001 | Plan de cuentas jerárquico con naturaleza, tipo (agrupación o movimiento), cuenta de control y centro de costo; el código de una subcuenta empieza con el de su padre; una cuenta con movimientos no cambia su código, naturaleza ni tipo y no se borra (se desactiva). | Mayor | Sí | OQ | Código fuera de jerarquía → ERP_ACCOUNT_CODE; subcuenta bajo cuenta de movimiento → ERP_ACCOUNT_PARENT; cambiar o borrar una cuenta usada → ERP_ACCOUNT_IN_USE; solo el jefe contable edita. | Plan E1.1 |
| URS-ERP-COA-002 | El plan de cuentas oficial, sus equivalencias con el catálogo de la Superintendencia de Compañías y los casilleros del SRI, las políticas contables y las reglas de asiento por documento están firmados por el Finance Business Operations Head antes de cargar datos reales. | Crítica | Sí | DQ | Documento firmado por el FBOH y cargado; diferencias con el borrador registradas en control de cambios. | Plan Fase 0, entregables 1 a 3 |
| URS-ERP-PER-001 | Abrir un ejercicio crea los 12 meses y el período 13 de cierre anual; solo el jefe contable abre, cierra y reabre. | Mayor | Sí | OQ | POST /periods/years crea 13 períodos; el contador recibe 403 al cerrar. | Plan E1.2 |

## Libros y reportes

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-RPT-001 | Libro diario por rango de fechas y diario, solo con asientos contabilizados, en orden y con totales iguales de debe y haber. | Mayor | Sí | OQ | Caso controlado de febrero de 2032: 3 asientos, debe = haber = 920,35; un borrador no aparece. | Plan E1.4 |
| URS-ERP-RPT-002 | Libro mayor por cuenta con saldo inicial, movimientos y saldo corrido según la naturaleza; una cuenta de agrupación incluye sus subcuentas. | Mayor | Sí | OQ | Caso controlado: Bancos saldo inicial 1.000,00 → 1.300,00 → 1.254,90. | Plan E1.4 |
| URS-ERP-RPT-003 | Balance de comprobación por rango: saldo inicial, debe, haber y saldo final por cuenta, con subtotales por agrupación, filtro por nivel y control de cuadre visible. | Crítica | Sí | OQ | Caso controlado: 81.1 = 1.530,15 (suma de subcuentas); totales 920,35 = 920,35; cuadra = verdadero. | Plan E1.4 |
| URS-ERP-RPT-004 | Los libros se exportan a CSV y se imprimen con el mismo contenido que se ve en pantalla. | Menor | Sí | OQ | El CSV exportado coincide línea a línea con el reporte en pantalla (comparación de totales). | Plan E1.4 |

## Interfaces y migración

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-INT-001 | Interfaz contable con Oracle a través de AuditERP (solo lectura, usuario técnico sin SYSTEM), idempotente por documento, con conciliación automática por cuenta y período que bloquea el cierre si hay diferencias. | Crítica | Sí | OQ | Reenviar un lote no duplica asientos; diferencias registradas y cierre bloqueado. | Plan §5.3; E1.6 |
| URS-ERP-INT-002 | Saldos iniciales migrados desde Oracle a un cierre de mes acordado, con balance de comprobación igual al de Oracle. | Crítica | Sí | OQ | Balance de comprobación del ERP = Oracle al corte, cuenta por cuenta. | Plan E1.5 |
| URS-ERP-INT-003 | Asientos automáticos de los viáticos aprobados en el SPI, a través de una API entre los dos sistemas (sin acceso directo a la base del otro). | Mayor | Sí | OQ | Un viático aprobado genera un borrador idempotente con origen 'viatico' y referencia al documento del SPI. | Plan E1.7 |
| URS-ERP-INT-004 | Saldos abiertos de clientes y proveedores migrados desde Oracle, partida por partida, con antigüedad igual a Oracle. | Crítica | Sí | OQ | Antigüedad del ERP = Oracle por tercero al corte. | Plan E2.6 |

## Infraestructura y operación

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-OPS-001 | Respaldo diario de la base, prueba de restauración mensual y migraciones verificadas con su checksum antes de cada despliegue. | Mayor | Sí | IQ | Restauración probada en una rama de Neon; erp_meta.migrations coincide con el repositorio. | Plan §9 |
| URS-ERP-PQ-001 | Cierre de prueba en paralelo con Oracle: el balance de comprobación del ERP coincide con el de Oracle en un mes real. | Crítica | Sí | PQ | 0 diferencias sin explicar al cierre de prueba, firmado por el FBOH. | Plan Fase 1, criterios de salida |
| URS-ERP-QA-001 | El código compila sin errores de tipos (TypeScript estricto) y la compilación de producción de la web es correcta. | Menor | – | OQ | tsc sin errores en API y web; vite build correcto. | Plan §4.2 |

## Interfaz

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-UI-002 | Al ingresar, el usuario ve todos los módulos del ERP como iconos grandes agrupados por área, con su estado (disponible, sin acceso para su rol o fase en que llega) y un buscador; un módulo aún no construido abre una ficha con lo que hará, su fase, sus dependencias y cómo se valida, sin datos simulados. | Menor | – | OQ | Recorrido: 16 módulos en 4 áreas; el jefe contable abre Contabilidad; TI ve Contabilidad sin acceso; la ficha de un módulo por construir no muestra datos; el buscador filtra por función; vista en tablet. | Solicitud de TI del 22/11/2026 (CC-ERP-003); módulos según la propuesta v1.5 |

## Auxiliares (Fase 2)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-PAR-001 | Clientes, proveedores y empleados son terceros únicos por identificación; la cédula y el RUC se validan con su dígito verificador (módulo 10 y 11) en la aplicación y en la base; los del exterior usan un identificador propio. | Mayor | Sí | OQ | Cédula con dígito verificador incorrecto rechazada (400) y rechazada por la base; identificación duplicada rechazada; solo contador y jefe registran. | Plan E2.1; Fase 0 entregable 7 |
| URS-ERP-AR-001 | Toda línea en una cuenta de control (clientes, proveedores, anticipos, empleados) lleva un tercero activo del tipo correcto (C6). | Crítica | Sí | OQ | Línea sin tercero → ERP_C6_PARTNER; tercero de otro tipo → ERP_C6_PARTNER_TYPE; 0 líneas de control sin tercero en la base. | Plan §4.1 C6 |
| URS-ERP-AR-002 | Cuentas por cobrar, por pagar y de empleados muestran las partidas abiertas por tercero con su antigüedad por fecha de vencimiento (por vencer, 1–30, 31–60, 61–90, más de 90) y el control auxiliar = mayor por cuenta de control. | Crítica | Sí | OQ | Caso controlado: saldo 1.050,00 con 300,00 por vencer y 750,00 en 1–30 días; auxiliar = mayor en las 4 cuentas de control de la demostración. | Plan E2.1, E2.2; criterios de salida de la Fase 2 |
| URS-ERP-AR-003 | Cruces totales o parciales entre facturas y cobros, pagos o anticipos del mismo tercero y cuenta (C7): no se aplica más que el saldo pendiente, el debe y el haber del cruce son iguales, el cruce no se edita ni se borra y solo el jefe contable lo deshace con un motivo. Hay cruce automático por antigüedad. | Crítica | Sí | OQ | Sobre-aplicación → ERP_C7_OVER_APPLIED; descuadre → ERP_C7_UNBALANCED; otro tercero → ERP_C7_MISMATCH; edición o borrado rechazados también al dueño; deshacer sin motivo o por el contador rechazado. | Plan §4.1 C7; E2.1 |
| URS-ERP-AR-004 | Cobros, pagos y devoluciones se registran desde el auxiliar como borradores del diario BANCOS, con el tercero y la cuenta bancaria; los contabiliza otra persona (C16). | Mayor | Sí | OQ | El cobro nace como borrador con origen 'cobro'; el contador no lo contabiliza (403); el jefe sí. | Plan E2.1 |
| URS-ERP-EMP-001 | Auxiliar de empleados (préstamos y anticipos) con el mismo control de partidas abiertas. | Mayor | Sí | OQ | Préstamo de prueba de 150,00 aparece como saldo del empleado. | Plan E2.2 |

## Tesorería (Fase 2)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-TRE-001 | Los extractos bancarios se importan desde CSV solo si saldo inicial + movimientos = saldo final, quedan con su SHA-256, no se importan dos veces y su contenido no se puede alterar. | Crítica | Sí | OQ | Saldos que no cuadran → BANK_TOTALS; el mismo archivo → DUPLICATE; UPDATE del importe → ERP_BANK_IMMUTABLE. | Plan E2.3 |
| URS-ERP-TRE-002 | Conciliación bancaria: cada movimiento del banco se enlaza con una línea contabilizada de la misma cuenta y el mismo importe (automático con candidato único a ±3 días o manual); deshacerla exige jefe y motivo; la pantalla explica la diferencia entre el banco y el libro. | Crítica | Sí | OQ | 4 de 5 movimientos conciliados automáticamente; la comisión no registrada queda señalada; importe distinto → ERP_BANK_MATCH; diferencia explicada = saldo en libros. | Plan E2.3; criterio F3 |
| URS-ERP-TRE-003 | Flujo de caja proyectado por semana a partir del saldo de bancos y los vencimientos de cobros y pagos. | Menor | – | OQ | La proyección suma cobros y pagos por semana y muestra el saldo proyectado. | Plan E2.3 |

## Activos fijos (Fase 2)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-FA-001 | Registro de activos fijos (incluidos los equipos en comodato) con costo, valor residual, vida útil, cuentas y centro de costo; para los migrados, la depreciación acumulada al corte; tabla de depreciación en línea recta exacta al centavo. | Mayor | Sí | OQ | 1.000,00 en 3 meses = 333,33 + 333,33 + 333,34; activo migrado sin cuotas anteriores al corte; valor en libros incluye lo migrado; el mayor = el registro (99.666,62). | Plan E2.4 |
| URS-ERP-FA-002 | La depreciación del mes se genera como un borrador con una cuota por activo, no se duplica, puede regenerarse si se elimina el borrador y, una vez depreciado, el activo no cambia sus datos de cálculo. | Mayor | Sí | OQ | Segunda generación del mismo mes → NOTHING_TO_DEPRECIATE; cambiar el costo de un activo depreciado → ERP_ASSET_DEPRECIATED. | Plan E2.4 |
| URS-ERP-FA-003 | Bajas y ventas de activos con su asiento (costo, depreciación acumulada y resultado). | Mayor | Sí | OQ | Baja de prueba genera el asiento correcto y detiene la depreciación. | Plan E2.4 |

## Cierre (Fase 2)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-CL-001 | Cierre mensual guiado (C13): período anterior cerrado, sin borradores, depreciación contabilizada, conciliación bancaria completa, auxiliares = control y libro cuadrado; el cierre solo se habilita con todo cumplido. | Mayor | Sí | OQ | Caso controlado: febrero de 2033 con enero abierto, banco pendiente y una cuota sin contabilizar → no se puede cerrar. | Plan E2.5, C13 |
| URS-ERP-FS-001 | Estado de situación financiera y estado de resultados por sección de cada cuenta raíz, con la verificación activo = pasivo + patrimonio + resultado. | Crítica | Sí | OQ | Caso controlado: ingresos 1.450,00, gastos 533,33, resultado 916,67, ecuación verdadera; en la demostración la ecuación también cuadra. | Plan E2.5, C14 |

## Facturación electrónica (Fase 3)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-SRI-001 | El emisor (RUC validado), sus establecimientos y puntos de emisión están configurados; el ambiente es 1 (pruebas) y el prototipo no permite producción. | Mayor | Sí | OQ | Emisor con RUC válido y ambiente 1 verificado en la base; la base rechaza otro ambiente (CHECK). | Plan Fase 3 |
| URS-ERP-SRI-002 | Cálculo exacto de cada línea (subtotal = redondeo de cantidad × precio a 2 decimales − descuento; IVA de la línea redondeado) y totales por tarifa de IVA, sin coma flotante. | Crítica | Sí | OQ | 3 × 1,333333 = 4,00 e IVA 0,60; 2,5 × 19,99 − 1,00 = 48,98 e IVA 7,35; factura de demostración 1.332,00 + 199,80 = 1.531,80. | Ficha técnica (montos con 2 decimales) |
| URS-ERP-SRI-003 | El secuencial se asigna al emitir, por punto de emisión y tipo de comprobante, sin huecos ni duplicados, también con emisiones simultáneas. | Crítica | Sí | OQ | 8 emisiones simultáneas → secuenciales 2 a 9 sin huecos; facturas y notas de crédito con secuencias propias. | Ficha técnica (secuencial de 9 dígitos) |
| URS-ERP-SRI-004 | Clave de acceso de 49 dígitos: fecha, tipo, RUC, ambiente, serie, secuencial, código numérico, tipo de emisión y dígito verificador módulo 11. | Crítica | Sí | OQ | Campos en su posición y verificador correcto; una clave alterada es detectada; en la base, tipo y RUC coinciden con la clave. | Ficha técnica (clave de acceso) |
| URS-ERP-SRI-005 | XML de factura y nota de crédito (versión 1.1.0) según la estructura de la ficha técnica, con caracteres especiales escapados, guardado con su SHA-256 y validado con reglas internas antes de emitir. | Crítica | Sí | OQ | Validación interna sin errores; '&' y '<' escapados; SHA-256 guardado = SHA-256 del XML. | Ficha técnica, esquema offline |
| URS-ERP-SRI-006 | El XML se valida contra los XSD oficiales vigentes del SRI, archivados con su versión en el repositorio de normativa. | Crítica | Sí | OQ | 0 errores de validación XSD para cada tipo de comprobante. | Plan §4.5 y §11 |
| URS-ERP-SRI-007 | El XML se firma con XAdES-BES usando el certificado de firma electrónica de la empresa, custodiado en un almacén seguro. | Crítica | Sí | OQ | Firma verificable con el certificado; la clave privada nunca sale del almacén. | Ficha técnica (firma) |
| URS-ERP-SRI-008 | Envío a los servicios de recepción y autorización del SRI (ambiente de pruebas primero), con reintentos idempotentes y registro de la respuesta. | Crítica | Sí | OQ | Comprobantes de cada tipo AUTORIZADOS en el ambiente de pruebas del SRI. | Plan Fase 3, criterios de salida |
| URS-ERP-SRI-009 | Un comprobante emitido no se modifica ni se borra, ni por la aplicación ni con SQL del dueño; se anula con nota de crédito. | Crítica | Sí | OQ | Reemitir → SRI_ALREADY_ISSUED; editar o borrar → 409; UPDATE o DELETE del dueño → ERP_SRI_IMMUTABLE. | Normativa SRI |
| URS-ERP-SRI-010 | La nota de crédito se refiere a una factura emitida del mismo cliente, exige motivo y la suma de notas no supera el total de la factura. | Crítica | Sí | OQ | Sin motivo → 400; otro cliente → SRI_CREDIT_NOTE; 50,00 + 45,00 > 94,60 → SRI_CREDIT_NOTE. | Normativa SRI |
| URS-ERP-SRI-011 | Cada comprobante emitido genera su asiento en BORRADOR (cliente con vencimiento, ingresos, IVA; inverso para la nota de crédito) que contabiliza otra persona, y aparece en cuentas por cobrar. | Crítica | Sí | OQ | Asiento 1.531,80 = 1.531,80 con cliente y vencimiento; nota de crédito 194,93 al haber del cliente; ambos cuadran en la base. | Plan Fase 3 |
| URS-ERP-SRI-012 | Representación impresa (RIDE) con los datos del emisor, comprador, detalle, totales, clave de acceso con código de barras y número de autorización. | Mayor | Sí | OQ | RIDE con todos los campos; mientras no exista autorización, marca visible de que no tiene validez tributaria. | Ficha técnica (RIDE) |
| URS-ERP-SRI-013 | Comprobantes de retención, liquidaciones de compra, guías de remisión, notas de débito y anexo transaccional simplificado (ATS). | Crítica | Sí | OQ | Cada tipo generado, validado y autorizado en pruebas; ATS validado con el programa del SRI. | Plan Fase 3 |

## Automatizaciones

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-AUT-001 | Las automatizaciones corren con horario de Ecuador, una sola vez por franja, como un usuario técnico que no puede iniciar sesión; cada ejecución queda registrada sin posibilidad de borrarla ni reescribirla; se pueden desactivar y ejecutar a mano (solo jefe contable y TI) y disparar desde Cloud Scheduler con un secreto. | Crítica | Sí | OQ | Franja repetida omitida; registro terminado inmutable (ERP_JOB_IMMUTABLE); contador 403; Cloud Scheduler sin secreto 401; proceso desactivado omitido por la programación. | Solicitud de TI del 22/11/2026 (CC-ERP-006) |
| URS-ERP-AUT-002 | Verificación diaria de integridad: cuadre del libro, líneas de control con tercero y disparadores de control activos; si falla, aviso crítico al jefe contable, TI y el auditor, que se cierra solo al corregirse (mitiga R-03). | Crítica | Sí | OQ | Con lines_guard desactivado el proceso lo detecta y avisa; al reactivarlo el aviso se cierra. | Solicitud de TI del 22/11/2026 (CC-ERP-006) |
| URS-ERP-AUT-003 | Lo contable que generan las automatizaciones (depreciación mensual, cruces) se hace con autor 'Automatización'; los asientos nacen en borrador y los contabiliza una persona; los cruces pueden deshacerse con motivo. | Crítica | Sí | OQ | Depreciación de febrero creada por el usuario técnico en borrador, contabilizada por el jefe; cruce nocturno con autor técnico; segunda ejecución no duplica. | Solicitud de TI del 22/11/2026 (CC-ERP-006) |
| URS-ERP-AUT-004 | Avisos por rol: cartera vencida por cliente, pagos por vencer, borradores antiguos, movimientos bancarios sin conciliar, períodos sin cerrar desde el día 5, comprobantes sin emitir, depreciación lista; sin duplicados mientras siguen abiertos y con cierre automático cuando la situación se resuelve. | Mayor | Sí | OQ | El aviso de cartera vencida aparece y se cierra cuando el cliente paga; marcar como leído baja el contador. | Solicitud de TI del 22/11/2026 (CC-ERP-006) |
| URS-ERP-AUT-005 | Automatizaciones inmediatas: al importar un extracto se concilia en el acto; al contabilizar un cobro o pago se cruza con las partidas más antiguas del tercero. | Mayor | Sí | OQ | Extracto de prueba: 3 de 4 conciliados al importar; cobro desde el auxiliar sin partidas abiertas después de contabilizarlo. | Solicitud de TI del 22/11/2026 (CC-ERP-006) |

## Inventario por lote (Fase 4, GxP)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-INV-001 | Producto único con sus códigos equivalentes en los catálogos del SPI; bodegas y ubicaciones con temperatura; solo Bodega y el jefe contable crean maestros. | Mayor | Sí | OQ | Producto con equivalencia SPI creado por Bodega; búsqueda por código SPI; contador sin permiso. | Plan Fase 4 |
| URS-ERP-INV-002 | Todo lote recibido entra en cuarentena; solo Calidad lo libera o lo bloquea, con motivo, usuario y hora; las transiciones están controladas por la base y un lote vencido no cambia de estado. | Crítica | Sí | OQ | Bodega no libera (403); sin motivo rechazado; cuarentena desde liberado → ERP_LOT_TRANSITION; vencido no se libera. | Plan Fase 4; ARCSA-DE-2026-003-DASP |
| URS-ERP-INV-003 | Solo se despachan lotes liberados y vigentes; el despacho sugiere y aplica FEFO (vence primero, sale primero); las existencias nunca quedan negativas. | Crítica | Sí | OQ | Lote en cuarentena → STOCK_LOT_NOT_RELEASED; vencido → STOCK_LOT_EXPIRED; 90 donde hay 80 → STOCK_NEGATIVE; FEFO 70 = 50 del lote que vence en marzo + 20 del de junio; en la base 0 negativos y 0 despachos indebidos. | Plan Fase 4 (FEFO) |
| URS-ERP-INV-004 | Movimientos inmutables de doble entrada (de una ubicación a otra o hacia fuera de la empresa); los errores se corrigen con otro movimiento; los documentos no se borran. | Crítica | Sí | OQ | UPDATE o DELETE de un movimiento, incluso por el dueño → ERP_STOCK_IMMUTABLE; la transferencia no genera asiento ni cambia el valor. | Plan Fase 4 |
| URS-ERP-INV-005 | Kardex valorado con costo promedio ponderado por producto, exacto al centavo; la última salida se lleva el residuo. | Crítica | Sí | OQ | 10 + 6,50 → promedio 11,00; 3 × 3,333333 = 10,00 → salidas 3,33 y 6,67 y valor final 0,00. | Plan Fase 4; política de costeo D4 (borrador) |
| URS-ERP-INV-006 | Cada recepción, despacho o ajuste genera su asiento en borrador (inventario contra recepciones por facturar, costo de ventas contra inventario, mermas y ajustes contra inventario) y el kardex valorado es igual a la cuenta de inventario del mayor; la diferencia se verifica cada día. | Crítica | Sí | OQ | Prueba: kardex = mayor después de contabilizar; demostración: 111.800,00 = 111.800,00 = suma de movimientos; la verificación diaria lo controla. | Plan Fase 4, criterios de salida |
| URS-ERP-INV-007 | Toma física: foto de las existencias al iniciar, conteo de Bodega, aprobación de otra persona (jefe contable) y ajuste automático de las diferencias con su asiento; una toma cerrada no cambia. | Crítica | Sí | OQ | Cerrar con líneas sin contar → COUNT_INCOMPLETE; Bodega no aprueba (403); diferencia de 1 unidad → ajuste de 11,00; editar después de cerrar → 409. | Plan Fase 4 |
| URS-ERP-INV-008 | Automatización diaria de lotes: marca los vencidos, avisa a Bodega y Calidad de los que vencen en 60 días y a Calidad de la cuarentena prolongada. | Mayor | Sí | OQ | El proceso marca vencido un lote cuya fecha pasó, con motivo de la automatización. | Plan Fase 4; CC-ERP-006 |
| URS-ERP-INV-009 | Validación GxP con Calidad: IQ/OQ/PQ del inventario por lote contra la resolución ARCSA vigente, migración del inventario real desde Oracle y reemplazo del CSV del SPI; un mes de operación de Logística sin el CSV. | Crítica | Sí | PQ | Toma física real = ERP; Logística opera un mes sin CSV; dictamen de Calidad. | Plan Fase 4 |

## Compras con el SRI (Fase 5)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-SRI-R-001 | Importar el TXT de comprobantes recibidos del portal del SRI: columnas por nombre, importes exactos, tipo tomado de la clave de acceso, sin duplicar por clave ni por archivo (huella SHA-256) y consulta inmediata de cada clave. | Crítica | Sí | OQ | 4 claves importadas; el mismo TXT otra vez → 0 nuevas; 0,10 + 0,20 = 0,30 exacto; la NC se reconoce por la clave. | Instrucción de TI del 22/11/2026; CC-ERP-008 |
| URS-ERP-SRI-R-002 | Ingresar un comprobante por la clave de acceso del RIDE (lector de código de barras; acepta espacios y guiones) y consultarlo en el acto. | Mayor | Sí | OQ | Clave con guiones → se normaliza a 49 dígitos y queda autorizada con su XML. | Instrucción de TI del 22/11/2026 |
| URS-ERP-SRI-R-003 | Consultar cada clave en AutorizacionComprobantesOffline, guardar el XML autorizado inalterable con su huella y reintentar con espera creciente (no encontrado 1 h/6 h/1 día/3 días; sin conexión 1/15/120/1.440 min) mediante una automatización cada 15 minutos que avisa de lo listo y de lo no autorizado. | Crítica | Sí | OQ | Pendiente que vence → el proceso lo consulta; cambiar el XML → ERP_SRI_RECEIVED_IMMUTABLE. | Instrucción de TI; SPI viaticosSriEnrichment.service.js |
| URS-ERP-SRI-R-004 | Comprobaciones del XML antes de registrar: clave consultada, comprador = RUC de la empresa, proveedor, total e IVA contra el TXT; proveedor creado por su RUC si no existe. | Crítica | Sí | OQ | Comprador distinto → SRI_BUYER; total distinto del TXT → SRI_TOTAL_MISMATCH; no autorizada → SRI_NOT_AUTHORIZED. | CC-ERP-008 |
| URS-ERP-SRI-R-005 | Registrar la factura del proveedor una sola vez: asiento en borrador con gasto y centro de costo (sin orden) o recepciones por facturar (con orden), IVA en compras y cuenta por pagar con tercero y vencimiento. | Crítica | Sí | OQ | 1.437,50 → 6.1.04 SER 1.250,00 + IVA 187,50 / proveedor 1.437,50; segundo registro → SRI_RECEIVED_DONE. | Plan Fase 5 |
| URS-ERP-SRI-R-006 | Registro contable de notas de crédito y retenciones recibidas. | Mayor | Sí | OQ | NC recibida → reduce la cuenta por pagar del proveedor; retención → crédito tributario. | CC-ERP-008 (diferido) |
| URS-ERP-SRI-R-007 | Prueba contra el servicio real del SRI (producción) con comprobantes reales de la empresa. | Crítica | Sí | PQ | Un TXT real del mes se importa y todas sus claves quedan autorizadas o con su motivo. | CC-ERP-008 (diferido a producción) |
| URS-ERP-SRI-E-001 | Automatización diaria que consulta por clave el estado ante el SRI de nuestras facturas y notas de crédito emitidas que no constan autorizadas (mismo criterio). | Mayor | Sí | OQ | Documentos emitidos sin autorización → sri_status y fecha de consulta; sólo cambian esos campos. | Instrucción de TI del 22/11/2026 |

## Órdenes de compra (Fase 5)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-OC-001 | Orden de compra con líneas de producto y costo; quien la registra no la aprueba (C16) y el rol compras no aprueba. | Crítica | Sí | OQ | El creador aprueba → 409; compras aprueba → 403; el jefe aprueba la de otra persona. | Plan Fase 5 |
| URS-ERP-OC-002 | Recepción contra la orden aprobada: ingreso a cuarentena al costo de la orden contra recepciones por facturar, con tolerancia de 5 %. | Mayor | Sí | OQ | 50 × 100,00 → lote en cuarentena por 5.000,00; recibir más del 105 % → rechazo. | Plan Fase 5 |
| URS-ERP-OC-003 | Conciliación de tres vías: la factura del proveedor asociada a una orden no supera lo recibido y no facturado + 1 %. | Crítica | Sí | OQ | Factura mayor a lo recibido → PO_MISMATCH; factura de 5.000,00 contra 5.000,00 recibidos → recepciones por facturar. | Plan Fase 5 |

## Ventas (Fase 5)

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-VEN-001 | Pedido de venta a un cliente activo que solo se confirma con existencias liberadas y vigentes suficientes en la bodega. | Crítica | Sí | OQ | 200 kits con 170 liberados y 100 en cuarentena → SO_NO_STOCK. | Plan Fase 5 |
| URS-ERP-VEN-002 | Despacho del pedido confirmado por Bodega con salida FEFO y asiento de costo de ventas en borrador. | Crítica | Sí | OQ | Despacha GLU2703B (vence antes) y CTL2704A (liberado), no el lote en cuarentena. | Plan Fase 5 |
| URS-ERP-VEN-003 | Factura electrónica del pedido despachado con la misma lógica de la Fase 3 (secuencial, clave, XML, asiento). | Crítica | Sí | OQ | Pedido despachado → factura emitida y enlazada; facturar un pedido no despachado → SO_TRANSITION. | Plan Fase 5 |
| URS-ERP-COM-001 | Liquidación de importación con costo en destino, guía de remisión electrónica y comodatos serializados por equipo. | Mayor | Sí | OQ | Por definir con Compras, Logística y Comercial. | CC-ERP-008 (diferido) |

## Crédito y cobranza

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-CRE-001 | Estado de crédito por cliente calculado en una sola función de la base: al día, vencido en plazo de gracia, bloqueado (mora mayor que los días de gracia del cliente o saldo mayor que su cupo), bloqueado con excepción y cartera castigada; la política (gracia, cupo, correo) la cambia solo el jefe contable con motivo. | Crítica | Sí | OQ | 10 días vencido con gracia 30 → vencido en gracia; gracia 5 → bloqueado; saldo 800 con cupo 750 → bloqueado; ventas no cambia la política (403). | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-002 | La base impide confirmar un pedido de venta y emitir una factura de un cliente bloqueado o con cartera castigada, a la fecha actual (las notas de crédito no se bloquean). | Crítica | Sí | OQ | Emitir factura → 409 CREDIT_BLOCKED; UPDATE directo del pedido → ERP_CREDIT_BLOCKED. | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-003 | Excepción temporal del bloqueo autorizada por el jefe contable con motivo, máximo 30 días, revocable con motivo e inalterable; no aplica a la cartera castigada. | Crítica | Sí | OQ | 31 días → 400; ventas → 403; con excepción se emite; revocada → bloqueado; borrar → ERP_CREDIT_EXCEPTION_IMMUTABLE. | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-004 | Cartera castigada: marca del jefe contable con motivo; bloqueo total, revoca las excepciones vigentes y no admite nuevas; levantarla exige motivo. | Crítica | Sí | OQ | Contador → 403; excepción posterior → CREDIT_WRITTEN_OFF; al levantarla sigue bloqueado si hay mora. | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-005 | Automatización diaria de cobranza: estado de cuenta por correo al cliente con facturas vencidas (primer día y luego cada N días), con el aviso de bloqueo; avisos internos de clientes bloqueados (Ventas y Contabilidad) y sin correo; correo inalterable. | Mayor | Sí | OQ | Un correo por cliente en 7 días con el total vencido; aviso a Ventas; aviso de cliente sin correo; cambiar el correo → ERP_EMAIL_IMMUTABLE. | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-006 | Consulta de servicio del estado de crédito para el SPI y LabControl con una clave por sistema (comparación en tiempo constante); cada consulta queda registrada; LabControl y el SPI no crean ni aprueban pedidos de un cliente bloqueado y permiten el pedido si el ERP no responde. | Crítica | Sí | OQ | Sin clave o clave errónea → 401; bloqueado → blocked=true y registro; LabControl → 409 CREDIT_BLOCKED; SPI → 409 CREDIT_BLOCKED; ERP caído → permitido y registrado. | Solicitud de TI del 22/11/2026; CC-ERP-009 |
| URS-ERP-CRE-007 | Producción: transporte real del correo de Cobranzas, asiento del castigo y provisión según la política del FBOH, activación de la verificación del SPI y carga de los días de gracia y cupos reales. | Mayor | Sí | PQ | Correo real recibido por un cliente piloto; política firmada; SPI con la bandera activa en staging. | Solicitud de TI del 22/11/2026; CC-ERP-009 |

## Venta por equivalencias

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-EQ-001 | En productos con determinaciones por kit, el pedido se registra en determinaciones y el sistema calcula y muestra antes de guardar los kits completos a despachar, el saldo del cliente que se usa y el sobrante. | Crítica | Sí | OQ | 1.200 det con kit de 500 → 3 kits, sobran 300; 2.000 det con kit de 800 → 3 kits, sobran 400; 300 det con saldo de 400 → 0 kits. | Solicitud de TI del 22/11/2026; CC-ERP-010 |
| URS-ERP-EQ-002 | El despacho saca kits completos por FEFO con su lote; el sobrante queda como saldo del cliente en un libro inalterable por cliente y producto, que se descuenta del siguiente despacho sin quedar negativo ni usarse dos veces. | Crítica | Sí | OQ | 2.000 det → 3 kits y saldo 400; 1.600 det → 2 kits usando 400; borrar el libro → ERP_DET_IMMUTABLE; consumo mayor al saldo → ERP_DET_NEGATIVE. | CC-ERP-010 |
| URS-ERP-EQ-003 | La factura electrónica muestra las determinaciones pedidas al precio por determinación; el costo del sobrante pasa a inventario en poder de clientes y vuelve a costo de ventas cuando el saldo se usa; al cerrar el contrato el jefe contable bonifica el saldo con motivo. | Crítica | Sí | OQ | Factura 2.000 det × 0,85 = 1.700,00; asiento inventario en poder de clientes 200,00 contra costo de ventas; bonificación de 100 det = 50,00; ventas no bonifica (403). | CC-ERP-010 |
| URS-ERP-EQ-004 | La equivalencia de un producto no cambia si tiene pedidos registrados (otra presentación = otro producto). | Mayor | Sí | OQ | Cambiar 800 → 500 det con pedidos → 409 PRODUCT_DET_IN_USE; los datos sanitarios sí se actualizan. | DEV-ERP-013 |

## ARCSA: producto y lote

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-ARCSA-001 | Registro sanitario (número, vigencia, estado y titular) y autorización del titular para distribuir por producto; sin registro vigente o sin autorización no se recibe ni se despacha un dispositivo médico; los mantiene Calidad con motivo. | Crítica | Sí | OQ | Sin registro → SANITARY_REG; vencido o suspendido → rechazo; sin autorización → DISTRIBUTION_AUTH; bodega no edita (403). | Res. ARCSA-DE-2026-003-DASP |
| URS-ERP-ARCSA-002 | Todo despacho identifica al cliente destinatario; la trazabilidad del lote muestra proveedor, clientes con lo despachado y lo devuelto, y lo que queda en bodega, con lista exportable para el retiro de mercado. | Crítica | Sí | OQ | Despacho sin destinatario → STOCK_RECIPIENT; la traza muestra al cliente con 5 despachados y 1 devuelto. | Instructivo BPADT (ARCSA) |
| URS-ERP-ARCSA-003 | Devoluciones de clientes: solo de un lote despachado a ese cliente, al área de devoluciones (de la que no se despacha); Calidad investiga y decide reintegrar o dar de baja; quien recibe no decide; el registro es inalterable. | Crítica | Sí | OQ | Más de lo despachado → RETURN_NOT_DISPATCHED; fuera del área → RETURNS_AREA; salir sin decisión → RETURNS_AREA; bodega no decide (403); segunda decisión → 409. | Instructivo BPADT (ARCSA) |
| URS-ERP-ARCSA-004 | Rol de responsable técnico (químico o bioquímico farmacéutico) y responsable designado del retiro de mercado. | Mayor | Sí | OQ | Por definir con Calidad. | Revisión regulatoria (propuesto) |
| URS-ERP-ARCSA-005 | Registro de tecnovigilancia: eventos adversos asociados a un lote y su reporte. | Mayor | Sí | OQ | Por definir con Calidad. | Revisión regulatoria (propuesto) |
| URS-ERP-ARCSA-006 | Política de retención y respaldo: documentos de compra, recepción, almacenamiento, despacho y transporte hasta un año después de la expiración (cinco años sin expiración). | Mayor | Sí | OQ | Política firmada y verificada en IQ (respaldo y restauración). | Revisión regulatoria (propuesto) |
| URS-ERP-ARCSA-007 | Usuarios: cambio obligatorio de la contraseña temporal, nadie cambia su propio rol (con motivo), doble factor para calidad y revisión trimestral de accesos. | Mayor | Sí | OQ | Por construir. | Revisión de usuarios y permisos (propuesto) |

## Pedido: reserva y crédito

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-RES-001 | Separación en tiempo real: mientras se arma el pedido lo pedido queda separado 15 minutos y se muestra lo disponible; al registrarse la reserva pasa al pedido; si no se registra vence sola; nadie despacha ni da de baja lo separado para otro pedido. | Crítica | Sí | OQ | 10 en stock y 8 separados por otro → disponibles 2; cancelar el formulario → 10; despacho manual de 4 con 7 separados → STOCK_RESERVED; anular el pedido libera. | Solicitud de TI del 22/11/2026; CC-ERP-011 |
| URS-ERP-RES-002 | Al registrar el pedido se verifica el crédito: cliente en mora o sobre su cupo → espera aprobación del jefe contable (nunca quien lo registró) con reserva de 48 horas; rechazo anula y libera; cartera castigada no se registra; la aprobación cubre la factura del pedido. | Crítica | Sí | OQ | Mora → pending_approval y aviso al jefe; ventas aprueba → 403; el creador aprueba → SO_SELF_APPROVAL; sin aprobar no se despacha; aprobado → se despacha y factura; factura suelta → CREDIT_BLOCKED; castigado → CREDIT_BLOCKED. | Solicitud de TI del 22/11/2026; CC-ERP-011 |
| URS-ERP-RES-003 | Integración ERP ↔ SPI sin duplicar: el pedido del SPI se crea en el ERP por API (reserva y crédito); el despacho del ERP se envía al SPI, que registra el expediente y genera el acta con QR; la recepción del cliente vuelve al ERP. | Mayor | Sí | OQ | Por construir en staging local del SPI con la bandera apagada. | Propuesto |

## Comprobantes al SRI: aprobación

| ID | Requisito | Criticidad | DI | Verificación | Criterio de aceptación | Fuente |
|---|---|---|---|---|---|---|
| URS-ERP-SRI-AP-001 | Todo comprobante que Famproject emite al SRI (factura, nota de crédito, retención, guía de remisión y los que se agreguen) pasa por aprobación: quien lo prepara lo envía, el jefe contable (nunca quien lo preparó) lo aprueba o lo rechaza con motivo y, al aprobarlo, el sistema lo emite (secuencial, clave, XML y asiento). | Crítica | Sí | OQ | Aprobar sin enviar → SRI_APPROVAL; enviar otro → 403; editar por aprobar → 409; el contador aprueba → 403; el jefe aprueba lo propio → SRI_SELF_APPROVAL; rechazo → borrador con motivo; emitido por el sistema con aprobador registrado; SQL directo → ERP_SRI_APPROVAL. | Solicitud de TI del 22/11/2026; CC-ERP-012 |
| URS-ERP-SRI-AP-002 | Comprobante de retención (07, XML 2.0.0) generado desde la factura del proveedor registrada, con códigos de renta e IVA de un catálogo mantenido por el jefe contable (por validar con la tabla oficial); una retención por factura; asiento proveedor contra retenciones por pagar; aviso si supera los 5 días. | Crítica | Sí | OQ | 1.000 + IVA 150 con 312 (2 %) y código 1 (30 %) → 20,00 + 45,00 = 65,00; segunda retención → WITHHOLDING_EXISTS; XML con codigoRetencion y numDocSustento; asiento 65,00 contra 20,00 y 45,00. | Solicitud de TI del 22/11/2026; ficha técnica de comprobantes electrónicos del SRI |
| URS-ERP-SRI-AP-003 | Guía de remisión (06, XML 1.1.0) generada desde el despacho: transportista, placa, ruta, fechas, destinatario, motivo y detalle con lote y vencimiento; una guía por despacho; sin asiento. | Crítica | Sí | OQ | Guía con GR-KIT × 3 lote GR-L1; segunda guía → WAYBILL_EXISTS; XML con placa y detAdicional Lote; sin asiento. | Solicitud de TI del 22/11/2026; ficha técnica del SRI |
| URS-ERP-SRI-AP-004 | Nota de débito (05), liquidación de compra (03), RIDE de retención y guía, firma XAdES-BES y envío al SRI al aprobar; validación XSD y del catálogo por el asesor tributario. | Mayor | Sí | OQ | Por construir con el certificado de la empresa. | Pendiente |

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Dueño contable (Finance Business Operations Head) | | | |
| Calidad | | | |
