# Plan de ejecución FAM-ERP

> **Estado: EN ESPERA DE APROBACIÓN.** Este plan **no se ejecuta** hasta que la propuesta
> [Propuesta_FAM-ERP_v1.5.docx](Propuesta_FAM-ERP_v1.5.docx) tenga las firmas de las decisiones D1 a D10
> (General Manager, Finance Business Operations Head y Wellbeing & Culture Partner).
> Antes de la firma no se crean ramas, migraciones, agentes ni código. La lista de activación está en la sección 11.

| Dato | Valor |
|---|---|
| Documento base | Propuesta FAM-ERP v1.5 (20/11/2026) |
| Responsable de ejecución | Enterprise IT Operations Head (EIT), orquestador de los agentes |
| Ritmo | Se elige en la decisión D10: **plan base** (2 suscripciones, 14 meses) o **plan acelerado** (4 suscripciones, ≈ 6 meses) |
| Orden obligatorio | Contabilidad primero. Nada de las fases 3 a 6 pasa a producción antes del **acta de estabilización contable** |
| Repositorio | **Cambio CC-ERP-001 (22/11/2026):** repositorio y despliegue propios `fam-erp`, separados del SPI (SaaS de una sola empresa); integración con el SPI solo por API. Prototipo previo a la firma (CC-ERP-002): ver `validacion/` y `FAM-ERP_Proyecto_Prototipo_v0.1` |

---

## 1. Reglas que no se negocian

1. **Contabilidad primero.** Fases 0 → 1 → 2 → puerta de estabilización → 3 → 4 → 5 → 6. Durante la puerta solo se construye en el ambiente de pruebas.
2. **Partida doble garantizada por la base de datos**, no solo por el código: un asiento contabilizado donde el débito no sea igual al crédito no puede existir.
3. **Inmutabilidad.** Un asiento o documento contabilizado no se edita ni se borra; se corrige con una reversa.
4. **Ningún cambio llega a producción** sin: pruebas automatizadas en verde, revisión de código, revisión contable (si toca dinero o cuentas), prueba en el ambiente local con cuentas `prueba.<rol>` y aprobación del EIT.
5. **Migraciones verificadas en Neon antes de desplegar** (contraseña por gcloud Secret Manager `DB_PASSWORD`, proyecto `famspi-sbox`; nunca `.env` local para producción).
6. **Oracle es el libro oficial** hasta que se firme el acta de estabilización. Hasta entonces el ERP corre en paralelo.
7. **Análisis previo antes de construir** cada módulo (skill `analisis-previo-desarrollo`): se audita el código real, no la documentación.
8. **Cada fase termina con un acta** firmada por el dueño del proceso. El acta es la evidencia para el bono del módulo (sección 4.4 de la propuesta).

---

## 2. Gobierno del proyecto (personas)

| Rol | Persona / cargo | Responsabilidad en la ejecución |
|---|---|---|
| Patrocinador | General Manager | Prioridades, desbloqueos, firma de actas de fase y de la puerta contable |
| Dueño contable y financiero | Finance Business Operations Head (FBOH) | Plan de cuentas, políticas, reglas de asiento, validación de cierres, firma de la puerta |
| Orquestador técnico | Enterprise IT Operations Head (EIT) | Arquitectura, orquestación de agentes, revisión y aprobación de todo cambio, despliegues |
| Calidad y regulatorio | Quality and Process Analyst / Regulatory Specialist | Lotes, ARCSA, BPA/BPD/BPT, validación GxP (IQ/OQ/PQ) |
| Logística / bodega | Jefe de Logística | Fase 4 (inventario, toma física, fin del CSV) |
| Comercial / operaciones | Jefes de área | Fase 5 (compras, ventas y despacho) |
| Externos | Asesor tributario, auditor externo | Fase 3 (SRI) y revisión de la contabilidad |
| Talento Humano | Wellbeing & Culture Partner | Capacitación por rol, pago de bonos según actas |

### Matriz RACI por entregable

| Entregable | EIT | FBOH | GM | Calidad | Logística | Asesor / auditor |
|---|---|---|---|---|---|---|
| Plan de cuentas y políticas | C | **A/R** | I | – | – | C |
| Reglas de asiento por documento | R | **A** | I | – | C | C |
| Modelo de datos y arquitectura | **A/R** | C | I | C | C | – |
| Cierres en paralelo | R | **A** | I | – | – | I |
| Acta de estabilización contable | R | **A** | **A** | – | – | I |
| Comprobantes electrónicos SRI | R | A | I | – | – | **C** (asesor) |
| Inventario por lote y toma física | R | C | I | C | **A** | – |
| Corte de Oracle | R | **A** | **A** | C | C | I |

R = ejecuta, A = aprueba, C = consultado, I = informado.

---

## 3. Orquestación de agentes

### 3.1 Modelo

El EIT es el **único** que decide, aprueba y despliega. Los agentes ejecutan tareas acotadas y entregan evidencia. Cada suscripción de Claude Code es un **carril de trabajo** con una sesión principal que el EIT dirige y subagentes especializados.

| Carril | Plan base (2 suscripciones) | Plan acelerado (4 suscripciones) |
|---|---|---|
| A – Construcción núcleo | Backend y base de datos de la fase en curso | Igual |
| B – Calidad y continuidad | Pruebas, revisión de código, documentación y soporte SPI | Pruebas y revisión de código |
| C – Construcción paralela | — | Frontend de la fase en curso y, durante la puerta, fases siguientes en pruebas |
| D – Datos e integración | — | Interfaz con Oracle, migración de datos, conciliaciones, documentación y validación |

En el plan base, los carriles C y D se absorben en A y B, en ese orden de prioridad.

### 3.2 Catálogo de agentes

Se crean como archivos en `.claude/agents/` **solo al activar el plan**. Abajo está su definición. El prompt completo de cada uno se redacta en la Fase 0.

