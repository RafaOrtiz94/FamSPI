# Plan de ejecución y programación FAM LabControl (0 → 100 %)

> **Estado:** borrador. **Se ejecuta solo si la Propuesta FAM-LabControl v1.1 está firmada** por el General Manager, el Sales Manager, el Finance Business Operations Head y el Wellbeing & Culture Partner (decisiones D1 a D7).
> **Responsable de ejecución:** Enterprise IT Operations Head (EITOH), que orquesta los agentes de IA.
> **Fecha:** 21/11/2026 · **Versión:** 0.2
> **Decisiones técnicas confirmadas por el EITOH (21/11/2026):** pila tecnológica de la sección 5.2 (React 19 + Vite + TypeScript + Tailwind 4, sin Bootstrap) y rutas internas `/internal/labcontrol/v1/*` de la sección 5.5.

---

## 0. Resumen en una página

| Tema | Decisión |
|---|---|
| Qué es | Plataforma web SaaS multicliente para que cada cliente de Famproject controle sus consumibles: inventario por equipo o área, consumo real, alertas configurables, pedido sugerido y predicción |
| Dónde vive | **Fuera del SPI**: repositorio, servicio, base de datos y dominio propios. Los usuarios externos nunca entran al SPI |
| Cómo se conecta al SPI | API interna autenticada entre servicios + cola de eventos (outbox) que el SPI ya tiene. El SPI entrega cliente, catálogo, expedientes, despachos, techos (cantidades máximas), saldos y predicciones; LabControl devuelve consumos, aperturas, pedidos aprobados y alertas |
| UI | "Simple pero bonito": pocas acciones por pantalla, ilustraciones interactivas, iconos, estados vacíos que enseñan, nada colapsado, responsive desde 360 px |
| Móvil | PWA instalable en iOS y Android (como el SPI), con **notificaciones push** en el iPhone desde la pantalla de inicio |
| Plazo | Plan base ≈ 11,5 meses (2 suscripciones) · Plan acelerado ≈ 6 meses (4 suscripciones) |
| Avance | Se mide de 0 a 100 % con pesos por fase (sección 7) |
| Migraciones | Numeradas desde `LC-001` |

---

## 1. Reglas que no se negocian

1. **Un cliente nunca ve datos de otro.** Seguridad a nivel de fila (RLS) activada y **forzada** en cada tabla con `tenant_id`; la app se conecta con un rol sin `BYPASSRLS`. Prueba automática de fuga en cada despliegue. Si falla, no se despliega.
2. **Cero datos de pacientes.** Solo cantidades: pruebas por día, envases, lotes. El conector del LIS envía totales agregados.
3. **Inventario inmutable.** Los movimientos (recepción, apertura, ajuste, traspaso, baja) no se editan ni se borran: se revierten con otro movimiento. Las existencias se derivan de los movimientos.
4. **El SPI es la fuente de verdad comercial.** Catálogo, techos, saldos de contrato y despachos se leen del SPI; LabControl no los inventa ni los modifica. Un pedido aprobado en LabControl entra al SPI como pedido del expediente y sigue el flujo actual.
5. **Todo cambio pasa primero por staging local** con cuentas de prueba por rol, igual que el SPI.
6. **Migraciones verificadas antes de cada despliegue.** Ninguna versión sale si su migración no está aplicada en el entorno destino.
7. **Credenciales solo en Secret Manager** (proyecto de GCP propio de LabControl). Nunca en `.env` de producción, en el repositorio ni en documentos.
8. **La UI se aprueba antes de programarla:** cada pantalla tiene boceto aprobado por el EITOH y validado con un usuario del cliente piloto.
9. **Precisión medida, no prometida.** Se publica la medición mensual con el método fijo de la propuesta (±10 %, WAPE, RMSSE, sesgo). Nunca se anuncia "100 %" de predicción.

---

## 2. Gobierno del proyecto

| Persona | Rol en el proyecto |
|---|---|
| General Manager (GM) | Patrocinador; aprueba fases, capacidad y cierre |
| Sales Manager (SM) | Dueño comercial: pilotos, modelo comercial, mensaje de precisión, adopción; firma el acta de cierre |
| Finance Business Operations Head (FBOH) | Costos, infraestructura, modelo de cobro si se aprueba |
| Wellbeing & Culture Partner (WCP) | Bono único al cierre y su verificación |
| Enterprise IT Operations Head (EITOH) | Arquitectura, orquestación de agentes, revisión y aprobación de cada cambio |
| Jefe de Servicio Técnico | Configuración de equipos y conector LIS en el cliente; soporte de primer nivel con Comercial |
| Jefe de Operaciones / Logística | Despachos, lotes, respuesta a pedidos sugeridos |
| Legal | Acuerdo de tratamiento de datos, contratación pública |
| Usuario clave por piloto | Jefe de laboratorio del cliente: valida bocetos y flujos |

### Matriz RACI por entregable

| Entregable | GM | SM | FBOH | EITOH | Serv. Téc. | Legal |
|---|---|---|---|---|---|---|
| Elección de pilotos (D2) | A | R | C | C | C | I |
| Acuerdo de tratamiento de datos | A | C | I | C | I | R |
| Sistema de diseño y bocetos | I | C | I | A/R | I | – |
| API de integración SPI ↔ LabControl | I | I | I | A/R | I | – |
| Multicliente y prueba de fuga | I | I | I | A/R | – | C |
| Inventario y recepción | I | C | I | A/R | C | – |
| Alertas y push | I | C | I | A/R | C | – |
| Conector LIS | I | I | I | A | R | C |
| Motor de predicción y medición | C | C | I | A/R | C | – |
| Incorporación de clientes | A | R | C | C | R | I |
| Acta de cierre (bono único) | A | R | C | R | I | – |

