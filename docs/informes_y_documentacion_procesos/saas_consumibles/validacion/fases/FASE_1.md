# Registro de fase 1 · Plataforma multicliente y sistema de diseño

| Campo | Valor |
|---|---|
| Fechas | Inicio 21/11/2026 – construcción técnica terminada el 21/11/2026; criterio de salida pendiente |
| Versión | Repositorio `PROYECTOS/fam-labcontrol` (sin commits todavía) + cambios en el SPI (rama de trabajo, sin commit) |
| Peso en el avance | 17 % · **Avance logrado: 14 %** (5 de 6 entregables con Definition of Done; regla del plan §7) |
| Avance total del proyecto | **≈ 15 %** (Fase 0: 1 % + Fase 1: 14 %) |

## 1. Qué se construyó

| # | Entregable | Dónde | Estado |
|---|---|---|---|
| 1 | Migraciones LC-001 y LC-002 con RLS forzada, roles sin `BYPASSRLS`, auditoría por trigger, catálogo | `fam-labcontrol/migrations/` | ✅ |
| 2 | Autenticación: bloqueo, doble factor TOTP obligatorio por rol, sesiones revocables, roles e invitación de usuarios | `apps/api/src/modules/auth.routes.ts`, `users.routes.ts` | ✅ |
| 3 | Sistema de diseño (tokens, componentes, ilustraciones, modo oscuro, acento por cliente) | `apps/web/src/ui.tsx`, `illustrations.tsx`, `styles.css` | ⚠️ Falta el **catálogo vivo de componentes** publicado en staging (plan §4.1): cuenta 0 |
| 4 | PWA: manifest, service worker propio (precache, push, clic, distintivo), aviso de versión nueva, guía de instalación en iPhone | `apps/web/vite.config.ts`, `src/sw.ts`, `src/pwa.ts` | ✅ (la instalación en dispositivos reales es criterio de salida) |
| 5 | Bridge del SPI (solo lectura): cliente, equipos, procesos, techos, catálogo; OIDC + HMAC; apagado por defecto | `FamSPI/backend/src/modules/labcontrol-bridge/`, migración `360` | ✅ (sin desplegar) |
| 6 | Asistente de configuración de 6 pasos precargado desde el SPI, y pantallas Inicio, Mi laboratorio, Más y Mi equipo | `apps/web/src/pages/` | ✅ |

**Criterio de salida de la Fase 1** (plan §6):

| Condición | Estado |
|---|---|
| Prueba de fuga entre 3 clientes en CI | ⚠️ Pasa en local (55/55). El workflow `.github/workflows/ci.yml` está escrito pero no se ha ejecutado, porque no hay repositorio remoto |
| Configuración de los 2 pilotos cargada | ❌ Pilotos sin elegir (decisión D2) |
| La app se instala en iPhone y Android | ❌ Requiere una URL HTTPS de staging y dispositivos físicos |

## 2. Validación realizada en la fase

**Todas las ejecuciones son preliminares:** el código aún no tiene una línea base etiquetada en git (VAL-LC-01 §5).

| Etapa | ID | Requisitos | Resultado | Evidencia |
|---|---|---|---|---|
| OQ | Suite de la API (5 archivos, 55 pruebas) | SEC-001/002/003, DI-002, DI-004, CFG-002, INF-001 | 55/55 PASS | `evidencias/fase1/OQ-LC-API_vitest_20261121T115809.json` |
| OQ | Suite del bridge del SPI (11 pruebas) | SEC-004 | 11/11 PASS | `evidencias/fase1/OQ-LC-INT-002_jest_spi_bridge_20261121T115809.json` |
| OQ | Recorrido en navegador: ingreso → configurar el doble factor → código en cada ingreso | SEC-002 | PASS tras corregir DEV-LC-002 | `OQ-LC-SEC-002_01..03`, `DEV-LC-002_*.png` |
| OQ | Asistente de 6 pasos con precarga del SPI | CFG-001, CFG-002 | PASS | `OQ-LC-INT-001_01..04`, `OQ-LC-CFG-001_01..03` |
| OQ | Verificación en base de lo guardado y de su auditoría | CFG-001, DI-002 | PASS | `OQ-LC-CFG-001_04_verificacion_base_*.log` |
| OQ | Compilación de producción: manifest, SW activo, CSP, aviso de versión nueva | PWA-001 (parcial) | PASS | `OQ-LC-PWA-001_*`, `OQ-LC-CFG-001_05..06` |
| OQ | Mi equipo en móvil | SEC-003, UI-002 | Observación corregida (OQ-OBS-001) | `OQ-LC-SEC-003_*` |

**Calidad del código:**

- TypeScript estricto sin errores en la API y la web.
- ESLint del SPI limpio en los archivos tocados.
- Paquete inicial de la web: 112 KB comprimido (límite: 200 KB).

## 3. Desviaciones, observaciones y cambios

