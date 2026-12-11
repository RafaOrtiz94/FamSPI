# ADR-004 · Inventario de producto en vivo desde Oracle Silver hacia SPI (sin CSV)

**Estado:** implementado en código y probado en el staging local (2026-12-08). Sin commit ni despliegue. Antes de encenderlo en producción falta validar la consulta contra Silver (§6).
**Relacionado:** `REVISION_COMPLEMENTOS_SILVER.md` (esta carpeta), ADR-003 de fam-erp (puente Oracle → nube), módulo `backend/src/modules/product-inventory/`, agente `ops/silver-inventory-agent/`.

## 1. Problema

Logística u Operaciones descargaban de Silver un reporte de existencias por lote y lo subían a SPI cada día en `/dashboard/inventario-producto`. El reporte es un CSV de Oracle Reports, en latin1, con la cabecera repetida en cada fila. Eso tenía tres problemas:

- Los datos tenían hasta un día de retraso, y despachos, alertas, planificación y egresos trabajaban con esa foto.
- Dependía de que alguien recordara subirlo y revisara las advertencias a mano.
- El parser era frágil, porque los nombres traen comas sin comillas.

## 2. Decisión

Un **agente en la red local** lee Silver con el **usuario de TICS** y **envía** la foto de existencias a SPI cada 5 minutos. SPI la aplica con las mismas reglas que el CSV, que queda como **plan B**.

```
Oracle Silver (192.168.0.14:1521, servicio famp, LAN; VM en Proxmox)
      │  consulta fija (query.sql) en SET TRANSACTION READ ONLY · usuario de TICS
      ▼
ops/silver-inventory-agent  (VM Windows/IIS, tarea programada cada 5 min)
      │  HTTPS saliente · firma HMAC del cuerpo (x-erp-signature)
      ▼
SPI  POST /internal/erp/v1/product-inventory/snapshot   (apagado salvo ERP_BRIDGE_ENABLED=true)
      │  productInventorySync.service.js → mismas reglas que la carga del CSV
      ▼
Neon: product_inventory_imports (source = 'oracle_sync') / product_inventory_lots
```

### 2.0 Dónde está Oracle (verificado el 2026-12-10)

