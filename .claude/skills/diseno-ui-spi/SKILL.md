---
name: diseno-ui-spi
description: Sistema de diseño estándar de FamSPI (paleta clara sky/blanco/índigo, PageKit, IconIllustration, esqueletos de pantalla y vistas diferenciadas por rol). OBLIGATORIA antes de crear, rehacer o retocar cualquier pantalla, componente visual, inicio de rol, workspace, modal o formulario en spi_front. Úsala aunque el pedido solo diga "mejora la UI", "agrega iconos/animaciones", "arregla el inicio de X" o "haz la pantalla de Y".
---

# Skill: Diseño UI estándar — FamSPI

Una sola línea visual en todo SPI: **clara, aireada, con iconos ilustrados y animación suave**. Cada rol ve su propio contenido, pero siempre con el mismo esqueleto y las mismas piezas. Antes de inventar un componente, usa el kit.

---

## 1. Reglas que no se negocian

1. **Sin colores oscuros.** Ojo con alias que esconden el color: `bg-primary`/`text-primary` del tema Tailwind son `#1E293B` (casi negro) y las clases `fam-*` / `var(--…)` cambian con el tema oscuro; usa `blue-600` y la paleta fija. Nada de `bg-slate-900`, `bg-black`, cabeceras naval/storm ni contadores oscuros. Texto oscuro sí (`text-slate-900/800`); fondos oscuros no. **Permitido:** el overlay translúcido de un modal (`bg-black/40`, `bg-slate-900/40`). **Deuda conocida:** ~95 archivos `.jsx` aún tienen fondos oscuros (sobre todo `calidad/components`, `core/ui/components`, `comercial/components`). Si tocas un archivo con fondo/botón oscuro que no sea overlay, migralo a la paleta clara en el mismo cambio.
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
| Eyebrow | `text-xs font-semibold uppercase tracking-[0.14em] text-sky-700` |
| Título de página | `text-xl sm:text-2xl font-semibold text-slate-900` |
| Título de sección | `text-base font-semibold text-slate-900` |
| Texto secundario | `text-sm text-slate-600` / pistas `text-xs text-slate-600` (**mínimo 12 px**; 11 px solo en contadores dentro de pastillas) |
| Botón primario | `rounded-xl bg-blue-600 text-white hover:bg-blue-700 active:scale-[0.97]` |
| Botón secundario | `rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50` |
| Contador / badge activo | `rounded-full bg-blue-600 text-white` (inactivo `bg-slate-200 text-slate-500`) |
| Chip informativo | `rounded-full border border-sky-100 bg-white px-2.5 py-1 text-xs sm:px-3` |
| Contenedor de página | `mx-auto flex w-full max-w-7xl flex-col gap-4` (o `gap-5`). **Sin `px`/`py`/`p-*`**: el layout general (`core/layout/DashboardLayout`) ya da `px-4 sm:px-6 lg:px-8`; añadirlo duplica el margen y la tarjeta queda de ~220 px en un teléfono. **No envuelvas la página en otro `DashboardLayout`** (el de `core/ui/layouts` añade `p-6`). |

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
| `AnimatedTabs({ tabs, active, onChange, layoutId, size })` | Pestañas o filtros por tipo. **Pasa siempre un `layoutId` propio**: el valor por defecto es `"th-tabs"` y dos pantallas que lo comparten animan el indicador entre sí. Cada tab soporta `count`, `badge` y `disabled` ("Bloqueado"). `size` = `md` (por defecto) o más compacto. |
| `SectionCard({ icon, tone, title, subtitle, actions, index })` | Cada bloque de contenido. `index` escalona la entrada. `tone` = **clases** (ver nota de tonos). |
| `EmptyIllustrated({ icon, accents, tone, title, description, action })` | Estado vacío. Siempre con una frase que explique qué hacer. Ilustración fija en tamaño `sm`; `tone` = **nombre**. |
| `KpiTile({ icon, tone, label, value, hint, active, onClick, index })` | Tile filtro clicable; `active` lo resalta. `tone` = **clases**. |
| `StatTile({ icon, label, value, hint, tone, onClick, index, loading })` | Número del día (esqueleto A); clicable si lleva a otra pantalla. `tone` = **clases**. |
| `QuickLinks({ links, title })` | Accesos rápidos del rol (título por defecto "Accesos rápidos"). |
| `fadeUp(reduce, i)` | Animación de entrada para cualquier `motion.*` (0.32 s, escalonado 0.05 s). |
| `IconIllustration({ icon, accents, tone, size })` | Ilustración suelta (tamaños `sm/md/lg`). `tone` = **nombre**. |