R = realiza · A = aprueba · C = consultado · I = informado

---

## 3. Orquestación de agentes

### 3.1 Modelo

- El EITOH es el único humano que escribe al repositorio por medio de los agentes. Ningún agente hace *merge* ni despliega.
- Cada agente tiene un archivo de definición en `.claude/agents/lc-*.md` del repositorio de LabControl, con su alcance, sus herramientas y los criterios de esta sección.
- Plan base: 2 suscripciones → 2 hilos de construcción en paralelo (backend + frontend). Plan acelerado: 4 suscripciones → 4 hilos (backend, frontend, datos/predicción, QA/integración).
- El trabajo se reparte por **módulo vertical** (tabla → API → pantalla → prueba), no por capa, para que cada entrega sea usable.

### 3.2 Catálogo de agentes

| Agente | Responsabilidad | No hace |
|---|---|---|
| `lc-arquitecto` | ADRs, modelo de datos, contratos de API (OpenAPI), RLS, plan de migraciones | Código de pantallas |
| `lc-backend` | Servicios Express, SQL, migraciones `LC-NNN`, jobs, integración SPI | Cambios en el SPI sin ADR aprobado |
| `lc-integracion-spi` | Endpoints internos en el SPI (`/internal/labcontrol/v1`), eventos del outbox, mapeos | Exponer datos de otros módulos del SPI |
| `lc-frontend` | Pantallas, componentes, PWA, push en el navegador | Inventar estilos fuera del sistema de diseño |
| `lc-disenador-ui` | Sistema de diseño, bocetos, ilustraciones, microinteracciones, accesibilidad | Lógica de negocio |
| `lc-datos-prediccion` | Conciliación de consumo, conector LIS, modelos por familia, medición mensual | Cambiar el método de medición sin aprobación |
| `lc-qa` | Pruebas unitarias, de integración, E2E (Playwright, también en WebKit/iPhone), prueba de fuga entre clientes | Corregir código de producción |
| `lc-revisor-senior` | Revisión de cada PR con los criterios 4.2 y 4.3 | Aprobar su propio código |
| `lc-docs` | `CONTEXT.md` por módulo, guías de usuario por rol, notas de versión | – |

### 3.3 Ciclo de vida de una tarea

1. El EITOH crea la tarea con objetivo, criterio de aceptación y fase.
2. `lc-arquitecto` confirma el contrato (tabla, endpoint, evento) si la tarea lo toca.
3. `lc-disenador-ui` entrega el boceto si hay pantalla, y el EITOH lo aprueba.
4. El agente constructor programa en una rama `lc/<fase>-<tema>`, con pruebas.
5. `lc-qa` ejecuta la suite y la prueba de fuga.
6. `lc-revisor-senior` revisa y deja hallazgos.
7. El EITOH revisa, prueba en staging local con cuentas `prueba.<rol>@<tenant-demo>` y hace el *merge*.
8. `lc-docs` actualiza `CONTEXT.md` y la guía si cambió el comportamiento visible.

### 3.4 Definition of Done

- [ ] Criterio de aceptación cumplido y demostrado en staging local.
- [ ] Pruebas nuevas en verde; cobertura del módulo ≥ 80 % en servicios.
- [ ] La prueba de fuga entre clientes pasa.
- [ ] La migración `LC-NNN` es idempotente y está registrada en `lc_meta.migrations`.
- [ ] La pantalla cumple los criterios de UI de 4.1 en 360 px, 768 px y 1280 px, y en Safari iOS.
- [ ] Hay auditoría del cambio en `audit.logs` para toda escritura.
- [ ] `CONTEXT.md` está actualizado.

---

## 4. Criterios transversales

### 4.1 Criterios de UI/UX: "simple pero bonito"

**Principios**

| # | Principio | Cómo se verifica |
|---|---|---|
| U1 | **Una pantalla, una tarea principal.** Un botón primario visible por vista | Revisión del boceto |
| U2 | **Nada colapsado.** Máximo 5 a 7 elementos de navegación; tarjetas con aire (espaciado mínimo de 16 px en móvil y 24 px en escritorio); nunca tablas de más de 6 columnas en móvil: se convierten en tarjetas | Captura en 360 px |
| U3 | **Lenguaje del laboratorio**, no del sistema: "Me quedan 9 días de ALB2", no "cobertura_dias = 9" | Revisión con el usuario piloto |
| U4 | **Semáforo consistente:** verde = cubierto, ámbar = atención, rojo = acción hoy. Siempre con icono y texto, nunca solo color | Prueba de contraste y de daltonismo |
| U5 | **Estados vacíos que enseñan:** ilustración + una frase + un botón ("Aún no registras aperturas. Escanea el primer kit") | Cada lista tiene su estado vacío |
| U6 | **Ilustraciones interactivas con propósito:** el mapa del laboratorio (áreas → equipos), el "tanque" de cobertura que se vacía, la línea de vida del lote. Nunca decoración que compita con el dato | Revisión de diseño |
| U7 | **Iconos de una sola familia** (Lucide), con etiqueta en las acciones; tamaño mínimo táctil de 44 × 44 px | Auditoría de componentes |
| U8 | **Movimiento sutil:** transiciones de 150 a 250 ms; respeta `prefers-reduced-motion` | Prueba con la preferencia activa |
| U9 | **Escanear es la acción más rápida:** botón flotante de escaneo en móvil, a un toque desde cualquier pantalla | E2E: recepción en ≤ 3 toques |
| U10 | **Accesibilidad WCAG 2.2 AA:** contraste, foco visible, lectores de pantalla, texto escalable al 200 % | axe en CI + revisión manual |
| U11 | **Rendimiento:** LCP < 2,5 s en 4G, INP < 200 ms, bundle inicial < 200 KB comprimido | Lighthouse CI |
| U12 | **Marca del cliente:** logo y color de acento por cliente sin romper el sistema (el acento solo cambia botones y resaltes) | Prueba con 3 temas |
| U13 | **Modo claro y oscuro** con los mismos tokens | Captura de ambos modos |