- **`192.168.0.14:1521`, servicio `famp`**. Los `web.config` de los complementos dicen `192.168.1.76/pamnf`, pero **esa dirección está desactualizada**. Desde la VM de IIS (`192.168.0.19`, accedida por escritorio remoto) no responde.
- Cómo se encontró: el puerto 1521 en `192.168.0.x` solo está abierto en `.14`. El listener rechaza `pamnf` y acepta `famp`; con un usuario inventado responde ORA-01017 (usuario o clave inválidos), así que no se tocó ninguna cuenta real.
- **Versión anterior a 12.1:** el modo *thin* de node-oracledb la rechaza (NJS-138). Por eso el paquete incluye **Oracle Instant Client 19.25 Basic Light** (`instantclient\`, descargado de download.oracle.com) y las DLL de Visual C++ que necesita. `agent.js` lo usa solo si existe la carpeta; `ORACLE_CLIENT_DIR` lo reemplaza si hace falta.
- Pendiente: si las tablas `ALM_*` no pertenecen al usuario de TICS, la consulta dará ORA-00942 y habrá que anteponer el dueño del esquema en `query.sql`.

### 2.1 Oracle: usuario de TICS (decisión del usuario, 2026-12-08)

- Se usa el usuario de TICS de Silver, no uno nuevo de solo lectura. No hace falta que el DBA cree usuario ni vista.
- La consulta está **fija en el agente**, en `ops/silver-inventory-agent/query.sql`, versionada en el repositorio. Devuelve las mismas columnas que el CSV.
- **Controles, porque el usuario de TICS puede escribir:**
  - El agente ejecuta solo esa consulta, no recibe SQL de afuera y no abre puertos: solo envía.
  - Cada sesión abre con `SET TRANSACTION READ ONLY`: cualquier escritura falla aunque el usuario tenga permiso.
  - El usuario, la clave y el secreto HMAC se guardan cifrados con **DPAPI de Windows** (`secrets.clixml`). Solo el usuario de Windows que corre la tarea, en esa máquina, puede descifrarlos. No quedan en archivos de texto, en el repositorio ni en SPI.
  - En `V$SESSION` la conexión aparece con `MODULE = 'SPI_INVENTORY_SYNC'` y `CLIENT_IDENTIFIER` = nombre del agente. Así se distingue del uso personal de la cuenta de TICS.
- **Riesgo aceptado:** si cambia o vence la clave de TICS, la sincronización se detiene. SPI lo muestra a los 30 minutos y hay que escribir la nueva clave en el instalador y pulsar "Instalar y probar". Si la cuenta es de una persona y no del área, conviene pasar a una cuenta de servicio de TICS.

### 2.2 Agente (`ops/silver-inventory-agent/`)

| Archivo | Qué hace |
|---|---|
| `agent.js` | Node 18+ con `oracledb`: modo *thin*, o *thick* si se define `ORACLE_CLIENT_DIR` para un Oracle anterior a 12.1. Consulta, arma la foto, la firma y la envía con 3 intentos (0, 5 y 15 s). Un 4xx no se reintenta. Deja un log mensual en `logs/`. Modos `--print` (solo consulta) y `--dry-run` (SPI compara sin guardar). Si la consulta no devuelve filas, no envía nada. |
| `query.sql` | Consulta de existencias por lote. **Es un borrador** reconstruido desde el código de los complementos (§6). |
| `Instalar agente SPI.cmd` + `instalador.ps1` | Ventana de instalación con un clic (WinForms, sin dependencias). Hace todo y muestra cada paso: Node portable si falta, red hacia Oracle y SPI, `npm install`, credenciales con DPAPI, consulta (`--print`) y comparación (`--dry-run`). Aparte, **Activar sincronización** registra la tarea programada **SPI Silver Inventory Sync** cada 5 min, 24/7, sin instancias superpuestas y con un límite de 4 min. También tiene Sincronizar ahora, Desactivar y Ver logs. |
| `run.ps1` | Descifra la configuración en variables del proceso y ejecuta el agente. Lo llama la tarea. |

### 2.3 SPI

- **Ruta:** `POST /internal/erp/v1/product-inventory/snapshot` en `erp-bridge`. Es la única escritura de ese router: el resto sigue siendo solo GET, y un POST a otra ruta responde 405. La firma HMAC cubre `t.` + el JSON del cuerpo, con margen de ±300 s y comparación en tiempo constante.
- **Cuerpo:** `{ extracted_at, agent, dry_run?, rows: [{ product_code, product_name, class_code, group_name, warehouse, sanitary_registration, product_stock, lot_stock, unit, section, lot, manufactured_at, expires_at, stand }] }`. Se aceptan hasta 100.000 filas. Una sola fila inválida rechaza la foto con 400 `SYNC_INVALID_SNAPSHOT`.
- **Decisiones** (`productInventorySync.service.js`):
  - `dry_run`: no guarda nada. Devuelve las diferencias por producto y por lote (producto + bodega + lote) contra la foto vigente.
  - `unchanged`: la huella SHA-256 de la foto es igual a la de la foto vigente de Silver. Solo se renueva `uploaded_at`.
  - `rejected`: desaparece el 20 % o más de los productos, o falta una bodega. Se mantiene la foto anterior y se avisa a `jefe_logistica` y `logistica` con una sola notificación por racha de rechazos.
  - `applied`: la foto pasa a ser la vigente con `source = 'oracle_sync'`.
  - Las cargas CSV y las sincronizaciones se serializan con `pg_advisory_xact_lock`.
- **`uploaded_at` = última confirmación de Silver.** Al renovarla, siguen funcionando sin cambios:
  - la exigencia de un inventario posterior al último egreso (`getEgresoInventoryCheck`);
  - el recordatorio diario de subir el inventario;
  - el estado de los kits convertidos;
  - el aviso del modal de despacho.
- **Depuración:** de las fotos de Silver queda solo la última de cada día, más la vigente y las que respaldan un egreso o una conversión de kit. Las intermedias se borran para que la base no crezca cada 5 minutos.
- **Vigencia** (`GET /product-inventory/status`): con `source = 'oracle_sync'` la foto se considera vieja si pasan 30 minutos sin sincronizar; con CSV sigue valiendo el día de la carga. La respuesta incluye `source`, `age_minutes` y `sync` (último intento, resultado, mensaje y advertencias).
- **Migración 383:** `product_inventory_imports.uploaded_by` acepta nulos y se agregan `source` y `content_hash`; se crea la tabla `product_inventory_sync_state` de una sola fila.

### 2.4 Pantalla

`InventoryFreshnessBanner` y el subtítulo de `ProductInventoryPage` muestran:

| Caso | Mensaje |
|---|---|
| En vivo | Verde: "Inventario en vivo desde Silver · actualizado hace N min". |
| Rechazo | Ámbar: "Silver envió un inventario sospechoso", con el motivo, la hora de la foto vigente y el botón **Subir CSV**. |
| Sin sincronizar más de 30 min | Ámbar: "Sin conexión con Silver: Datos del …", con **Subir CSV**. |
| Con CSV | Sin cambios. |

El historial de cargas muestra "Silver · <agente>" y "Silver (automático)" como autor.

## 3. Por qué no las credenciales de cada usuario ni otras vías

1. **No hay ruta de red.** SPI corre en Cloud Run y Oracle está en la LAN. Conectarlos exige Cloud VPN y un conector VPC, con costo, y deja Oracle expuesto a la nube.
2. **Repite las fallas S5 y S6** de `REVISION_COMPLEMENTOS_SILVER.md`: claves de Oracle de personas que viajan o se guardan.
3. **Una sola clave que cuidar.** La de TICS está cifrada en un único equipo, no hay una por persona.
4. **No ata SPI a las cuentas de Silver.** Una clave vencida no deja a nadie sin inventario.

**Otras vías descartadas:**

- `WebServiceSinv` y los complementos web: no tienen fuente, no tienen autenticación y tienen inyección SQL.
- Exportar el CSV automáticamente desde Oracle Reports: mantiene el parser frágil.

## 4. Relación con FAM ERP

El contrato `POST …/product-inventory/snapshot` no depende de Silver. Cuando FAM ERP reemplace el inventario de Silver (corte, Fase 6), el ERP envía la misma foto con la misma firma y el agente se apaga. SPI no cambia.

## 5. Pruebas realizadas (2026-12-08)

- **Unitarias:** `backend/src/modules/product-inventory/__tests__/productInventorySync.test.js` (filas, firma del cuerpo, 400/401/405, `dry_run`, `unchanged`, `rejected` con aviso único, `applied` con depuración). Con `erp-bridge` y `product-inventory`: 36/36.
- **Staging local con Postgres real:** el `agent.js` real con un driver Oracle simulado que devuelve los 734 lotes vigentes:

  | Caso | Resultado |
  |---|---|
  | `dry_run` | 0 diferencias de 734 lotes |
  | Sincronización | `applied` |
  | Repetición | `unchanged` |
  | Foto con 40 % menos productos | `rejected` y notificación |
  | Cambio de stock | `applied`, y las cargas intermedias del día se borraron sin tocar los CSV |
  | Firma equivocada | 401 |

  Los nombres con tildes pasan la firma.
- **Pantalla:** a 375 px con `prueba.logistica`, sin desborde. Se revisaron los estados "en vivo" y "sospechoso".
- **Instalador:** se ejecutó el `instalador.ps1` real, sin mostrar la ventana, contra el puente local y el Oracle simulado. Los 7 pasos dieron OK (734 lotes, 0 diferencias) y "Sincronizar ahora" dio "sin cambios". Se revisó la captura de la ventana.
- **No probado:** la consulta contra Oracle real (§6), la descarga de Node portable y la creación de la tarea programada (no se registró una tarea en el equipo de desarrollo).

## 6. Pendiente antes de producción

| # | Qué | Quién |
|---|---|---|
| P1 | **Validar `query.sql`.** Es un borrador hecho con el código de los complementos y no se ha ejecutado en Oracle. Supuestos: `ENTRSALI = 'E'` es ingreso, no se excluyen movimientos anulados, y el registro sanitario va nulo porque no se encontró su columna. Lo mejor es pedir a soporte Silver la consulta del reporte `.rdf` del CSV y pegarla con los mismos alias. | TICS / soporte Silver |
| P2 | Copiar `ops/silver-inventory-agent-paquete.zip` a la VM de IIS y ejecutar `Instalar agente SPI.cmd`. El paquete trae Node 22.12.0 portable (SHA-256 verificado) y oracledb 6.10.0, sin internet ni instalaciones | TICS |
| P3 | ~~Secreto y variables de Cloud Run~~ **Hecho el 2026-12-08:** el secreto `ERP_BRIDGE_HMAC` está en Secret Manager (`famspi-sbox`, 64 hex, versión 1). `scripts/deploy_backend_cloudrun.ps1` lo monta y pone `ERP_BRIDGE_ENABLED=true` en producción; en staging queda apagado y sin el secreto. Se activa con el próximo despliegue. Para el instalador: `gcloud secrets versions access latest --secret=ERP_BRIDGE_HMAC --project=famspi-sbox` | TI |
| P4 | ~~Aplicar la migración 383 en Neon~~ **Hecho el 2026-12-08** (verificado: columnas, restricción y tabla `product_inventory_sync_state`) | TI |
| P5 | Validación: 5 días hábiles con **Instalar y probar** (o `run.ps1 -Mode dry-run`) justo después de subir el CSV del día. Criterio: `mismatch_count = 0`. Después, 2 semanas sincronizando con el CSV como respaldo. | Logística + TI |
| P6 | Rotar la clave de `prd` expuesta en los `web.config` de los complementos (revisión, S2) | TICS / DBA |

**Nota:** al encender `ERP_BRIDGE_ENABLED` también quedan accesibles las lecturas existentes `/offers` y `/demand` para quien tenga el secreto. Es el mismo secreto que usaría FAM ERP; si se quieren separar, hace falta un secreto propio para la sincronización.