| Agente | Qué hace | Entradas | Entrega | No puede |
|---|---|---|---|---|
| `erp-arquitecto` | Diseña el modelo de datos, contratos SPI↔ERP y el plan de cada épica | Requisitos firmados, código actual | ADR (registro de decisión), DDL propuesto, lista de tareas | Escribir código de producción |
| `erp-backend` | Implementa migraciones, servicios, controladores y rutas en `backend/src/modules/erp-*` | Tarea con criterios de aceptación | Código, migración, pruebas unitarias | Desplegar, tocar módulos fuera de su tarea |
| `erp-frontend` | Pantallas en `spi_front/src/modules/erp/` con React 19, TanStack Query y Tailwind | Contrato de API, diseño de pantalla | Componentes, rutas, pruebas | Cambiar contratos de API |
| `erp-revisor-contable` | Revisa toda tarea que toque dinero: cuadre, cuentas, reversas, períodos y redondeo, con la lista de la sección 4.1 | Diff, reglas de asiento firmadas | Informe APROBADO / OBSERVADO con casos de prueba faltantes | Aprobar reglas que el FBOH no firmó |
| `erp-revisor-senior` | Revisión de código de nivel senior (sección 4.2): transacciones, concurrencia, seguridad, rendimiento y sobreingeniería | Diff | Hallazgos ordenados por gravedad | Aplicar cambios sin aprobación del EIT |
| `erp-qa` | Escribe y ejecuta pruebas: unitarias, de integración contra base de pruebas y E2E Playwright por rol | Tarea y criterios | Pruebas, resultados y evidencia | Marcar como aprobado algo en rojo |
| `erp-datos` | Extracción de Oracle **solo desde `AuditERP/`** (`AuditERP/erp_bridge/`), depuración, tablas de equivalencia, interfaz contable y conciliaciones | Diccionario de las 91 tablas de AuditERP | Scripts, lotes, informes de calidad de datos y de conciliación | Escribir en Oracle, usar `SYSTEM`, guardar credenciales en el repositorio |
| `erp-docs` | `CONTEXT.md` por módulo, guías de usuario (skill `guia-modulo`), evidencia de validación (`docs/validation`) | Código terminado | Documentación y matriz de trazabilidad | Documentar lo que no está en el código |

Skills nuevas que se crean en la Fase 0 (en `.claude/skills/`):
- `erp-reglas-contables`: plan de cuentas, reglas de asiento firmadas, invariantes y ejemplos de asientos por documento. **Fuente única** para los agentes.
- `erp-mapa-modulos`: qué módulo ERP es dueño de qué tabla y qué endpoint, al estilo de las skills `modulo-*` existentes.
- Se reutilizan `analisis-previo-desarrollo`, `consumo-minimo` y `guia-modulo`.

### 3.3 Ciclo de vida de una tarea

```
Épica (fase) ─► Tarea con criterios de aceptación (EIT)
  1. Análisis previo .................. erp-arquitecto + skill analisis-previo-desarrollo
  2. Diseño / ADR si cambia el modelo . erp-arquitecto  → EIT aprueba
  3. Implementación en worktree ....... erp-backend / erp-frontend (rama erp/<fase>-<tarea>)
  4. Pruebas .......................... erp-qa (unitarias + integración + E2E si hay pantalla)
  5. Revisión contable ................ erp-revisor-contable (obligatoria si toca dinero)
  6. Revisión senior .................. erp-revisor-senior
  7. Staging local .................... scripts/staging_local.ps1, cuentas prueba.<rol>
  8. Aprobación ....................... EIT (y FBOH si cambia una regla de asiento)
  9. Migración en Neon ................ verificada antes del despliegue
 10. Despliegue Cloud Run ............. con feature flag apagado si la fase no tiene acta
 11. Documentación .................... erp-docs actualiza CONTEXT.md y la trazabilidad
```

Ramas: `erp/f<n>-<tarea-corta>`. Un PR por tarea. Mensajes de commit con el formato `ERP F<n>: <qué cambia>`.

### 3.4 Definition of Done de cualquier tarea

- [ ] Criterios de aceptación cumplidos y demostrados en el ambiente local.
- [ ] Pruebas nuevas en verde y `npm test` completo en verde (backend y frontend).
- [ ] Informe del revisor contable APROBADO (si aplica).
- [ ] Hallazgos críticos y altos del revisor senior resueltos.
- [ ] Migración idempotente, con script de reversa o justificación escrita de por qué no lo necesita.
- [ ] Permisos RBAC y `moduleAccessGuard` configurados; auditoría registrando las escrituras.
- [ ] `CONTEXT.md` del módulo actualizado.
- [ ] Sin `console.log` de datos personales ni financieros.

---

## 4. Criterios transversales

### 4.1 Criterios contables (los revisa `erp-revisor-contable`; los aprueba el FBOH)