**Dos formas de `tone`** (error frecuente): 
- *Nombre* (`IconIllustration`, `EmptyIllustrated`): solo `sky | amber | emerald | slate | rose`. No existen `blue` ni `indigo` aquí.
- *Clases* (`SectionCard`, `KpiTile`, `StatTile`): cadena completa, p. ej. `"bg-blue-50 text-blue-600"`; admite los 6 tonos de la semántica de la sección 2, incluidos `blue` e `indigo`.

**Confirmar / pedir motivo:** `core/ui/components/ReasonModal.jsx` (`open, title, description, confirmLabel, minLength, destructive, busy, onCancel, onConfirm(reason)`). Sin `minLength` solo confirma; con `minLength` exige un motivo validado junto al campo. Es el reemplazo de `window.confirm` y `window.prompt` en toda la app: no escribas otro modal de confirmación. Para un `confirm` simple usa el hook del mismo archivo: `const [confirm, confirmDialog] = useConfirmDialog();` → `if (!(await confirm({ title, description, confirmLabel, destructive }))) return;` y dibuja `{confirmDialog}` en el JSX. Tras cambiarlo, actualiza los tests que espiaban `window.confirm/prompt`.

`StatTile` y `QuickLinks` ya están en PageKit; **no los importes de `homeKit.jsx`** (ahí solo queda lo propio de comercial: `MONTHS`, hooks de datos, saludo). Si una pieza de tile nace en un módulo y la necesita otro, **muévela a PageKit** en vez de copiarla.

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
- Mismo hero claro sin navegación, ancho `max-w-2xl`, un solo objetivo por página y confirmación final con `EmptyIllustrated` (tono `emerald`; sale en tamaño `sm`, si la confirmación necesita más peso usa `IconIllustration size="lg"` encima del texto).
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

### Tablas, avisos y botones (vacíos que cubre esta sección)

- **Tablas:** contenedor `overflow-x-auto rounded-2xl border border-slate-200 bg-white`; `thead` con `bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600`; filas `border-t border-slate-100 hover:bg-slate-50`; sin animación por fila. Estados de la tabla según la tabla de arriba (esqueleto, `EmptyIllustrated`, alerta). En móvil, si hay más de 4 columnas, pasa a lista de tarjetas.
- **Avisos tras una acción:** usa el toast/aviso que ya exista en la pantalla (confirmación breve en español: "Cronograma enviado a aprobación"). Los errores van en alerta rosa junto a la acción, no solo en un toast que desaparece.
- **Confirmar acciones destructivas o irreversibles:** modal con verbo y consecuencia ("Anular expediente: no se puede deshacer"), nunca `window.confirm`.
- **Verbos de botón:** primario = lo que pasa ("Enviar a aprobación", "Aprobar"); secundario = "Cancelar" / "Volver"; destructivo = borde `rose` (`border-rose-200 text-rose-700 hover:bg-rose-50`), nunca relleno rojo oscuro. Un solo primario por vista.
- **Bootstrap:** el proyecto trae Bootstrap 5 por historia, pero en pantallas nuevas o rehechas se usa **solo Tailwind**. No mezclar clases `btn`/`card` de Bootstrap con el kit.

---

## 7. Animación e iconos

- **Entrada:** `fadeUp` escalonado por `index` (hero 0, KPIs 0-3, secciones 2+).
- **Hover:** tarjetas clicables `whileHover={{ y: -2 }}` (enlaces `-3`); botones `active:scale-[0.97]` / `whileTap={{ scale: 0.97 }}`.
- **Pestañas:** indicador con `layoutId` (spring 400/32).
- **Ilustraciones:** `IconIllustration` ya flota sola; no agregues más movimiento continuo en la misma vista.
- **Nada de animaciones largas** (>400 ms) en acciones repetidas, ni rebotes en tablas.
- **Iconos:** solo `react-icons/fi` (Feather), 14-15 px en botones y pestañas, 18-19 px en chips, 12 px en chips de texto. Un icono por concepto, el mismo en toda la app (p. ej. `FiCalendar` = cronograma, `FiZap` = te toca, `FiCheckCircle` = cumplido, `FiClock` = en curso).

