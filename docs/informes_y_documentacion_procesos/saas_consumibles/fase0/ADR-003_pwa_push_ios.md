# ADR-003 · PWA instalable y notificaciones push (incluido iOS)

- **Estado:** propuesto (Fase 0) · **Fecha:** 21/11/2026 · **Decide:** EITOH
- **Base:** implementación en producción del SPI, revisada el 21/11/2026:
  - `backend/src/modules/notifications/webPush.service.js`
  - `spi_front/src/core/push/webPush.js`
  - `spi_front/src/core/pwa/PwaStatusContext.jsx`
  - `spi_front/public/service-worker.js`
  - `spi_front/public/index.html`

## Contexto

LabControl debe verse como aplicación en iPhone, igual que el SPI, y avisar por push. El SPI ya resolvió lo esencial:

- Claves VAPID por variables de entorno.
- No envía `topic` a los endpoints de Apple (`web.push.apple.com`), porque Apple lo rechaza.
- Detecta iOS y el modo instalado (`navigator.standalone` o `display-mode: standalone`).
- Tiene metas `apple-mobile-web-app-*`, un `apple-touch-icon` y un service worker con los manejadores `push` y `notificationclick`.

## Decisión

### 1. PWA

| Elemento | Decisión |
|---|---|
| Generación | `vite-plugin-pwa` en modo `injectManifest`. El service worker es propio, para controlar `push`, `notificationclick` y el distintivo, y Workbox solo precachea |
| Manifest | `name: "FAM LabControl"`, `short_name: "LabControl"`, `display: "standalone"`, `start_url: "/?source=pwa"`, `scope: "/"`, `theme_color` y `background_color` del tema, iconos 192/512 normales y *maskable* |
| iOS | `apple-touch-icon` 180 × 180, `apple-mobile-web-app-capable`, `apple-mobile-web-app-title: LabControl` y `viewport-fit=cover`. Se respetan `env(safe-area-inset-*)` en la barra inferior y en el botón flotante de escaneo |
| Sin conexión | Shell de la app precacheada; página "Sin conexión" ilustrada. Los escaneos sin conexión se guardan en IndexedDB y se envían al volver la red con su `idempotency_key` (no hay duplicados) |
| Actualización | Aviso "Hay una versión nueva · Actualizar" (patrón del SPI con `controllerchange`). Nunca se recarga sola en medio de un escaneo |
| Instalación | En Android y escritorio se usa `beforeinstallprompt`. En iOS, una hoja ilustrada de 3 pasos (Compartir → Agregar a inicio → Abrir desde el icono) que aparece en el 2.º ingreso, no en el 1.º, y que se puede descartar |

### 2. Push

**Servidor (labcontrol-api)**

- `web-push` con VAPID. Las claves se guardan en Secret Manager: `LC_WEB_PUSH_PUBLIC_KEY`, `LC_WEB_PUSH_PRIVATE_KEY` y `LC_WEB_PUSH_SUBJECT` (mailto de soporte). Son **distintas de las del SPI**.
- Tabla `push.subscriptions (tenant_id, user_id, endpoint UNIQUE, p256dh, auth, platform, device_label, created_at, last_success_at, disabled_at)`.
- Trabajador `alerts.deliveries → push`:
  - lotes de 100 envíos, con `TTL` según el tipo (crítica 24 h, resto 4 h) y `urgency: high` solo en las críticas;
  - sin `topic` en endpoints de Apple (igual que el SPI);
  - con 404/410 se desactiva la suscripción; con 429/5xx se reintenta con espera exponencial, hasta 3 veces.
- Carga útil máxima de 3 KB: `{ title, body, tag, url, badge_count, alert_id }`. Nunca lleva datos sensibles; el detalle se ve al abrir la app.
- Agrupación: alertas del mismo tipo y del mismo usuario en 15 minutos → 1 notificación con `tag` común ("3 lotes vencen esta semana").
- Horario de silencio por usuario (por defecto de 20:00 a 07:00 en la zona del cliente). Las críticas lo ignoran solo si el cliente lo activa.

**Cliente (service worker)**

- `push` → **siempre** `showNotification()`, porque Safari revoca la suscripción si un push no muestra nada. Si la carga útil no se puede leer, muestra un aviso genérico "Tienes avisos nuevos en LabControl".
- `notificationclick` → enfoca una ventana abierta o abre `url`, y marca la alerta como leída (`POST /alerts/:id/read`).
- `navigator.setAppBadge(badge_count)` al recibir el push y `clearAppBadge()` al abrir el centro de alertas.

**Permiso**

- Nunca al cargar la página. Se pide con un toque en "Activar avisos", dentro de una tarjeta que explica qué se va a recibir, con una ilustración de la campana.
- En iOS sin instalar: la tarjeta cambia a "Para recibir avisos en el iPhone, primero agrega LabControl a tu pantalla de inicio" y abre la guía de 3 pasos.
- Si el permiso está denegado: guía de cómo reactivarlo en Ajustes y uso automático del correo como canal.

### 3. Compatibilidad objetivo

| Plataforma | Push | Requisito |
|---|---|---|
| iPhone / iPad | Sí | iOS/iPadOS **16.4+**, app abierta desde la pantalla de inicio |
| Android (Chrome, Edge, Samsung Internet) | Sí | Navegador actualizado; no requiere instalar |
| macOS Safari 16+, Chrome, Edge, Firefox de escritorio | Sí | – |

**Push declarativo de Safari** (formato JSON que el sistema muestra sin ejecutar el service worker, disponible en versiones recientes de Safari): se evalúa en la Fase 3. Se adopta si mejora la entrega en iOS y conserva la misma carga útil. Mientras tanto se usa el push clásico con service worker, que es el que funciona hoy en el SPI.

### 4. Pruebas

- E2E con Playwright en WebKit y perfil iPhone para la instalación, la tarjeta de permiso y la guía. El push real no se puede probar en un emulador.
- **Prueba manual en dispositivos reales antes de cada versión:**
  - un iPhone con la versión mínima soportada y otro con la última;
  - un Android;
  - casos: suscribir → recibir → tocar → abrir la alerta → desaparece el distintivo.
- **Métricas en el tablero:**
  - tasa de entrega (respuestas 201 sobre envíos);
  - suscripciones activas por plataforma;
  - % de usuarios con push activo por cliente (meta: ≥ 70 % de los jefes de laboratorio).

## Consecuencias

- La misma base de código sirve para escritorio, Android e iPhone, sin tiendas de aplicaciones ni costo de cuentas de desarrollador.
- **Límite conocido:** en iOS, quien no instale la app no recibe push. Se mitiga con la guía y el correo de respaldo; la adopción se mide.
- Si en el futuro hiciera falta una app nativa (por ejemplo, escaneo masivo con un lector), se puede envolver la PWA sin reescribirla. No se planifica.