**Mapa de pantallas (máximo 5 en la navegación principal)**

| Pantalla | Qué responde en 3 segundos | Elementos visuales |
|---|---|---|
| **Inicio** | "¿Qué tengo que hacer hoy?" | Tarjetas de acción (recibir 2 despachos, aprobar 1 pedido, 3 lotes por vencer), anillo de cobertura general, alertas del día |
| **Mi laboratorio** | "¿Cómo está cada área y equipo?" | Mapa interactivo de áreas → equipos; al tocar un equipo, sus productos con el tanque de cobertura |
| **Inventario** | "¿Qué tengo, dónde y hasta cuándo?" | Lista por producto con lotes, vencimientos en línea de tiempo, filtros por área, equipo y temperatura |
| **Pedidos** | "¿Qué debo pedir y dónde está lo que pedí?" | Pedido sugerido editable con explicación ("por qué 4 kits"), saldo del contrato en barra, seguimiento del despacho en pasos |
| **Más** | Alertas, informes, configuración, usuarios | Lista de iconos grandes |

Botón flotante fijo: **Escanear** (recepción, apertura, conteo).

**Pantallas de configuración del cliente (asistente, no formulario largo)**

Se hace en 6 pasos con progreso visible: sedes → áreas → equipos → procesos → condiciones → alertas. Cada paso precarga lo que el SPI ya sabe del cliente (sedes, equipos en comodato, procesos y techos de sus business cases), así que el cliente solo confirma y ajusta.

**Sistema de diseño (Fase 1, antes de cualquier pantalla de negocio)**

- Tokens: color (neutros, acento por cliente, semáforo), tipografía (1 familia variable, 5 tamaños), espaciado en escala de 4, radios, sombras, movimiento.
- Componentes base: botón, campo, selector, tarjeta, insignia de estado, tanque/anillo de cobertura, línea de tiempo de lote, paso a paso, hoja inferior (*bottom sheet*) en móvil, diálogo, aviso (*toast*), estado vacío.
- Biblioteca de ilustraciones SVG propias (laboratorio, equipo, kit, refrigerador, camión, calendario), coloreables con los tokens, animables con CSS.
- Catálogo vivo de componentes (Storybook o Ladle) publicado en staging.

### 4.2 Criterios de desarrollador senior full stack

| # | Criterio |
|---|---|
| S1 | TypeScript estricto en backend y frontend; tipos de la API generados desde OpenAPI (`packages/contracts`) y compartidos |
| S2 | Validación de entrada en el borde (Zod) para cada endpoint y cada evento recibido del SPI |
| S3 | SQL parametrizado; nada de SQL concatenado; consultas con índice demostrado (`EXPLAIN`) en listas grandes |
| S4 | `tenant_id` se toma del token y se fija con `SET LOCAL app.tenant_id` por transacción; nunca del cuerpo de la petición |
| S5 | Idempotencia: toda escritura que venga de un escaneo, de un evento o del SPI lleva `idempotency_key` con restricción única |
| S6 | Cantidades en `NUMERIC(14,3)`; fechas de vencimiento como `date`; horas en `timestamptz` con la zona del cliente solo en la vista |
| S7 | Errores con forma única `{ ok:false, code, message, details }`; códigos de negocio documentados |
| S8 | Observabilidad: logs estructurados con `tenant_id` y `correlation_id`, métricas por endpoint, alertas de error en Cloud Monitoring |
| S9 | Sin dependencias nuevas sin motivo escrito en el PR; preferir lo nativo de la plataforma |
| S10 | Funciones de menos de 60 líneas y servicios de menos de 800; si crecen, se dividen por caso de uso (lección del `permisos.service.js` del SPI) |
| S11 | Seguridad OWASP ASVS nivel 2: límite de tasa, cabeceras de seguridad, CSRF no aplica (tokens en cabecera), carga de archivos con tipo y tamaño validados |
| S12 | Sin lógica de negocio en el frontend que no esté también en el backend |

### 4.3 Criterios de inventario, contrato y finanzas

| # | Criterio |
|---|---|
| F1 | **Conciliación exacta:** existencias = Σ entradas − Σ salidas por producto, lote y ubicación, verificable por consulta en cualquier fecha |
| F2 | **Consumo conciliado** del período = existencia inicial + recepciones − existencia final − bajas con motivo |
| F3 | **Saldo de contrato** leído del SPI (techo − despachado); LabControl solo muestra y alerta. Un pedido sugerido nunca supera el saldo |
| F4 | **FEFO:** la apertura sugiere siempre el lote que vence primero |
| F5 | **Vencidos y bajas valorizados** con el precio del expediente, para el informe de pérdidas evitadas |
| F6 | **Costo por cliente** de la infraestructura medido mensualmente (lo revisa el FBOH) |

### 4.4 Criterios de predicción y medición