- **DEV-LC-002 (cerrada):** al primer ingreso con doble factor, la app volvía a la pantalla de ingreso (condición de carrera).
- **OQ-OBS-001 → CC-LC-004:** texto cortado en Mi equipo, en móvil.
- **CC-LC-003:** simplificaciones de estructura y pila.
- **CC-LC-005:** cambio en el SPI (módulo del bridge y migración 360).
- **Corrección antes de probar:** al releer el código antes de ejecutarlo, se encontró que el asistente pedía al SPI los techos de un expediente antes de comprobar que era del cliente. Se corrigió y se agregó la prueba "rechaza importar un expediente de otro cliente".
- **Incidencias del entorno de prueba** (no son defectos del sistema; se registran por transparencia):
  - Dos versiones de Vite (7 y 8) impedían el modo desarrollo. Se alinearon (CC-LC-003).
  - Las ediciones durante el recorrido provocaron recargas en caliente que reiniciaron el asistente una vez. Esa captura se descartó porque no era resultado de ninguna prueba.
  - Una captura de Más y otra de Mi equipo se tomaron antes de que la página terminara de cargar. Se descartaron y se repitieron esperando el contenido.

## 4. Riesgos revisados

| Riesgo | Cambio |
|---|---|
| R-01 / R-02 (fuga entre clientes) | Ahora con pruebas por cada endpoint de la API y prueba de roles sin privilegios: evidencia preliminar favorable |
| R-10 (cuenta de administrador) | Doble factor, bloqueo y revocación implementados y probados |
| R-11 (suplantación del SPI) | Bridge con OIDC + HMAC, fail-closed |
| R-18 (código generado por IA) | Este registro muestra 1 defecto encontrado en el recorrido (DEV-LC-002), 1 observación de UI y 1 corrección de seguridad encontrada en revisión: la revisión humana más las pruebas funcionan como control |

## 5. Pendientes que pasan a la siguiente fase

1. **Commit y etiqueta** de `fam-labcontrol` (y de los cambios del SPI) para ejecutar la **OQ formal** de la Fase 1 sobre una línea base. Requiere autorización del EITOH.
2. Repositorio remoto y primera ejecución de CI.
3. Catálogo vivo de componentes (entregable 3).
4. Infraestructura de staging (checklist, IQ) e instalación en un iPhone y un Android reales.
5. IQ-LC-SPI-003/004: SQL del bridge contra el esquema real, y migraciones 353 y 360 en Neon.
6. Actualizar el expediente de validación del SPI (`docs/validation`) con el módulo `labcontrol-bridge` (CC-LC-005).

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Sales Manager | | | |

---

## Cierre técnico condicionado (22/11/2026)

**Completado por TI:**

- Los **6 entregables**, incluido el catálogo vivo de componentes (`/catalogo-ui`, solo en desarrollo o staging; evidencia `evidencias/fase1/DQ-LC-UI-003_catalogo_vivo_componentes.png`).
- **Línea base:** `fam-labcontrol` en el commit `ceda3d0`, etiqueta **`v0.2.0-oq`**. Primera vez que hay línea base.
- **OQ formal sobre la etiqueta** (copia limpia con `npm ci`):
  - 87/87 pruebas;
  - tipos y compilación de producción;
  - prueba de fuga SQL 9/9 con las 3 migraciones aplicadas dos veces.
  - Evidencia: `evidencias/oq-formal-v0.2.0/`.
  - 19 verificaciones pasan de preliminares a **formales (`pasa`)**.
- **Siguen preliminares**, porque se basan en recorridos de pantalla anteriores a la etiqueta o en el bridge del SPI sin commit: OQ-LC-SEC-002 (pantalla), OQ-LC-SEC-003 (pantalla), OQ-LC-CFG-001, OQ-LC-INT-001, OQ-LC-INT-002 (SPI) y OQ-LC-PWA-001a.
- **Corrección de fin de línea antes del commit:** `.gitattributes` con LF y checksum de migraciones normalizado. Sin esto, la misma migración habría tenido distinto checksum en Windows y en Linux.

| # | Condición para el cierre definitivo | Responsable | Estado |
|---|---|---|---|
| C1-1 | Repositorio remoto y primera ejecución de CI | EITOH | Pendiente |
| C1-2 | Infraestructura de staging (checklist) e IQ de staging | EITOH, tras la activación (C0-6) | Pendiente |
| C1-3 | Instalación y doble factor en un iPhone y un Android reales | EITOH | Pendiente: requiere C1-2 (URL HTTPS) |
| C1-4 | Configuración de los 2 pilotos cargada | Soporte y Sales Manager | Pendiente: requiere C0-2 |
| C1-5 | Repetir sobre la etiqueta los recorridos de pantalla aún preliminares | EITOH | Pendiente: se hará junto con C1-2 |
| C1-6 | Bridge del SPI: commit, migraciones 360/361 en Neon, corrección de datos (mapeo confirmado) y despliegue | EITOH | Pendiente: mapeo sin confirmar |

**Avance según la regla del plan:** 14 % de 17 % (6/6 entregables; se retiene 1/6 del peso hasta cumplir el criterio de salida).