---

## 8. Móvil: se diseña primero para 375 px y se MIDE

Verificar "en la cabeza" no basta: en esta sesión se entregaron pantallas con tarjetas de 220 px, encabezados de 650 px de alto, textos de 10 px y botones de 26 px. Desde ahora el móvil se comprueba en el navegador, no se supone.

**Reglas que el kit ya cumple (úsalo y no lo vuelvas a medir a mano):**
- `PageHero` en móvil: sin ilustración, subtítulo a 3 líneas, acciones en rejilla de 2 columnas (la última impar ocupa el ancho completo) y botones de 40 px.
- `StatTile` / `KpiTile`: en móvil se apilan (icono arriba, texto abajo, sin `truncate`); el valor baja a `text-xl`. Cuadrícula de tiles: `grid-cols-2 lg:grid-cols-4`.
- `SectionCard`: icono + título van juntos; las acciones pasan a la línea de abajo si no caben.
- `AnimatedTabs`: botones de 40 px y desplazamiento horizontal.
- `QuickLinks`: una columna en móvil.

**Reglas para lo que escribas tú:**
1. **Letra mínima 12 px** (`text-xs`). Nunca `text-[9px]`, `text-[10px]` ni `text-[11px]` (salvo el contador dentro de una pastilla). Cuerpo de texto 14 px (`text-sm`).
2. **Objetivo táctil ≥ 40 px** en móvil: botones, pastillas, iconos de tabla (`p-2.5`), paginación. En escritorio puede bajar (`sm:min-h-[36px]`).
3. **Sin ancho fijo que desborde**: un `w-[280px]` solo dentro de un contenedor con `overflow-x-auto` (tablero, tabla).
4. **Tablas**: contenedor `overflow-x-auto` y `min-w-[<ancho de las columnas>]` en la `<table>`; códigos largos con `whitespace-nowrap`. Si tiene más de 4 columnas y es de consulta, pasa a lista de tarjetas.
5. **Pares etiqueta/valor** (`dt`/`dd`): apilados en móvil (`flex-col sm:flex-row`), nunca el valor aplastado a la derecha.
6. **Selector + detalle** (lista de usuarios y su panel): en móvil, al elegir, la lista se oculta y aparece "Cambiar de…"; no dejes el detalle 500 px más abajo.
7. **Drawers y modales**: pantalla completa en móvil, con `pt-[env(safe-area-inset-top)]`, botón de cerrar visible y `Escape`.
8. Pensar la jerarquía para móvil: lo que "te toca" y la acción principal en la primera pantalla (≈ 800 px), sin que el encabezado ocupe más de ~300 px.

**Procedimiento obligatorio al terminar una pantalla** (staging local, ver `audit-movil.js` en esta carpeta):
1. Con Playwright, viewport **375 × 812**, entra con la cuenta `prueba.<rol>` y abre la ruta (esperando ~5 s: el staging tarda).
2. Ejecuta `audit-movil.js`: debe dar **desborde = 0**, **sin columnas aplastadas**, y **textoChico** y **botonesPequenos** solo con elementos del layout general (barra de instalar, campana, rótulos de la barra inferior), nunca de tu pantalla.
3. Saca **una captura** (primer pantallazo, y una más con el drawer o modal abierto si lo hay) y **mírala**. Si ves algo cortado, aplastado o ilegible, se arregla antes de cerrar.
4. Repite con el rol que más usa móvil (comercial, técnico de servicio, asesor) y comprueba que los botones flotantes del layout (reloj, campana, instalar) no tapan la acción principal; si la tapan, deja `pb-24` al final de la pantalla.

Accesibilidad: botones con `type="button"`, pestañas con `role="tab"`/`aria-selected`, ilustraciones con `aria-hidden`. Contraste: texto mínimo `slate-600` sobre blanco para pistas de 12 px; nunca gris claro sobre `sky-50`.

---

## 9. Ir más allá de la pantalla pedida (cierre obligatorio)

Rehacer una pantalla no termina en el archivo que se pidió. Antes de dar el trabajo por cerrado, **hazlo tú, no lo dejes como "por revisar"**:

1. **Piezas compartidas.** Si cambiaste un componente que usan otras pantallas (badge, métrica, tile, modal, tab), busca con Grep todos sus importadores y revisa que sigan viéndose bien. Mantén las props; si no es posible, actualiza a los consumidores en el mismo cambio.
2. **Pantallas hermanas.** Toda ruta del mismo módulo/área (`/dashboard/<area>/*`) que siga con el estilo viejo (variables de tema propias, fondos oscuros, spinners a pantalla completa, `window.prompt/confirm`, toasts como único aviso de error) se **migra en el mismo trabajo** si es chica, o se **lista con ruta y archivo** como siguiente paso si es grande. Nunca se deja una pantalla nueva rodeada de pantallas viejas sin decirlo.
3. **Piezas ocultas que dependen del tema.** Paneles laterales (drawers), modales, popovers y toasts suelen vivir fuera del contenedor con estilos y heredar variables CSS (`var(--...)`) que cambian con el tema global. Pásalos a Tailwind claro fijo; no dependas de variables de tema.
4. **Datos que la UI asume.** Cada campo nuevo que muestras (`user.id`, `created_at`, un estado, un contador) se **verifica contra el endpoint y el modelo real** antes de cerrar (Grep del service/controller), no se supone. Si un dato puede faltar, la UI tiene alternativa (no aparece, o cae a un valor neutro) y no rompe ni muestra `undefined`.
5. **Parámetros por URL y navegación.** Si un enlace lleva a otra pantalla con filtros (`?q=`, `?ticketId=`), confirma que esa pantalla de destino los lee de verdad.
6. **Traducir todo lo crudo.** Códigos de evento, estados y tipos que vienen del backend se pasan a español con un mapa; los desconocidos caen a `toStatusLabel`, nunca al código tal cual.
7. **Móvil medido, no supuesto.** Ejecuta el procedimiento de la sección 8 (viewport 375, `audit-movil.js`, captura mirada) en TODAS las pantallas que tocaste y en las que comparten sus piezas; el informe de cierre dice qué se midió y qué dio.
8. **Informe de cierre.** El resumen final al usuario incluye siempre: qué pantallas relacionadas se revisaron, cuáles se migraron, cuáles quedan pendientes (ruta + archivo) y qué dato se verificó contra el backend. Lo que no se pudo verificar sin navegador se declara como tal.

9. **Pantallas duplicadas.** Si una vista vive en dos sitios (una pestaña que repite una ruta propia), antes de borrar una compara **funciones** (qué acciones tiene cada una; pasa a la que se queda las que falten) y **permisos** (los roles de la ruta que desaparece deben ser un subconjunto de los de la que queda). La pestaña pasa a navegar a la ruta única; nunca dos implementaciones.

Regla práctica: si al terminar escribirías "queda por revisar X", primero revisa X.

---

## 10. Checklist antes de dar por terminada una pantalla

- [ ] Usa `PageHero` + kit de PageKit (o el kit de Servicio si está en `modules/servicio/`), sin componentes duplicados.
- [ ] Ningún fondo o botón oscuro; ninguna FAMPI.
- [ ] Sigue uno de los esqueletos A-E.
- [ ] Si es por rol: contenedor que decide + `<Rol>View` con listas de roles explícitas, y las acciones coinciden con el guard del backend.
- [ ] Tiene estados de carga, vacío, error y bloqueado.
- [ ] Textos en español natural, sin códigos internos.
- [ ] Animaciones con `fadeUp` y respetando `useReducedMotion`.
- [ ] `AnimatedTabs` con `layoutId` propio y `tone` en la forma correcta (nombre vs clases).
- [ ] **Móvil medido a 375 px** con `audit-movil.js` (desborde 0, letra ≥ 12 px, botones ≥ 40 px, sin columnas aplastadas) y captura revisada; escritorio también probado en el staging local (`scripts/staging_local.ps1`) con la cuenta `prueba.<rol>`.
- [ ] `npm run lint` limpio en los archivos tocados.
- [ ] Sección 9 cumplida: importadores de piezas compartidas revisados, pantallas hermanas migradas o listadas, drawers/modales sin variables de tema, datos asumidos verificados contra el backend, enlaces con filtros comprobados, textos crudos traducidos, informe de cierre escrito.