| # | Criterio |
|---|---|
| P1 | El método de medición es fijo y versionado (`lc_meta.metric_method`); cambiarlo exige aprobación del GM y del SM |
| P2 | Se publican cada mes por cliente y por familia: % de productos dentro de ±10 %, WAPE, RMSSE y sesgo |
| P3 | Todo pronóstico guarda método, versión del modelo, rango (P10–P90) y error medido después |
| P4 | El modelo de cada familia se elige por *backtesting* con validación temporal, nunca por preferencia |
| P5 | El stock de seguridad sale del rango del pronóstico y del nivel de servicio objetivo configurado |
| P6 | Metas: 60 % de productos dentro de ±10 % a 3 meses de datos reales, 75 % a 6 y 85 % a 12; cero quiebres evitables |

---

## 5. Arquitectura de referencia

### 5.1 Vista general

```
┌──────────────── Cliente (navegador / iPhone PWA) ────────────────┐
│ app.labcontrol  — React + PWA + Web Push                         │
└───────────────┬──────────────────────────────────────────────────┘
                │ HTTPS (JWT del tenant)
┌───────────────▼───────────────┐     ┌──────────────────────────┐
│ labcontrol-api (Cloud Run)    │◄───►│ Neon: base labcontrol    │
│ Express + TS, RLS por tenant  │     │ (proyecto y rol propios) │
│ jobs: alertas, push, pronóst. │     └──────────────────────────┘
└───────┬───────────────▲───────┘
        │ API interna   │ eventos (outbox del SPI → webhook firmado)
        │ (OIDC + HMAC) │
┌───────▼───────────────┴───────┐     ┌──────────────────────────┐
│ SPI backend (existente)       │     │ Conector LIS en cliente  │
│ /internal/labcontrol/v1/*     │     │ archivo diario o servicio│
└───────────────────────────────┘     └───────────┬──────────────┘
                                                  │ totales por día y equipo
                                                  ▼ labcontrol-api /ingest/lis
```

### 5.2 Pila tecnológica

| Capa | Elección | Motivo |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript, React Router 7, TanStack Query | El equipo ya domina React/Router/Query del SPI; Vite reemplaza a CRA, que ya no tiene mantenimiento |
| Estilos | Tailwind CSS 4 con tokens propios + primitivas accesibles Radix | Un solo sistema; sin mezclar Bootstrap como en el SPI |
| Iconos | Lucide | Una familia, ligera, consistente |
| Movimiento | CSS + Motion para las ilustraciones interactivas | Mínimo necesario |
| Gráficos | Recharts para series simples; SVG propio para tanque, anillo y línea de lote | Control visual total en los elementos de marca |
| PWA | `vite-plugin-pwa` (Workbox): manifest, service worker, caché de la app, pantalla sin conexión | Mismo comportamiento que el SPI |
| Escaneo | `BarcodeDetector` nativo donde exista y respaldo con ZXing (en iOS no hay `BarcodeDetector`) | GS1 DataMatrix y QR |
| Backend | Node.js 22 LTS + Express 5 + TypeScript, `pg` | Igual que el SPI |
| Base de datos | Neon PostgreSQL 17, proyecto propio, RLS forzada | Separación total del SPI |
| Push | `web-push` con VAPID (igual que el SPI) | Funciona en Chrome, Edge, Firefox y Safari (macOS e iOS 16.4+ en la pantalla de inicio) |
| Correo | Proveedor transaccional (a decidir en la Fase 0) | Canal de respaldo de las alertas |
| Jobs | Cloud Scheduler → endpoints protegidos de Cloud Run | Sin instancia fija para cron |
| Despliegue | Cloud Run, proyecto GCP propio, Secret Manager, Artifact Registry | Mismo modelo del SPI |
| Pruebas | Vitest, Supertest, Playwright (Chromium + WebKit + perfil iPhone) | Cubrir Safari es obligatorio |

### 5.3 Repositorio

```
fam-labcontrol/
  apps/
    api/            # Express + TS: modules/<nombre>/{routes,controller,service}.ts + CONTEXT.md
    web/            # React + Vite + PWA
  packages/
    contracts/      # OpenAPI + tipos generados + esquemas Zod
    ui/             # sistema de diseño, ilustraciones SVG
  migrations/       # LC-001_... en adelante
  e2e/              # Playwright por rol
  .claude/agents/   # lc-*.md
```

### 5.4 Tablas núcleo (borrador para el ADR-001)

| Esquema.tabla | Contenido |
|---|---|
| `lc_meta.migrations` | Registro de migraciones aplicadas (código, checksum, fecha) |
| `core.tenants` | Cliente: nombre, `spi_client_id`, logo, acento, zona horaria, estado |
| `core.sites`, `core.areas`, `core.storage_locations` | Sedes, áreas, ubicaciones con temperatura |
| `core.equipment` | Equipo: serie, `spi_equipment_id`, comodato/propio, área |
| `core.processes` | Proceso: `spi_business_case_id` / `spi_consumable_file_id`, tipo (público/privado), vigencia |
| `core.process_conditions` | Turnos, días, controles, calibraciones, estabilidad, desperdicio aceptado |
| `core.users`, `core.memberships` | Usuario y rol por tenant (y por sede si aplica) |
| `catalog.products`, `catalog.product_versions` | Copia de lectura del catálogo del SPI (presentación DET/KIT, estabilidad, GS1) |
| `catalog.process_limits` | Techos y cantidades máximas por producto y proceso, sincronizados del SPI |
| `inv.movements` | Movimiento inmutable: tipo, producto, lote, vencimiento, ubicación, cantidad, origen, `idempotency_key` |
| `inv.open_kits` | Kit abierto: fecha de apertura, estabilidad restante |
| `inv.stock` (vista materializada) | Existencias por producto, lote y ubicación |
| `use.daily_consumption` | Consumo diario por producto, equipo y proceso, con su fuente |
| `use.lis_daily_tests` | Pruebas por día, prueba y equipo (sin datos de pacientes) |
| `alerts.rules`, `alerts.events`, `alerts.deliveries` | Regla configurable, evento disparado, entrega por canal (en app, push, correo) con estado |
| `push.subscriptions` | Suscripción Web Push por usuario y dispositivo |
| `orders.suggestions`, `orders.suggestion_lines` | Pedido sugerido con explicación del cálculo y `spi_order_id` al aprobarse |
| `forecast.runs`, `forecast.values`, `forecast.metrics` | Corridas, valores con rango, medición mensual |
| `audit.logs` | Auditoría de escrituras |