| # | Criterio | Cómo se verifica |
|---|---|---|
| C1 | **Partida doble:** en todo asiento contabilizado, Σ débito = Σ crédito, por asiento y por moneda | Trigger diferido en la base de datos + prueba que intenta contabilizar un asiento descuadrado |
| C2 | **Inmutabilidad:** un asiento contabilizado no admite UPDATE ni DELETE | Trigger que lo rechaza + prueba |
| C3 | **Corrección por reversa:** el asiento de reversa referencia al original, invierte sus líneas y deja ambos visibles | Prueba: reversa + mayor muestra los dos |
| C4 | **Períodos:** no se contabiliza en un período cerrado; reabrir exige rol autorizado, motivo y queda auditado | Prueba con fecha de bloqueo (al estilo de los `lock dates` de Odoo) |
| C5 | **Numeración** secuencial sin saltos por diario y período | Contador con bloqueo de fila en la misma transacción (no `SEQUENCE`, que deja huecos) + prueba concurrente |
| C6 | **Cuentas de control:** las cuentas de clientes, proveedores, bancos y anticipos solo reciben movimientos con tercero y desde su auxiliar | Validación en servicio + restricción en base de datos + prueba |
| C7 | **Auxiliar = mayor:** el saldo de cada auxiliar es igual al de su cuenta de control, en todo momento | Consulta de conciliación diaria (job) + prueba |
| C8 | **Solo cuentas de movimiento** reciben asientos; las de agrupación no | Restricción + prueba |
| C9 | **Moneda y redondeo:** USD con 2 decimales; cálculos en `NUMERIC`; una única regla de redondeo documentada (diferencia de redondeo a una cuenta definida) | Prueba de facturas con decimales e impuestos |
| C10 | **Fechas:** fecha contable ≠ fecha de documento ≠ fecha de registro; las tres se guardan | Revisión de modelo |
| C11 | **Trazabilidad:** cada línea enlaza con el documento y el proceso SPI de origen (de la línea al documento y del documento a la línea) | Prueba de navegación desde el mayor |
| C12 | **Centros de costo** obligatorios en las cuentas de resultado | Restricción + prueba |
| C13 | **Cierre:** lista de verificación (conciliaciones, depreciación, provisiones, balance cuadrado) antes de bloquear el período; asiento de cierre anual de resultados | Procedimiento + prueba de cierre anual |
| C14 | **Estados financieros** con los formatos de la Superintendencia de Compañías y NIIF para PYMES: situación financiera, resultados, flujo de efectivo y cambios en el patrimonio | Revisión del FBOH contra el cierre de Oracle |
| C15 | **Conservación:** nada contable se borra físicamente; conservación de al menos 7 años | Política de retención + ausencia de DELETE en el esquema |
| C16 | **Segregación de funciones:** quien registra un asiento manual no lo aprueba por encima del monto definido | Prueba de permisos |

### 4.2 Criterios de desarrollador senior full stack (los revisa `erp-revisor-senior`)

**Base de datos**
- Esquemas separados: `erp_ledger`, `erp_sub` (auxiliares), `erp_treasury`, `erp_assets`, `erp_fiscal`, `erp_master`, `erp_stock`, `erp_sales`, `erp_purchase`. Ninguna tabla ERP en `public`.
- Dinero en `NUMERIC(18,2)` y cantidades en `NUMERIC(18,6)`. **Nunca** `float`/`double` ni `Number` de JS para sumar dinero: las sumas se hacen en SQL y, si hay que calcular en Node, con una librería decimal (p. ej. `decimal.js`, a decidir en el ADR-001). El driver `pg` devuelve `NUMERIC` como texto y así debe tratarse.
- Invariantes en la base de datos (triggers y restricciones), no solo en el servicio, para que ningún script ni ningún módulo futuro los pueda saltar.
- Transacciones cortas. La contabilización de un documento es **una** transacción: documento, asiento, líneas y secuencia, o nada.
- Idempotencia: toda operación que puede repetirse (importación desde Oracle, reintentos del outbox, envío al SRI) lleva una clave única de idempotencia.
- Índices definidos con el patrón de consulta (cuenta + período, tercero + vencimiento). Plan de consulta revisado para los reportes del mayor.
- **Migraciones con numeración propia del ERP:** `backend/migrations/ERP-001_<descripcion>.sql`, `ERP-002_...`, `ERP-003_...`. La secuencia es única, sin saltos ni números repetidos, y no se mezcla con la numeración del SPI. Cada migración es idempotente (`IF NOT EXISTS`), se prueba en una copia antes de Neon y termina registrándose en `erp_meta.migrations` (código, descripción, fecha, checksum). Así, antes de cada despliegue se puede verificar en Neon qué migraciones ERP están aplicadas con una sola consulta. `ERP-001` crea `erp_meta.migrations` y los esquemas vacíos.

**Backend (estructura actual del SPI)**
- Un módulo por dominio en `backend/src/modules/erp-<dominio>/` con `routes`, `controller` (delgado), `service` (lógica + SQL) y `CONTEXT.md`.
- Montaje en `backend/src/routes/registerRoutes.js` mediante `mountPrivateRoutes`. Cadena: `verifyToken → normalizeApiPayloads → moduleAccessGuard → auditMiddleware → handler`.
- Nuevos grupos en `ROLE_GROUPS` (`backend/src/middlewares/roles.js`): `erp_contabilidad`, `erp_tesoreria`, `erp_auditor` (solo lectura), `erp_bodega`. El grupo `finanzas` existente se reutiliza como base.
- Eventos entre módulos y efectos asíncronos por `integration_outbox` (migración 129), con reintentos e idempotencia.
- Jobs con `node-cron` en `backend/src/jobs/`, solo en la instancia con `JOBS_RUNNER_INSTANCE=true`.
- Errores con códigos de negocio claros (`PERIOD_CLOSED`, `ENTRY_UNBALANCED`, `CONTROL_ACCOUNT_REQUIRES_PARTNER`) que el frontend traduce.
- Sin abstracciones especulativas: lo mínimo que cumple la regla, medido antes de generalizar.

**Frontend**
- Módulo `spi_front/src/modules/erp/`, rutas con carga diferida en `AppRoutes.jsx`, `ProtectedRoute` con `strictRoles` en todo lo contable.
- TanStack Query para datos del servidor; invalidación después de contabilizar.
- Formato monetario único (`es-EC`, USD, 2 decimales). El frontend **no** calcula totales contables: los muestra desde el backend.
- Tablas grandes (mayor, auxiliares) paginadas en el servidor; exportación a Excel y PDF.
- Navegación desde cualquier saldo hasta el asiento y el documento.

**Calidad y operación**
- Pruebas: unitarias de reglas; integración contra una base PostgreSQL de pruebas (los invariantes viven en la base, así que se prueban ahí); E2E Playwright por rol en el ambiente local; prueba de concurrencia de la numeración.
- Cobertura mínima del 90 % en servicios de contabilización y conciliación.
- Rendimiento: el mayor de una cuenta para un mes debe responder en p95 < 2 s con un volumen 3 veces mayor que el de Oracle.
- Seguridad y LOPDP: mínimo privilegio, sin datos personales en logs, auditoría de consultas a información sensible.
- Feature flag por fase: el código puede estar desplegado, pero la fase se activa solo con su acta.

