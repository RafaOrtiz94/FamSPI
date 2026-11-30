---
name: diseno-ui-spi
description: Sistema de diseño estándar de FamSPI (paleta clara sky/blanco/índigo, PageKit, IconIllustration, esqueletos de pantalla y vistas diferenciadas por rol). OBLIGATORIA antes de crear, rehacer o retocar cualquier pantalla, componente visual, inicio de rol, workspace, modal o formulario en spi_front. Úsala aunque el pedido solo diga "mejora la UI", "agrega iconos/animaciones", "arregla el inicio de X" o "haz la pantalla de Y".
---

# Skill: Diseño UI estándar — FamSPI

Una sola línea visual en todo SPI: **clara, aireada, con iconos ilustrados y animación suave**. Cada rol ve su propio contenido, pero siempre con el mismo esqueleto y las mismas piezas. Antes de inventar un componente, usa el kit.

---

## 1. Reglas que no se negocian

1. **Sin colores oscuros.** Nada de `bg-slate-900`, `bg-black`, cabeceras naval/storm ni contadores oscuros. Texto oscuro sí (`text-slate-900/800`); fondos oscuros no.
2. **Sin la mascota FAMPI en pantallas.** Las ilustraciones se hacen con `IconIllustration` (iconos `react-icons/fi`).
3. **Reutilizar antes de crear.** El kit vive en `spi_front/src/core/ui/components/PageKit.jsx` + `IconIllustration.jsx`. Si falta una pieza que sirve a 2+ módulos, va a `core/ui/components/`, no a un módulo.
4. **Respetar `useReducedMotion`.** Toda animación pasa por `fadeUp(reduce, i)` o comprueba `reduce`.
5. **Español natural en la UI.** Frases que dicen qué hacer ("Te toca", "Envíalo a aprobación"), nunca códigos de estado crudos (`pending_approval`). Usa los mapas de etiquetas existentes (p. ej. `purchaseStatusLabels.js`).
6. **El rol que ve la acción es el rol que el backend deja hacerla.** Un botón o "Te toca" se muestra solo si coincide con el guard real del endpoint (`requireRole` / `_hasRoleToken`), no solo con la ruta.

---

## 2. Tokens visuales (Tailwind)

| Elemento | Clases |
|---|---|
| Fondo de cabecera (hero) | `rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50` + 2 manchas `blur-3xl` (`bg-sky-200/50`, `bg-indigo-100/60`) |
| Tarjeta / sección | `rounded-3xl border border-slate-200 bg-white`; cabecera interna `border-b border-slate-100 px-5 py-4` |
| Tile / ítem interno | `rounded-2xl border border-slate-200 bg-white p-4` (hover: `hover:shadow-md hover:shadow-sky-100`) |
| Chip de icono | `h-10 w-10 rounded-xl` (tiles `h-11 w-11`) con tono `bg-<color>-50 text-<color>-600` |
| Eyebrow | `text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700` |
| Título de página | `text-xl sm:text-2xl font-semibold text-slate-900` |
| Título de sección | `text-base font-semibold text-slate-900` |
| Texto secundario | `text-sm text-slate-600` / pistas `text-[11px] text-slate-500` |
| Botón primario | `rounded-xl bg-blue-600 text-white hover:bg-blue-700 active:scale-[0.97]` |
| Botón secundario | `rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50` |
| Contador / badge activo | `rounded-full bg-blue-600 text-white` (inactivo `bg-slate-200 text-slate-500`) |
| Chip informativo | `rounded-full border border-sky-100 bg-white px-3 py-1 text-xs` |
| Contenedor de página | `mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8` (o `gap-5`) |

**Semántica de tonos** (siempre en versión clara `-50` fondo / `-600` icono):
- `blue`: acción tuya / principal ("Te toca").
- `sky`: información neutra / total.
- `amber`: pendiente, en curso, por vencer.
- `emerald`: cumplido, cerrado, aprobado.
- `rose`: error, rechazo, vencido.
- `indigo`: secundario (solicitudes, documentos).

Alertas: `rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700` (cambia `rose` por `amber` para avisos).

---

## 3. El kit (qué usar para qué)

Importar desde `core/ui/components/PageKit`:

| Pieza | Uso |
|---|---|
| `PageHero({ eyebrow, title, subtitle, icon, accents[], chips[], actions })` | Cabecera de **toda** pantalla principal. `icon` + hasta 3 `accents` forman la ilustración. `chips` = 1-2 datos urgentes (null se filtra). |
| `HeroButton({ icon, primary })` | Botones dentro de `PageHero.actions`. Máximo un `primary`. |
| `AnimatedTabs({ tabs, active, onChange, layoutId })` | Pestañas o filtros por tipo. `layoutId` único por pantalla. Soporta `count`, `badge` y `disabled` ("Bloqueado"). |
| `SectionCard({ icon, tone, title, subtitle, actions, index })` | Cada bloque de contenido. `index` escalona la entrada. |
| `EmptyIllustrated({ icon, accents, tone, title, description, action })` | Estado vacío. Siempre con una frase que explique qué hacer. |
| `fadeUp(reduce, i)` | Animación de entrada para cualquier `motion.*` (0.32 s, escalonado 0.05 s). |
| `IconIllustration({ icon, accents, tone, size })` | Ilustración suelta (tonos `sky/amber/emerald/slate/rose`; tamaños `sm/md/lg`). |

Piezas de tile que hoy viven en módulos (usarlas; si se necesitan en otro módulo, **moverlas a PageKit** en vez de copiarlas):
- `StatTile` y `QuickLinks` en `modules/comercial/components/dashboard/homeKit.jsx`.
- `KpiTile` (tile filtro clicable con estado `active`): ya está en PageKit.

Wrapper por área: `modules/talento/components/ui/ThKit.jsx` solo fija `eyebrow="Talento Humano"`. Para un área nueva, haz lo mismo: un wrapper de 5 líneas, no un kit nuevo.

**Excepción conocida:** Servicio técnico (`modules/servicio/workspace/WorkspaceUi.jsx`) tiene su propio kit con variables CSS `--st-*` (Panel, PageHero, FilterPill, ActivityCard). Dentro de `modules/servicio/` usa ese kit; **no mezcles los dos kits en una misma pantalla**. Fuera de Servicio, siempre PageKit.

---

## 4. Esqueletos de pantalla

Toda pantalla sigue uno de estos cinco. Ordena de arriba hacia abajo: **quién soy / qué me toca → números → trabajo → atajos**.

### A. Inicio de rol (dashboard)
```
PageHero   eyebrow=área/rol · title="Buenos días, <nombre>" · subtitle="Hoy es <fecha>. <qué mirar hoy>"
           chips = lo urgente (por aprobar, faltantes) · actions = Actualizar + 1 primaria
[alerta de error si falla una carga]
Fila de 4 StatTile (grid-cols-2 lg:grid-cols-4) — cada uno clicable lleva a su pantalla
SectionCard "Te toca" / pendientes del rol (lista accionable)
SectionCard(s) de contexto del rol (mes, agenda, equipo)
QuickLinks (accesos rápidos del rol)
```
Referencia: `JefeComercialView.jsx`, `ComercialView.jsx`, `ACPComercialView.jsx`.

### B. Lista / workspace de expedientes
```
PageHero con acciones (Nuevo…, Actualizar)
Fila de KpiTile que FILTRAN la lista (Te toca / En curso / Cerrados / Total), el activo resaltado
Tarjeta: AnimatedTabs (tipo) + búsqueda + filtros de estado
Lista de tarjetas: icono, título, estado legible, barra de avance, insignia "Te toca"
EmptyIllustrated cuando no hay resultados (distinto si hay filtros: "Quita filtros")
```
Referencia: `PurchasesWorkspace.jsx`.

### C. Detalle / expediente
```
Cabecera: icono + título + estado legible + N.º corto + acciones del rol
Barra de etapas clicable (pasos completados / actual / bloqueados)
AnimatedTabs por etapa (bloqueadas con disabled + title explicando por qué)
Contenido de la pestaña en SectionCard(s); la acción que le toca al usuario va primero y en azul
```
Referencia: `purchases-workspace/expediente/`. Cada pestaña empieza con `StageHeader` (`expediente/components/StageKit.jsx`): ilustración, responsable, estado y «Te toca aquí» / «En espera de…» desde el contexto del detalle. Los pasos del flujo usan `WorkflowStep` (completado / te toca / esperando / bloqueado).

### D. Formulario / modal
- Un modal = una decisión. Título con verbo ("Rechazar cronograma"), campos agrupados en secciones con encabezado pequeño, botón primario a la derecha y "Cancelar" secundario.
- Los motivos obligatorios (rechazo, excedente, anulación) se piden en el modal, nunca con `window.prompt`.
- Validar en el cliente con mensajes en español junto al campo; deshabilitar el primario mientras se guarda ("Guardando…").

### E. Página pública (enlaces sin login: postulantes, encuestas, actas)
- Mismo hero claro sin navegación, ancho `max-w-2xl`, un solo objetivo por página y confirmación final con `EmptyIllustrated` (tono `emerald`).
- Referencia: `talento/pages/ApplicantPublicFormPage.jsx`.

---

## 5. Vistas diferenciadas por rol