Todas las tablas de negocio llevan `tenant_id uuid not null` y la política `USING (tenant_id = current_setting('app.tenant_id')::uuid)`.

### 5.5 Integración con el SPI

**Lo que LabControl obtiene del SPI**

| Dato | Endpoint interno del SPI (nuevo) | Fuente actual en el SPI |
|---|---|---|
| Cliente, sedes y contactos | `GET /internal/labcontrol/v1/clients/:id` | módulo `clients` |
| Equipos instalados del cliente | `GET .../clients/:id/equipment` | `equipment-management` |
| Procesos (business cases y expedientes vigentes) | `GET .../clients/:id/processes` | `business-case`, `consumable-files` |
| Catálogo de consumibles y versiones | `GET .../catalog?updated_since=` | catálogo de consumibles y versiones de producto |
| **Techos y cantidades máximas** por producto y proceso | `GET .../processes/:id/limits` | `delivery-ceilings`, `public-delivery-plans` |
| Saldo de contrato (techo − despachado) | `GET .../processes/:id/balance` | `consumable-files` |
| **Predicciones del SPI** (determinaciones) | `GET .../processes/:id/predictions` | `business-case` (`/determinations/predictions`) |
| **Pedidos y despachos** con lote y vencimiento | `GET .../processes/:id/orders` + eventos | `consumable-files` |
| Disponibilidad en bodega de Famproject | `GET .../catalog/:productId/availability` | `product-inventory` |
| Paradas de equipo | eventos | `mantenimientos` |

**Eventos del SPI → LabControl** (con la cola `integrationOutbox` que el SPI ya tiene, entregados por webhook firmado):
`dispatch.created`, `dispatch.cancelled`, `order.status_changed`, `ceiling.updated`, `catalog.product_changed`, `equipment.downtime`, `process.created/closed`.

**Lo que LabControl envía al SPI:**

| Dato | Endpoint | Efecto en el SPI |
|---|---|---|
| Pedido sugerido aprobado | `POST /internal/labcontrol/v1/orders` | Crea el pedido en el expediente; sigue el flujo actual de despacho |
| Recepción confirmada | `POST .../receipts` | Equivale a la confirmación por QR actual |
| Consumo conciliado mensual | `POST .../consumption` | Alimenta el aprendizaje del motor del business case |
| Alertas para Famproject | `POST .../alerts` | Notificación interna al asesor y a Operaciones |

**Seguridad entre servicios**

- Cloud Run a Cloud Run con **token OIDC** de la cuenta de servicio `labcontrol-api@` (audiencia = URL del SPI) **y** firma HMAC del cuerpo con un secreto de Secret Manager.
- El SPI acepta en `/internal/labcontrol/*` solo esa cuenta de servicio y solo los clientes marcados como `labcontrol_enabled`.
- Toda llamada lleva `Idempotency-Key`; el SPI responde 409 ante duplicados con el resultado original.
- Los cambios en el SPI se limitan a: un módulo nuevo `backend/src/modules/labcontrol-bridge/`, la migración que agrega `clients.labcontrol_enabled` y los eventos nuevos del outbox. Se hacen con el flujo normal del SPI (staging local, migración aplicada en Neon antes del despliegue).

### 5.6 Motor de notificaciones push (incluido iOS)

**Canales:** en la app (centro de alertas), push, correo. Mensajería instantánea en una fase posterior.

**Flujo**

1. Un job o un evento dispara `alerts.events`.
2. El despachador resuelve destinatarios (rol, área, horario de silencio, preferencia por canal) y crea `alerts.deliveries`.
3. El trabajador de push envía con `web-push` y VAPID; registra resultado; si el endpoint responde 404/410, desactiva la suscripción.
4. Escalamiento: si nadie abre la alerta en el plazo configurado, se envía al siguiente nivel.
5. Agrupación: varias alertas del mismo tipo en 15 minutos se envían como una ("3 lotes vencen esta semana").

**Reglas específicas de iOS/iPadOS**

| Regla | Detalle |
|---|---|
| Versión mínima | iOS/iPadOS 16.4 o posterior |
| Instalación obligatoria | El push solo funciona si la app se agregó a la pantalla de inicio desde Safari ("Compartir → Agregar a inicio"). La app detecta `navigator.standalone` y muestra una guía ilustrada de 3 pasos |
| Permiso con gesto | `Notification.requestPermission()` solo tras un toque explícito ("Activar avisos"), nunca al cargar |
| Manifest | `display: "standalone"`, iconos 192/512 + `apple-touch-icon`, `theme_color`, nombre corto |
| Notificación siempre visible | Cada push recibido debe mostrar una notificación; si no, Safari revoca la suscripción |
| Distintivo | `navigator.setAppBadge(n)` con el número de acciones pendientes |
| Sin `topic` en endpoints de Apple | Igual que hace hoy el SPI en `webPush.service.js` |
| Push declarativo | Evaluar en la Fase 3 el formato de Web Push declarativo de Safari (iOS 18.4+), que no depende del service worker |
| Prueba | E2E en WebKit con perfil iPhone, más prueba manual en 2 iPhone reales (uno con la versión mínima soportada) antes de cada versión |