### 4.3 Criterios financieros (los aprueba el FBOH)

| # | Criterio |
|---|---|
| F1 | Balance de comprobación del ERP = balance de Oracle por cuenta en cada cierre en paralelo. La tolerancia es **cero**; toda diferencia se explica y se aprueba por escrito |
| F2 | Auxiliares de clientes y proveedores = antigüedad de cartera de Oracle a la misma fecha |
| F3 | Conciliación bancaria mensual completa antes de cerrar el período |
| F4 | Depreciación del ERP = depreciación de Oracle (o diferencia explicada por cambio de política aprobado) |
| F5 | Estados financieros del ERP revisados por el FBOH e informados al auditor externo antes de la puerta |
| F6 | Reportes mínimos para Gerencia: resultados por línea de negocio y centro de costo, flujo de caja, cartera por vencimiento y por contrato |
| F7 | Control presupuestario del proyecto: suscripciones (USD 200 o USD 400 al mes) y bonos pagados contra el acta de cada módulo |
| F8 | Ninguna funcionalidad contable de Oracle se apaga sin un equivalente aprobado (inventario de reportes de la Fase 0) |

### 4.4 Criterios regulatorios y de validación

- **GxP / ALCOA+:** registros atribuibles, legibles, contemporáneos, originales y exactos. Auditoría inmutable. Validación IQ/OQ/PQ con la estructura de `docs/validation/` (orden de regeneración: tests → trazabilidad → brechas → RTM → docx).
- **SRI, ARCSA y Supercias:** se trabaja con las versiones de la sección 4.5.

### 4.5 Fichas técnicas y normas vigentes (consultadas el 20/11/2026)