Patrón: **una página contenedora decide el rol, y cada rol tiene su componente `<Rol>View`** que arma el mismo esqueleto A con su propio contenido.

```jsx
// pages/Dashboard.jsx: solo decide; no pinta nada propio
const View = pickView(user.role);   // jefe → JefeView, acp → AcpView, por defecto → AsesorView
return <DashboardLayout><View /></DashboardLayout>;
```

Reglas:
1. **Lo que cambia por rol:** eyebrow, saludo y subtítulo, los 4 KPIs, la lista "Te toca", las secciones de contexto, los accesos rápidos y la acción primaria del hero.
2. **Lo que no cambia:** esqueleto, kit, tokens, animación y orden de bloques. Un usuario que cambia de rol reconoce la pantalla al instante.
3. **Piezas compartidas entre vistas de un área** van a un `<area>Kit.jsx` del módulo (como `homeKit.jsx`): hooks de datos, `greeting()`, `firstName()`, tiles. Las vistas solo componen.
4. **Decidir el rol con listas explícitas** alineadas al backend (`ROLE_GROUPS` / roles del router), no con `role.includes("jefe")`: un `includes` deja pasar roles parecidos que no corresponden. Si tocas un switch que usa `includes`, cámbialo a un `Set` explícito.
5. **Un rol sin vista propia cae en la vista base más restrictiva** (solo lectura), nunca en la del jefe.
6. **Gerencia/admin**: si no hay vista propia, ven la del jefe del área, no una mezcla.
7. Mismos datos, distinto permiso: no dupliques la pantalla; oculta o deshabilita acciones según el rol (con `title` que explique por qué).

---

## 6. Estados obligatorios en cada bloque con datos

| Estado | Cómo |
|---|---|
| Cargando | Esqueletos `animate-pulse rounded-2xl bg-slate-100` con la forma del contenido (no spinners a pantalla completa). |
| Vacío | `EmptyIllustrated` con icono del dominio + qué hacer. |
| Error | Alerta rosa con frase en español + cómo reintentar ("Intenta con Actualizar"). Nunca mostrar el error técnico crudo. |
| Sin permiso / bloqueado | Elemento deshabilitado + `title` con la razón, o insignia "Bloqueado". |

---

## 7. Animación e iconos

- **Entrada:** `fadeUp` escalonado por `index` (hero 0, KPIs 0-3, secciones 2+).
- **Hover:** tarjetas clicables `whileHover={{ y: -2 }}` (enlaces `-3`); botones `active:scale-[0.97]` / `whileTap={{ scale: 0.97 }}`.
- **Pestañas:** indicador con `layoutId` (spring 400/32).
- **Ilustraciones:** `IconIllustration` ya flota sola; no agregues más movimiento continuo en la misma vista.
- **Nada de animaciones largas** (>400 ms) en acciones repetidas, ni rebotes en tablas.
- **Iconos:** solo `react-icons/fi` (Feather), 14-15 px en botones y pestañas, 18-19 px en chips, 12 px en chips de texto. Un icono por concepto, el mismo en toda la app (p. ej. `FiCalendar` = cronograma, `FiZap` = te toca, `FiCheckCircle` = cumplido, `FiClock` = en curso).

---

## 8. Responsive y accesibilidad

- Pensar primero en móvil: grids `grid-cols-1 → sm:2 → lg:3/4`; la ilustración del hero se oculta en móvil (`hidden sm:block`).
- Pestañas y tablas con `overflow-x-auto`; filas que pasan a una columna en móvil (`grid-cols-1 sm:grid-cols-[...]`).
- Botones con `type="button"`, pestañas con `role="tab"`/`aria-selected`, ilustraciones con `aria-hidden`.
- Contraste: texto mínimo `slate-500` sobre blanco; nunca texto gris claro sobre `sky-50`.

---

## 9. Checklist antes de dar por terminada una pantalla

- [ ] Usa `PageHero` + kit de PageKit (o el kit de Servicio si está en `modules/servicio/`), sin componentes duplicados.
- [ ] Ningún fondo o botón oscuro; ninguna FAMPI.
- [ ] Sigue uno de los esqueletos A-E.
- [ ] Si es por rol: contenedor que decide + `<Rol>View` con listas de roles explícitas, y las acciones coinciden con el guard del backend.
- [ ] Tiene estados de carga, vacío, error y bloqueado.
- [ ] Textos en español natural, sin códigos internos.
- [ ] Animaciones con `fadeUp` y respetando `useReducedMotion`.
- [ ] Probado en el staging local con la cuenta `prueba.<rol>` de cada rol afectado, en escritorio y en móvil.
- [ ] `npm run lint` limpio en los archivos tocados.