Se reutiliza lo aprendido en el SPI (`spi_front/src/core/push/webPush.js`, `core/pwa/PwaStatusContext.jsx`, `backend/src/modules/notifications/webPush.service.js`), copiado y adaptado, no importado: LabControl no depende del código del SPI.

---

## 6. Fases

Las duraciones se dan en formato **plan base / plan acelerado**.

### Fase 0: Descubrimiento y diseño (1 mes / 0,5 mes) · peso 8 %

> **En curso desde el 21/11/2026.** Entregables y estado: [fase0/README.md](fase0/README.md).

| Entregable | Criterio de salida |
|---|---|
| 2 clientes piloto elegidos (uno público y uno privado) | D2 firmada por el SM y el GM |
| Acuerdo de tratamiento de datos | Firmado por Legal y los pilotos |
| Modelo de configuración validado con los pilotos | Acta de validación |
| ADR-001 (datos y RLS), ADR-002 (integración SPI), ADR-003 (push e iOS) | Aprobados por el EITOH |
| Contrato OpenAPI v0 de `/internal/labcontrol/v1` (rutas confirmadas) | Detalle de campos revisado contra el código real del SPI |
| **Bocetos de baja fidelidad de las 5 pantallas y del asistente** | Probados con un usuario por piloto (5 tareas, ≥ 4 resueltas sin ayuda) |
| Línea base de precisión de los pilotos | Medida con el método fijo |
| Proyecto GCP, Neon, dominio y Secret Manager creados | Checklist de infraestructura |

### Fase 1: Plataforma multicliente y sistema de diseño (2 meses / 1 mes) · peso 17 %

> **Construida el 21/11/2026** (OQ preliminar; criterio de salida pendiente). Registro: [validacion/fases/FASE_1.md](validacion/fases/FASE_1.md).

- Migraciones `LC-001` a `LC-00x`: `lc_meta`, `core`, `catalog`, `audit`, roles de base de datos y RLS.
- Autenticación (correo + contraseña o Google), doble factor obligatorio para administradores, invitación de usuarios, roles por tenant.
- **Sistema de diseño completo** en `packages/ui`: tokens, componentes base, ilustraciones, catálogo vivo.
- Estructura de la PWA: manifest, service worker, pantalla sin conexión, guía de instalación en iOS.
- Módulo `labcontrol-bridge` en el SPI con lectura de cliente, equipos, procesos, catálogo y techos.
- Asistente de configuración precargado desde el SPI.
- **Criterio de salida:** la prueba de fuga entre 3 tenants de prueba pasa en CI; la configuración de los 2 pilotos está cargada; la app se instala en iPhone y Android.

### Fase 2: Inventario inteligente (2 meses / 1 mes) · peso 18 %

> **Construida el 21/11/2026** (OQ preliminar; criterio de salida pendiente: piloto de un mes). Despachos por consulta periódica (enmienda 1 del ADR-002). Registro: [validacion/fases/FASE_2.md](validacion/fases/FASE_2.md).

- `inv.movements` inmutable, vista de existencias, FEFO.
- Recepción automática desde el evento `dispatch.created` (lote y vencimiento), confirmada con escaneo QR → `POST /receipts` al SPI.
- Apertura de kit con escaneo GS1 y control de estabilidad.
- Conteo rápido por ubicación, ajustes con motivo y traspasos entre áreas.
- Pantallas **Inicio**, **Mi laboratorio** (mapa interactivo) e **Inventario** (línea de tiempo de lotes).
- Consumo por conciliación (F2).
- **Criterio de salida:** los pilotos operan un mes con conciliación sin diferencias; recepción en ≤ 3 toques medida en E2E. **Arranca el piloto** (mes 5 / mes 2,5).

### Fase 3: Alertas, push y pedidos (1,5 meses / 1 mes) · peso 17 %

> **En construcción desde el 22/11/2026** (OQ preliminar: 101/101 API, 24/24 bridge; 3 de 5 entregables completos). `createOrder` siempre crea un pedido nuevo (corrección 2 del ADR-002). Registro: [validacion/fases/FASE_3.md](validacion/fases/FASE_3.md).

- Motor de reglas: cobertura, consumo anómalo, vencimiento, estabilidad, pedido y contrato; umbrales, destinatarios, horario y escalamiento configurables por el cliente.
- Despachador por canal: en la app, **push** (incluido iOS) y correo; agrupación, distintivo y preferencias por usuario.
- Pedido sugerido (fórmula de la propuesta 5.5) limitado por techo y saldo del SPI, con explicación visible del cálculo.
- Aprobación → `POST /orders` al SPI; seguimiento del despacho en la pantalla **Pedidos**.
- Copia de alertas a Famproject en el SPI.
- **Criterio de salida:** un ciclo completo pedido → despacho → recepción desde LabControl en un piloto; push recibido en iPhone instalado y en Android; tasa de entrega de push ≥ 95 %.

### Fase 4: Consumo real y LIS (2 meses / 1 mes) · peso 13 %

- Ingesta de LIS: carga de archivo diario (CSV) primero; servicio directo donde el proveedor lo permita (Orion, cobas infinity u otro).
- Validador que rechaza cualquier archivo con columnas de identificación de pacientes.
- Consumo teórico (pruebas × reglas del motor del business case) frente a consumo real; desperdicio y repeticiones.
- Envío mensual del consumo conciliado al SPI.
- **Criterio de salida:** datos del LIS de al menos un piloto entrando a diario durante 30 días.