| Tema | Versión vigente | Impacto en el plan | Fuente |
|---|---|---|---|
| Comprobantes electrónicos SRI | **Ficha técnica esquema offline v2.34** (julio de 2026). Antes: 2.32 (oct. 2025), 2.31 (mar. 2025), 2.26 (mar. 2024) | Base de la Fase 3: esquemas XML (XSD) de la ficha 2.34, firma XAdES-BES y servicios web SOAP de recepción y autorización (pruebas y producción). Según fuentes de terceros, la 2.34 exige informar el RUC del proveedor del sistema de facturación; **verificarlo en el PDF oficial** | [SRI – Facturación electrónica](https://www.sri.gob.ec/en/facturacion-electronica), [deley.ec – versiones XML](https://deley.ec/guias/versiones-xml-comprobantes-electronicos-sri), [deley.ec – tipos de emisión](https://deley.ec/guias/tipos-de-emision-comprobantes-electronicos-sri) |
| Anexo Transaccional Simplificado (ATS) | **Ficha técnica del 07/02/2025**, **catálogo del 06/08/2026** y **programa ATS 1.19.0** (23/09/2026, períodos desde septiembre de 2026) | El XML del ATS que genera el ERP se valida con el programa 1.19.0 y el catálogo de agosto de 2026. En la misma página aparece una "Ficha Técnica" del 06/05/2026 sin producto identificado: confirmar si reemplaza a la de febrero de 2025 | [SRI – Anexos y guías](https://www.sri.gob.ec/en/formularios-e-instructivos1), [Ficha técnica ATS (PDF SRI)](https://www.sri.gob.ec/o/sri-portlet-biblioteca-alfresco-internet/descargar/72d717c2-88ed-47b7-baba-50b87b7198b7/Ficha%20Tecnica%20Transaccional%20Simplificado%20ATS.pdf), [Boletín Contable – ATS 2026](https://boletincontable.com/2026/08/17/nueva-actualizacion-del-ats-2026/) |
| Plan de cuentas Supercias | **Plan de cuentas oficial de la Superintendencia de Compañías** (códigos tipo `10101` Efectivo y equivalentes). No se encontró una resolución 2026 que lo cambie | Cada cuenta del plan FAM lleva su `scvs_code` para generar los formularios de estados financieros sin reprocesar | [Supercias – PLAN_CUENTAS.pdf](https://appscvsmovil.supercias.gob.ec/balances/PLAN_CUENTAS.pdf), [Supercias – plazo EEFF 2025](https://www.supercias.gob.ec/portalscvs/Noticias/Noticias.php?seccion=noticia-29042026) |
| Marco contable | NIIF para PYMES. El IASB publicó la **tercera edición**, aplicable a ejercicios desde el 01/01/2027 | El ERP arranca en 2027: en la Fase 0 el FBOH confirma si FAM aplica NIIF para PYMES o NIIF completas y el impacto de la tercera edición en las políticas (C14). La adopción por la Supercias está por confirmar | [Boletín Contable – NIIF pymes y completas (oct. 2026)](https://boletincontable.com/2026/10/19/niif-para-pymes-y-niif-completas-que-son-diferencias-cual-aplica-ecuador/) |
| Dispositivos médicos ARCSA | **Resolución ARCSA-DE-2026-003-DASP** (28/04/2026, Registro Oficial Segundo Suplemento 286 del 18/05/2026). Deroga la ARCSA-DE-026-2016-YMIH. **Entra en vigor 9 meses después de su suscripción (hacia finales de enero de 2027)** | Entra en vigor **durante el proyecto**: la Fase 4 (lotes, series, trazabilidad) se diseña con esta norma y no con la de 2016. Incluye una disposición de trazabilidad; para implantables pide tarjetas de identificación para paciente, historia clínica y distribuidor. Calidad confirma los requisitos exactos de trazabilidad para el distribuidor | [Resolución ARCSA-DE-2026-003-DASP (PDF)](https://www.controlsanitario.gob.ec/wp-content/uploads/downloads/2026/04/Resolucion-No.-ARCSA-DE-2026-003-DASP-Normativa-Tecnica-Sanitaria-Sustitutiva-para-la-obtencion-del-registro-sanitario-control-y-vigilancia-de-dispositivos-medicos-de-uso-humano.pdf), [LEXIS – nueva normativa](https://www.lexis.com.ec/noticias/arcsa-expide-nueva-normativa-tecnica-para-el-registro-de-dispositivos-medicos) |

**Vigilancia normativa:** al **inicio de cada fase**, `erp-docs` revisa si hubo una nueva versión de estas fichas y normas y actualiza esta tabla. Si cambia una ficha del SRI, la fase en curso incorpora el cambio antes de su acta. La ficha técnica (PDF y XSD) que se use queda **archivada en el repositorio** (`docs/informes_y_documentacion_procesos/erp/normativa/`) con su fecha de descarga, para que el desarrollo no dependa de una página que cambia.

---

## 5. Arquitectura de referencia (núcleo contable)

### 5.1 Tablas núcleo (Fase 1; borrador para el ADR-001)

```sql
-- ERP-002_ledger_core.sql (borrador; se ajusta en la Fase 0 con el plan de cuentas firmado)
CREATE SCHEMA IF NOT EXISTS erp_ledger;

CREATE TABLE erp_ledger.accounts (
  id            BIGSERIAL PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,          -- p. ej. 1.1.02.01
  name          TEXT NOT NULL,
  scvs_code     TEXT,                          -- código del plan de cuentas de la Supercias (p. ej. 10101) para los formularios
  sri_casillero TEXT,                          -- casillero de formularios SRI cuando aplica
  parent_id     BIGINT REFERENCES erp_ledger.accounts(id),
  nature        TEXT NOT NULL CHECK (nature IN ('debit','credit')),
  is_postable   BOOLEAN NOT NULL,              -- C8: solo las de movimiento
  control_type  TEXT CHECK (control_type IN ('receivable','payable','bank','advance','employee')), -- C6
  requires_cost_center BOOLEAN NOT NULL DEFAULT false,  -- C12
  active        BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE erp_ledger.periods (
  id         BIGSERIAL PRIMARY KEY,
  fiscal_year INT NOT NULL,
  month      INT NOT NULL CHECK (month BETWEEN 1 AND 13), -- 13 = cierre anual
  status     TEXT NOT NULL CHECK (status IN ('open','closed')),
  closed_by  TEXT, closed_at TIMESTAMPTZ,
  UNIQUE (fiscal_year, month)
);

CREATE TABLE erp_ledger.journal_entries (
  id            BIGSERIAL PRIMARY KEY,
  journal_code  TEXT NOT NULL,                 -- DIARIO, VENTAS, BANCOS, ORACLE...
  number        BIGINT,                        -- C5: se asigna al contabilizar
  period_id     BIGINT NOT NULL REFERENCES erp_ledger.periods(id),
  accounting_date DATE NOT NULL, document_date DATE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), -- C10
  status        TEXT NOT NULL CHECK (status IN ('draft','posted')),
  source_type   TEXT NOT NULL,                 -- manual, oracle_import, viatico, invoice...
  source_ref    TEXT,                          -- C11
  idempotency_key TEXT UNIQUE,
  reverses_entry_id BIGINT REFERENCES erp_ledger.journal_entries(id), -- C3
  created_by TEXT NOT NULL, approved_by TEXT,
  UNIQUE (journal_code, period_id, number)
);

CREATE TABLE erp_ledger.journal_lines (
  id          BIGSERIAL PRIMARY KEY,
  entry_id    BIGINT NOT NULL REFERENCES erp_ledger.journal_entries(id),
  account_id  BIGINT NOT NULL REFERENCES erp_ledger.accounts(id),
  partner_id  BIGINT,                          -- tercero (erp_master.partners)
  cost_center_id BIGINT,
  debit       NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit  >= 0),
  credit      NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK ((debit = 0) <> (credit = 0)),         -- una sola columna con valor
  description TEXT
);
-- C1: CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED que verifica Σdebe = Σhaber de los asientos 'posted'
-- C2: trigger BEFORE UPDATE/DELETE que rechaza cambios sobre asientos 'posted' y sus líneas
-- C4: trigger que rechaza contabilizar en un período 'closed'
-- C6/C8/C12: validación por trigger contra erp_ledger.accounts
```

### 5.2 Módulos backend por fase

| Módulo | Fase | Esquema |
|---|---|---|
| `erp-ledger` (plan de cuentas, períodos, asientos, diario, mayor, balance, cierres, estados financieros) | 1 | `erp_ledger` |
| `erp-oracle-bridge` (interfaz contable y conciliación con Oracle) | 1 | `erp_ledger` (`oracle_import_batches`) |
| `erp-subledger` (clientes, proveedores, anticipos, empleados; partidas abiertas y cruces) | 2 | `erp_sub` |
| `erp-treasury` (bancos, extractos, conciliación) | 2 | `erp_treasury` |
| `erp-assets` (activos fijos y depreciación) | 2 | `erp_assets` |
| `erp-fiscal` (comprobantes SRI, retenciones, ATS) | 3 | `erp_fiscal` |
| `erp-master`, `erp-stock` | 4 | `erp_master`, `erp_stock` |
| `erp-purchase`, `erp-sales` | 5 | `erp_purchase`, `erp_sales` |

### 5.3 Interfaz contable con Oracle (convivencia) a través de AuditERP

**El acceso a Oracle se habilita y se hace únicamente desde `AuditERP/`.** Hoy AuditERP se conecta con `sqlplus` usando el usuario administrador `SYSTEM` contra la base `XE / XEPDB1`, desde el equipo donde corre, y ya tiene el diccionario de las 91 tablas de negocio (`business_tables_91.txt`, `business_dictionary_*`). El backend en Cloud Run **no** se conecta a Oracle: no tiene ruta de red hacia él y no debe tenerla.

```
Oracle (solo lectura)
   │  sqlplus / python-oracledb (decisión en ADR-002)
   ▼
AuditERP/erp_bridge/  (equipo de AuditERP, tarea programada de Windows, diaria)
   │  extrae asientos CNT + balance por cuenta + cartera, genera un lote JSON con hash
   ▼  HTTPS + token de cuenta de servicio
POST /api/erp/oracle-bridge/batches  (backend SPI, módulo erp-oracle-bridge)
   │  idempotente por número de lote y por documento Oracle
   ▼
erp_ledger.oracle_import_batches → asientos source_type='oracle_import' → conciliación
```

Habilitación del acceso (Fase 0, antes de cualquier extracción):
1. **Confirmar la fuente.** `XE / XEPDB1` puede ser una copia restaurada y no el Oracle de producción. Para la interfaz diaria se necesita el Oracle de producción en **solo lectura**, o una réplica que se refresque cada día. Esto lo decide el EIT con el GM y queda en el ADR-002.
2. **Usuario técnico de solo lectura** (por ejemplo `ERP_BRIDGE_RO`) con `SELECT` únicamente sobre las tablas CNT, COB, PAG, VEN y ALM necesarias. **No se usa `SYSTEM`.**
3. **Rotar la contraseña de `SYSTEM`**: hoy está escrita en `AuditERP/README.md`. Se elimina del README y de cualquier script. Las credenciales del puente se guardan en el almacén de credenciales de Windows o en gcloud Secret Manager, nunca en el repositorio.
4. **Cuenta de servicio en el SPI** para el puente: rol mínimo `erp_bridge` que solo puede llamar a `/api/erp/oracle-bridge/*`.
5. **Prueba de humo:** extraer un día, enviarlo, reenviarlo y comprobar que no se duplica.

Reglas de la interfaz:
- Cada asiento se importa con `source_type = 'oracle_import'` y `idempotency_key = <empresa>-<tipo>-<número Oracle>`.
- El lote incluye el balance por cuenta y período según Oracle; el ERP lo usa como control.
- Conciliación automática: total por cuenta y período en el ERP frente al balance de Oracle. Toda diferencia se registra en `oracle_reconciliation_issues` y **bloquea el cierre** del período en el ERP.
- A medida que las fases 3 a 5 entran en producción, cada tipo de asiento deja de importarse y pasa a generarse en el ERP (tabla de corte por `source_type`, aprobada por el FBOH).

---

## 6. Fases

Duraciones: **base / acelerado**. En el plan acelerado, las fases 3 a 5 se construyen durante la puerta en el ambiente de pruebas y solo se activan después del acta.

### Fase 0: Descubrimiento y diseño contable (4 semanas / 2 semanas)

**Objetivo:** dejar todo lo que la contabilidad necesita firmado antes de escribir código.

Entregables:
1. Plan de cuentas jerárquico (alineado con NIIF para PYMES y el catálogo de la Superintendencia de Compañías), con cuentas de control y naturaleza: **firma del FBOH**.
2. Políticas contables: costeo (decisión D4), depreciación, provisiones, redondeo, materialidad de diferencias.
3. Reglas de asiento por tipo de documento (tabla documento → cuentas debe/haber → centro de costo): **firma del FBOH**. Se cargan en la skill `erp-reglas-contables`.
4. Diarios, numeración y matriz de permisos con segregación de funciones (C16).
5. Inventario de reportes y procesos contables de Oracle (F8) y **habilitación del acceso a Oracle desde AuditERP** (sección 5.3: fuente confirmada, usuario de solo lectura, rotación de `SYSTEM`, prueba de humo).
6. ADR-001: modelo de datos, librería decimal, estrategia de triggers. ADR-002: interfaz con Oracle. ADR-003: feature flags y despliegue.
7. Terceros únicos: depuración de clientes y proveedores por RUC o cédula (herramientas de `AuditERP/`).
8. Creación de agentes y skills (sección 3.2), plantillas de tarea y acta.
9. Backlog de las fases 1 y 2 con criterios de aceptación.

Agentes: `erp-arquitecto`, `erp-datos`, `erp-docs`.
**Salida:** plan de cuentas, políticas y reglas firmadas por el FBOH; acta firmada por el GM.

### Fase 1: Contabilidad general (2 meses / 1 mes)

Épicas:
- E1.1 Plan de cuentas y centros de costo (CRUD con historial; sin borrar cuentas con movimientos).
- E1.2 Ejercicios y períodos (apertura, cierre, bloqueo, reapertura auditada).
- E1.3 Asientos: manuales, recurrentes, de reversa, de apertura; contabilización con numeración (C1–C5, C8–C12, C16).
- E1.4 Libro diario, libro mayor y balance de comprobación (por período, acumulado, comparativo; exportación).
- E1.5 Saldos iniciales migrados desde Oracle a un cierre de mes acordado.
- E1.6 Interfaz contable con Oracle y conciliación automática (sección 5.3).
- E1.7 Asientos automáticos de viáticos del SPI (primer origen interno; reutiliza la validación SRI de `viaticosSriEnrichment.service.js`).

Criterios de salida:
- [ ] C1–C5, C8–C12 y C16 con pruebas en verde.
- [ ] Balance de comprobación del ERP = Oracle en un **cierre de prueba** (F1).
- [ ] Interfaz con Oracle importando a diario sin duplicados (prueba de reejecución).
- [ ] Acta firmada por el FBOH → bono del módulo Contabilidad general.

### Fase 2: Libros auxiliares, tesorería y activos fijos (2 meses / 1 mes)

Épicas:
- E2.1 Auxiliares de clientes y proveedores: partidas abiertas, cobros y pagos parciales, cruces, anticipos, antigüedad (al estilo de la conciliación de partidas de Odoo y de SAP FI-AR/AP).
- E2.2 Auxiliar de empleados (préstamos, viáticos por liquidar).
- E2.3 Tesorería: cuentas bancarias, carga de extractos, conciliación bancaria, flujo de caja.
- E2.4 Activos fijos: registro, depreciación mensual automática, bajas y ventas (NIIF para PYMES, sección 17).
- E2.5 Cierre mensual guiado (lista C13) y estados financieros (C14).
- E2.6 Saldos abiertos de clientes y proveedores migrados desde Oracle.

Criterios de salida:
- [ ] C6, C7, C13 y C14 con pruebas en verde.
- [ ] Auxiliares = cuentas de control; antigüedad = Oracle (F2); conciliación bancaria (F3); depreciación (F4).
- [ ] Acta del FBOH → bonos de CxC/CxP, Tesorería y Activos fijos.

### Puerta de estabilización contable (2 meses, igual en ambos planes)

- Cierre en paralelo del mes N y del mes N+1, completos (mayor, auxiliares, bancos, activos y estados financieros).
- Diferencias: registro, causa raíz y corrección, o aprobación escrita del FBOH.
- 30 días sin incidentes críticos; pruebas de cuadre en verde todos los días.
- Estados financieros informados al auditor externo (F5).
- **Acta de estabilización** firmada por el FBOH y el GM: fija la fecha desde la cual el ERP es el **libro contable oficial** y Oracle deja de recibir asientos manuales.
- En producción solo se hacen correcciones. En el ambiente de pruebas: diseño de la Fase 3 (plan base) o construcción de las fases 3 a 5 (plan acelerado).

### Fase 3: Fiscal SRI (1,5 meses / dentro de los meses 4,5 a 5,5)

Normativa: ficha técnica offline **v2.34** y ATS (ficha del 07/02/2025, catálogo del 06/08/2026, programa 1.19.0), o la versión que esté vigente al iniciar la fase (sección 4.5).

Épicas: secuenciales por establecimiento y punto de emisión; XML según los XSD de la ficha 2.34 y firma XAdES-BES; servicios SOAP de recepción y autorización; envío y autorización; RIDE; factura, notas de crédito y débito, retenciones, liquidaciones de compra, guía de remisión; ATS; asientos automáticos de cada comprobante.

Criterios de salida:
- [ ] Pruebas aprobadas en el ambiente de pruebas del SRI para cada tipo de comprobante.
- [ ] Validación del asesor tributario.
- [ ] Emisión en paralelo con Oracle sin diferencias durante el período acordado.
- [ ] Los asientos de facturación dejan de importarse desde Oracle (tabla de corte).

### Fase 4: Maestros e inventario por lote (2,5 meses / dentro de los meses 4,5 a 5,5)

Épicas: producto único con equivalencias a los 6 catálogos del SPI; bodegas y ubicaciones; lotes con estados (cuarentena, liberado, bloqueado, vencido); movimientos inmutables de doble entrada; FEFO; toma física; kardex valorado con costo promedio ponderado; asientos de inventario; reemplazo del CSV en `product-inventory`.

Criterios de salida:
- [ ] Toma física = ERP con diferencias justificadas.
- [ ] Kardex valorado = cuenta de inventario del mayor.
- [ ] Logística opera 1 mes sin el CSV.
- [ ] Validación de Calidad (estados de lote) contra la **Resolución ARCSA-DE-2026-003-DASP**, vigente desde ≈ enero de 2027.

### Fase 5: Compras, ventas y despacho (2 meses / meses 5,5 a 6)

Épicas: órdenes de compra desde la aprobación del SPI; recepción con cuarentena; liquidación de importaciones (costo en destino); pedidos desde expedientes, contratos públicos y techos de entrega; picking FEFO; guía de remisión; comodatos serializados; asientos automáticos.

Criterios de salida:
- [ ] Un ciclo completo compra → venta → cobro cuadrado en el mayor y en paralelo con Oracle.
- [ ] Ningún asiento operativo sigue llegando desde Oracle.

### Fase 6: Corte de Oracle (1 mes / al cierre del mes 6, máximo 7)

- Fin de la interfaz contable; migración final; Oracle en **solo lectura** durante el período de conservación.
- Auditoría de saldos firmada por el FBOH. Acta de corte firmada por el FBOH y el GM → bono de corte.

---

## 7. Cronogramas

**Plan base (2 suscripciones, 14 meses)**

| Mes | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F0 | ■ | | | | | | | | | | | | | |
| F1 | | ■ | ■ | | | | | | | | | | | |
| F2 | | | | ■ | ■ | | | | | | | | | |
| Puerta | | | | | | ■ | ■ | | | | | | | |
| F3 | | | | | | | | ■ | ▪ | | | | | |
| F4 | | | | | | | | | ▪ | ■ | ■ | | | |
| F5 | | | | | | | | | | | | ■ | ■ | |
| F6 | | | | | | | | | | | | | | ■ |

**Plan acelerado (4 suscripciones, ≈ 6 meses)**: ver la tabla de la sección 10.3 de la propuesta. Hitos: contabilidad general en el mes 1,5, acta de estabilización en el mes 4,5, fin del CSV en el mes 5,5 y corte de Oracle en el mes 6 (máximo 7). **Revisión obligatoria en el mes 3:** si no se cumple el ritmo, se pasa al plan base sin perder lo construido.

---

## 8. Pruebas y validación

| Nivel | Qué | Quién | Cuándo |
|---|---|---|---|
| Unitarias | Reglas de asiento, cálculos, redondeo | erp-qa | Cada tarea |
| Integración con base de datos | Triggers C1–C8, concurrencia de numeración, idempotencia | erp-qa | Cada tarea que toca el esquema |
| Conciliación | ERP frente a Oracle por cuenta y período | erp-datos | Diario desde la Fase 1 |
| E2E por rol | Flujos en el ambiente local con `prueba.<rol>` | erp-qa | Cada pantalla |
| Cierre en paralelo | Cierre completo frente a Oracle | FBOH + erp-datos | Fases 1 y 2, y la puerta |
| Validación GxP | IQ/OQ/PQ y trazabilidad requisito → prueba | erp-docs + Calidad | Al cierre de cada fase |

Juego de datos de prueba: un mes real anonimizado de Oracle más casos límite (decimales, notas de crédito, pagos parciales, anticipos, reversas, cierre anual).

---

## 9. Despliegue y operación

1. Desarrollo en un worktree por tarea, sobre la rama `erp/...`.
2. Ambiente local: `scripts/staging_local.ps1` y cuentas de prueba por rol.
3. Migración `ERP-0NN` aplicada en Neon (Secret Manager) **antes** del despliegue y verificada con `SELECT code FROM erp_meta.migrations ORDER BY code`; si el despliegue falla, revisar en los logs `does not exist`.
4. Despliegue en Cloud Run **desde la rama aprobada**: verificar que lo que se despliega coincide con lo revisado.
5. Feature flag por fase; se activa solo con su acta.
6. Respaldo diario (el job de respaldo a Drive ya existe) y prueba de restauración mensual.
7. Reversa: cada migración tiene un procedimiento de reversa documentado; las tablas contables nunca se borran.

---

## 10. Seguimiento

- **Semanal (EIT):** tareas cerradas, bloqueos, hallazgos abiertos de los revisores.
- **Mensual (GM, FBOH, Wellbeing & Culture Partner):** avance frente al plan, diferencias de conciliación, costo de suscripciones, bonos devengados, riesgos.
- Indicadores:

| Indicador | Meta |
|---|---|
| Diferencias ERP frente a Oracle sin explicar al cierre | 0 |
| Pruebas de cuadre e invariantes en verde | 100 % todos los días |
| Incidentes críticos en producción por fase | 0 en los 30 días posteriores al acta |
| Desvío de plazo por fase | ≤ 25 % (encima de eso aplica la regla de bonos) |
| Hallazgos críticos de revisión abiertos al cerrar una tarea | 0 |

---

## 11. Activación (solo con la propuesta firmada)

- [ ] Recibir el acta con D1 a D10 firmadas y el ritmo elegido (D10).
- [ ] Contratar las suscripciones (2 o 4) y registrar el gasto (F7).
- [ ] Crear las ramas base `erp/main` y los worktrees por carril.
- [ ] Crear los agentes en `.claude/agents/` y las skills `erp-reglas-contables` y `erp-mapa-modulos`.
- [ ] Agendar las sesiones de la Fase 0 con el FBOH (plan de cuentas, políticas, reglas de asiento) y con el auditor externo.
- [ ] Crear `ERP-001_erp_meta_y_esquemas.sql` (tabla `erp_meta.migrations` y esquemas vacíos) y `backend/src/modules/erp-ledger/CONTEXT.md` como punto de partida.
- [ ] Habilitar el acceso a Oracle desde AuditERP (sección 5.3): fuente confirmada, usuario `ERP_BRIDGE_RO`, rotación de `SYSTEM` y retiro de la credencial del README.
- [ ] Descargar y archivar en `erp/normativa/` la ficha técnica offline del SRI v2.34 con sus XSD, la ficha y el catálogo del ATS, el plan de cuentas de la Supercias y la Resolución ARCSA-DE-2026-003-DASP.
- [ ] Publicar el cronograma con fechas reales a partir del día de inicio.

---

## 12. Referencias

| Tema | Referencia | Para qué se usa |
|---|---|---|
| Contabilidad general | SAP S/4HANA FI-GL (Universal Journal, documento contable inmutable con reversa) | Modelo de asiento, reversa, ledger único |
| Partidas abiertas | SAP FI-AR/AP; Odoo `account.move`, `account.partial.reconcile` | Auxiliares, pagos parciales y cruces |
| Bloqueo de períodos | Odoo `lock dates` (fecha de bloqueo general y fiscal) | C4 |
| Activos fijos | SAP FI-AA; NIIF para PYMES, sección 17 | Depreciación y bajas |
| Patrones de software contable | Martin Fowler, *Analysis Patterns* (Account, Accounting Entry, Posting Rule) | Reglas de asiento como datos |
| Ledger en PostgreSQL | Diseños públicos de ledgers de doble entrada (invariantes en la base de datos, inmutabilidad, idempotencia) | C1, C2, C5 e idempotencia |
| Estados financieros | NIIF para PYMES (tercera edición desde 2027, por confirmar su adopción); plan de cuentas oficial de la Superintendencia de Compañías | C14, `scvs_code` |
| Fiscal Ecuador | SRI: ficha técnica de comprobantes electrónicos esquema offline **v2.34** (jul. 2026, XAdES-BES, SOAP); ATS: ficha del 07/02/2025, catálogo del 06/08/2026, programa 1.19.0 | Fase 3 (detalle y enlaces en la sección 4.5) |
| Sanitario | **ARCSA-DE-2026-003-DASP** (dispositivos médicos, vigente desde ≈ enero de 2027; deroga la ARCSA-DE-026-2016-YMIH); BPA/BPD/BPT. Calidad confirma si la ARCSA-DE-030-2020 citada en la propuesta sigue vigente | Fase 4 |
| Datos personales | Ley Orgánica de Protección de Datos Personales | Seguridad |
| Integridad de datos | ALCOA+ (GxP) | Auditoría y validación |
| ERP locales | Microplus (referencia de localización ecuatoriana) | Reportes y formularios locales |
| Interno | Propuesta FAM-ERP v1.5; `AuditERP/` (diccionario de 91 tablas Oracle); `docs/validation/` | Base de todo el plan |

> Las versiones exactas de las normas (ficha técnica SRI, catálogo de la Superintendencia de Compañías, ARCSA)
> se confirman en la Fase 0 con el asesor tributario, el FBOH y Calidad. Este plan no es un dictamen legal ni contable.