### Fase 5: Motor de predicción en circuito cerrado (2 meses / 1 mes) · peso 15 %

- Factor de calibración por cliente, equipo y producto contra el consumo real.
- Modelos por familia elegidos por *backtesting*: Croston/SBA/TSB para series intermitentes; suavizamiento con tendencia y estacionalidad para las regulares; reglas del business case como base.
- Pronóstico con rango (P10–P90) → stock de seguridad → pedido sugerido.
- Medición mensual automática con el método fijo y tablero de precisión para Famproject.
- Comparación con las predicciones del SPI para el mismo proceso (qué método acierta más).
- **Criterio de salida:** primera medición mensual publicada; precisión ≥ meta de 3 meses de datos en al menos un piloto.

### Fase 6: Escalamiento y cierre (1 mes / 0,5 mes) · peso 12 %

- Incorporación guiada de clientes (el SM y Servicio Técnico la hacen sin TI).
- Informes: consumo, vencidos evitados (valorizados), historial de lotes para ISO 15189; exportación de datos del cliente.
- Guías de usuario por rol con capturas; videos cortos de 1 minuto por tarea.
- Facturación si se aprueba el modelo comercial (D4).
- Pruebas de carga, restauración de respaldo y revisión de seguridad final.
- **Criterio de salida:** tercer cliente incorporado sin intervención de TI; acta de cierre firmada por el GM y el SM (condición del bono único).

---

## 7. Medición del avance de 0 a 100 %

| Fase | Peso | Avance acumulado al cerrar |
|---|---|---|
| 0. Descubrimiento y diseño | 8 % | 8 % |
| 1. Plataforma multicliente y sistema de diseño | 17 % | 25 % |
| 2. Inventario inteligente | 18 % | 43 % |
| 3. Alertas, push y pedidos | 17 % | 60 % |
| 4. Consumo real y LIS | 13 % | 73 % |
| 5. Motor de predicción | 15 % | 88 % |
| 6. Escalamiento y cierre | 12 % | **100 %** |

**Regla de cálculo:** dentro de cada fase, el avance = (entregables con Definition of Done cumplida ÷ entregables de la fase) × peso. Un entregable a medias cuenta 0. La fase solo suma su peso completo cuando se cumple su criterio de salida.

El avance se publica cada semana en el tablero del proyecto y cada mes en el informe al GM y al SM.

---

## 8. Cronogramas

### 8.1 Plan base (2 suscripciones, ≈ 11,5 meses)

| Mes | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 11,5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F0 | ■ | | | | | | | | | | | |
| F1 | | ■ | ■ | | | | | | | | | |
| F2 | | | | ■ | ■ | | | | | | | |
| Piloto | | | | | ▲ | ■ | ■ | ■ | ■ | ■ | ■ | ■ |
| F3 | | | | | | ■ | ■ | | | | | |
| F4 | | | | | | | ½ | ■ | ½ | | | |
| F5 | | | | | | | | | ½ | ■ | ½ | |
| F6 | | | | | | | | | | | ½ | ■ |

### 8.2 Plan acelerado (4 suscripciones, ≈ 6 meses)

| Mes | 0,5 | 1 | 1,5 | 2 | 2,5 | 3 | 3,5 | 4 | 4,5 | 5 | 5,5 | 6 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F0 | ■ | | | | | | | | | | | |
| F1 | | ■ | ■ | | | | | | | | | |
| F2 | | | | ■ | ■ | | | | | | | |
| Piloto | | | | | ▲ | ■ | ■ | ■ | ■ | ■ | ■ | ■ |
| F3 | | | | | | ■ | ■ | | | | | |
| F4 | | | | | | | | ■ | ■ | | | |
| F5 | | | | | | | | | | ■ | ■ | |
| F6 | | | | | | | | | | | | ■ |

> Acelerar la construcción no acelera el aprendizaje: las metas de precisión cuentan desde el arranque del piloto (▲).

**Inicio recomendado:** escalonado con FAM-ERP, cuando el ERP entre en su puerta de estabilización contable (opción B de la propuesta).

---

## 9. Pruebas y validación

> **Validación WHO prospectiva:** el expediente vive en [validacion/](validacion/README.md) (WHO TRS 1019 Anexo 3, Apéndice 5 + TRS 1033 Anexo 4). Cada fase cierra con su registro (`validacion/fases/FASE_N.md`), su evidencia con hash y el paquete `.docx` regenerado.

| Tipo | Herramienta | Cuándo | Bloquea despliegue |
|---|---|---|---|
| Unitarias de servicios | Vitest | Cada PR | Sí |
| Integración API + BD con RLS | Supertest + Neon de prueba | Cada PR | Sí |
| **Fuga entre tenants** | Suite dedicada: usuario A intenta leer/escribir datos de B por cada endpoint | Cada PR y cada despliegue | Sí |
| Contrato SPI ↔ LabControl | Pruebas de contrato contra OpenAPI en ambos repos | Cada PR que toque la integración | Sí |
| E2E por rol | Playwright: Chromium, WebKit, perfil iPhone 15 y Pixel | Cada versión | Sí |
| Accesibilidad | axe + revisión manual | Cada versión | Sí (AA) |
| Rendimiento | Lighthouse CI | Cada versión | Sí (umbral U11) |
| Visual | Capturas de componentes en 3 anchos y 2 modos | Cada cambio de `packages/ui` | No (revisión) |
| Push en dispositivos reales | 2 iPhone + 1 Android | Cada versión | Sí |
| Conciliación de inventario | Consulta F1 sobre los datos del piloto | Cada mes | – |
| Precisión | Medición con el método fijo | Cada mes | – |
| Restauración de respaldo | Restaurar en una rama de Neon | Cada mes | – |

Cuentas de staging: `prueba.admin`, `prueba.jefe_lab`, `prueba.analista`, `prueba.bodega`, `prueba.lectura` en 3 tenants de demostración, más `prueba.soporte_fam` y `prueba.asesor_fam`.

---

## 10. Despliegue y operación

- **Entornos:** local (staging local, como el SPI) → `staging` (Cloud Run + rama de Neon) → `prod`.
- **Ramas de Neon** por PR para probar migraciones sin tocar producción.
- **Orden de despliegue de cada versión:** migración en Neon (verificada) → API → web. Si la versión toca la integración, primero el SPI (compatible hacia atrás) y luego LabControl.
- **Versionado** semántico de la API interna (`/v1`); los cambios incompatibles van en `/v2` con convivencia.
- **Monitoreo:** errores 5xx, latencia p95, cola de push pendiente, eventos del SPI sin procesar, costo diario por proyecto.
- **Respaldo:** recuperación a un punto en el tiempo de Neon + exportación diaria cifrada.
- **Soporte:** primer nivel Comercial + Servicio Técnico; segundo nivel EITOH. Tiempo de respuesta comprometido a definir en la Fase 0.

---

## 11. Seguimiento

| Ritual | Frecuencia | Participantes | Salida |
|---|---|---|---|
| Planificación de la semana | Lunes | EITOH + agentes | Tareas de la semana |
| Revisión con piloto | Quincenal (desde la Fase 2) | EITOH, usuario clave, SM | Ajustes de UI y flujo |
| Informe de avance | Mensual | GM, SM, FBOH | % de avance, riesgos, costo, precisión |
| Revisión de capacidad con FAM-ERP | Mensual | GM, EITOH | Confirmar o mover el ritmo |

Indicadores del tablero: % de avance (sección 7), tareas cerradas por semana, defectos abiertos, tiempo de recepción por escaneo, tasa de entrega de push, usuarios activos por piloto, precisión mensual.

---

## 12. Riesgos de ejecución adicionales a la propuesta

| Riesgo | Mitigación |
|---|---|
| El push en iOS no llega porque el usuario no instaló la app | Guía ilustrada en el primer ingreso, distintivo en Inicio "Activa los avisos", correo como respaldo automático |
| Safari revoca suscripciones | Toda notificación se muestra; reintento de suscripción al abrir la app; monitoreo de 410 |
| Escaneo lento en iPhone (sin `BarcodeDetector`) | ZXing en un *worker*, ingreso manual del lote como respaldo, prueba en el iPhone más antiguo soportado |
| La UI crece y se satura | Regla U1/U2 en cada revisión; toda pantalla nueva reemplaza o se integra en una existente antes de agregar navegación |
| Cambios en el SPI rompen la integración | Pruebas de contrato en ambos repositorios y versión `/v1` congelada |
| Datos del SPI incompletos por cliente (equipos, techos) | El asistente marca lo faltante y lo completa el cliente; el SM corrige en el SPI |

---

## 13. Activación (solo con la propuesta firmada)

- [ ] Propuesta FAM-LabControl v1.1 firmada por GM, SM, FBOH y WCP.
- [ ] Decisiones D1 a D7 registradas.
- [ ] Suscripciones de Claude Code contratadas (2 o 4).
- [ ] Proyecto GCP, Neon, dominio y Secret Manager creados por el EITOH.
- [ ] Repositorio `fam-labcontrol` creado con `.claude/agents/lc-*.md` y este plan copiado a `docs/`.
- [ ] Claves VAPID generadas y guardadas en Secret Manager.
- [ ] Pilotos y acuerdo de datos firmados.
- [ ] Inicio coordinado con la puerta de estabilización de FAM-ERP.

---

## 14. Referencias

**Internas**
- Propuesta FAM-LabControl v1.1 (`docs/informes_y_documentacion_procesos/saas_consumibles/`).
- Plan de ejecución FAM-ERP (`docs/informes_y_documentacion_procesos/erp/PLAN_EJECUCION_FAM-ERP.md`): modelo de agentes y gobierno.
- SPI: `backend/src/modules/consumable-files`, `product-inventory`, `delivery-ceilings`, `public-delivery-plans`, `business-case` (predicciones de determinaciones), `integrations/integrationOutbox.service.js`, `notifications/webPush.service.js`; `spi_front/src/core/push/webPush.js`, `spi_front/src/core/pwa/PwaStatusContext.jsx`.

**Externas**
- WebKit: "Web Push for Web Apps on iOS and iPadOS" (iOS 16.4) y "Meet Declarative Web Push" — webkit.org/blog.
- Apple Developer: "Sending web push notifications in web apps and browsers".
- MDN: Push API, Notifications API, Badging API, Web App Manifest, BarcodeDetector.
- W3C WCAG 2.2; web.dev: Core Web Vitals (LCP, INP).
- OWASP ASVS 4.0.3 (nivel 2).
- PostgreSQL 17: Row Security Policies; AWS: "Multi-tenant data isolation with PostgreSQL Row Level Security".
- GS1 General Specifications (DataMatrix, AI 01/10/17) para el escaneo de kits.
- Hyndman y Athanasopoulos, *Forecasting: Principles and Practice* (3.ª ed.): Croston, ETS, validación temporal; Hyndman y Koehler (2006) para RMSSE/MASE.
- Ley Orgánica de Protección de Datos Personales (Ecuador); ISO 15189:2022; Resolución ARCSA-DE-2026-003-DASP.
