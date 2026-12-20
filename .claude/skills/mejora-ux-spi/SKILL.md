---
name: mejora-ux-spi
description: Auditoría y mejora de la experiencia de usuario (UX) de un módulo de FamSPI — encuentra fricciones reales en el flujo (pasos repetitivos, listas largas sin orden, acciones que no avisan, datos que se pierden, "te toca" escondido), las verifica contra el backend, propone un menú priorizado al usuario y lo implementa y prueba en el staging local. Úsala cuando el usuario pida "mejora la experiencia", "busca mejoras de UX", "qué más se puede mejorar en X", "hazlo más fácil de usar", o tras terminar una mejora puntual cuando pida buscar otras parecidas. Complementa a diseno-ui-spi (cómo se ve) con el cómo se usa.
---

# Skill: Mejora de UX — FamSPI

`diseno-ui-spi` dice **cómo se ve** una pantalla. Esta skill dice **cómo se usa**: menos clics, menos errores y menos sorpresas para quien hace el trabajo todos los días. Nació del módulo Capacitaciones (2026-12-14), donde un botón "Asistieron todos" llevó a encontrar 7 mejoras más, una de ellas un hueco real: cancelar no avisaba a nadie.

Reglas que vienen de antes y siguen mandando: español natural, paleta clara sin FAMPI (`diseno-ui-spi`), auditar código real antes de proponer (`analisis-previo-desarrollo`), probar primero en el staging local, sin commit/deploy hasta que el usuario lo pida.

---

## 1. Proceso (en este orden)

1. **Mapear el flujo real del módulo.** Lista las pantallas vivas (rutas en `AppRoutes.jsx`), sus etapas/pestañas, modales y los endpoints que llaman. Lee el código, no la documentación. Para cada pantalla anota: quién la usa (rol), qué viene a hacer, cuántos clics le cuesta.
2. **Recorrer el catálogo de fricciones (sección 2)** sobre cada pantalla y cada acción. Toda oportunidad se **verifica en el backend** (Grep del service/controller): qué datos devuelve, qué hace de verdad la acción (¿avisa?, ¿borra el evento?, ¿valida el dueño?), cómo ordena la consulta.
3. **Separar hallazgos en dos clases:**
   - **Huecos reales** (bug o promesa rota: una acción que no avisa, un campo que el front lee y el backend no manda, un guard que el backend no aplica). Van primero y marcados como recomendados.
   - **Mejoras de comodidad** (agilizar, ordenar, agrupar, atajos).
4. **Proponer, no imponer.** `AskUserQuestion` con `multiSelect: true`, máximo 4 opciones por pregunta (agrupa por pantalla: "Detalle", "Lista"…), cada opción con **qué pasa hoy → qué cambiaría**, y "(Recommended)" en los huecos reales. Si una opción necesita un dato nuevo en el backend, dilo en la descripción.
5. **Implementar backend primero, luego front.** Cambios de SQL acotados (un campo nuevo en el SELECT, un `LEFT JOIN LATERAL`); sin migraciones salvo que no haya otra. Lint + tests del módulo.
6. **Probar en el staging local** con un script Playwright por node (sección 4) que recorra cada mejora y deje capturas a 375 px; mirar las capturas.
7. **Cerrar:** memoria del módulo actualizada, informe al usuario (sección 5) y preguntar por los riesgos encontrados fuera del alcance.

---

## 2. Catálogo de fricciones (qué buscar)

| # | Fricción | Señal en el código | Mejora típica |
|---|---|---|---|
| 1 | **Acción repetida N veces** | Lista con un control por fila y un solo "Guardar" (asistencia, aprobaciones, checklists) | Acción masiva ("Asistieron todos", "Aprobar seleccionados") que **solo prellena**; el usuario corrige y guarda |
| 2 | **Acción que no avisa** | Endpoint de cancelar/rechazar/eliminar que solo hace `UPDATE status` | Pedir motivo con `ReasonModal minLength`, avisar a los afectados por `notificationManager` (correo+push, `ignoreEmailSchedule` si es convocatoria) y deshacer efectos externos (evento de Calendar con `sendUpdates: "all"`) |
| 3 | **Orden que no sirve** | `ORDER BY created_at DESC` en una lista de cosas con fecha de realización/vencimiento | Ordenar por la fecha que importa y agrupar: Hoy / Próximas (cercana primero) / Sin fecha / Anteriores (reciente primero) |
| 4 | **Lista larga sin estructura** | `.map` plano de 20+ personas/ítems | Agrupar por área del organigrama (`org_position_holders → org_positions → org_areas`, orden `org_areas.sort`) o por estado; `<details>` plegable con conteo |
| 5 | **Buscar a ojo** | Lista larga sin input de búsqueda | Buscador (nombre, cargo, área) visible desde ~8 ítems + mensaje "Nadie coincide con «x»" |
| 6 | **Sin saber cuánto falta** | El botón Guardar solo se habilita "cuando todo está marcado" | Contador en vivo (hechos / pendientes) con `aria-live="polite"` y la frase de qué falta |
| 7 | **Trabajo que se pierde** | Estado local editable + botón Volver / navegación | Chip "Cambios sin guardar", `beforeunload` mientras haya cambios y confirmación (`useConfirmDialog`) al salir por la app |
| 8 | **Volver a escribir lo mismo** | Procesos recurrentes creados desde cero | "Repetir/Duplicar": el mismo modal en modo `repeat`, prellenado, dejando vacío solo lo que cambia (fecha) |
| 9 | **"Te toca" escondido** | El pendiente del usuario solo se ve entrando al detalle | Calcularlo en la consulta de la lista (`BOOL_OR(... user_id = $me ...)`), tile KPI que filtra + insignia azul `FiZap` en la tarjeta |
| 10 | **Atajo a la acción del momento** | La acción del día (unirse, firmar, descargar) está a 2-3 pantallas | Botón directo en la tarjeta solo cuando aplica (p. ej. "Unirse por Meet" el día del evento); nunca un `<a>` dentro de un `<button>` |
| 11 | **Dato fantasma** | El front lee un campo que el backend no devuelve (`undefined` → 0, vacío) | Calcularlo con campos reales o agregarlo al SELECT |
| 12 | **Permiso solo visual** | El botón se oculta por rol/dueño pero el endpoint no lo valida | Reportarlo como riesgo y proponer el guard en el backend |
| 13 | **Estado crudo / sin siguiente paso** | Códigos de estado, éxito sin qué sigue | Etiqueta en español + "qué sigue" tras guardar (avanzar a la etapa siguiente, aviso que se oculta a los 5 s) |
| 14 | **Edición que no se propaga** | Editar datos que ya se enviaron (invitación, solicitud) sin reenviar | Detectar cambios en los campos enviados y reenviar/avisar solo si cambiaron |

No todo aplica a todo módulo: elige las 5-8 que de verdad aparezcan y descarta el resto sin mencionarlo.

---

## 3. Reglas de implementación

- **Una acción masiva nunca guarda sola**: prellena el estado y deja revisar. Se desactiva cuando ya no cambia nada.
- **Lo destructivo pide motivo** y el motivo viaja al aviso. En `axios.delete` el cuerpo va en `{ data: { reason } }`.
- **Avisos por el patrón del proceso** (`notificationManager.sendNotification` con `source`, `meta.process_key`, `data.target_path`, `detail_rows`). Nunca un envío de correo fijo fuera de ese patrón. Nunca lanzan: `Promise.allSettled` + `try/catch` con `logger.error`.
- **Datos nuevos del backend con alternativa**: si pueden faltar (persona sin organigrama, sin fecha), el front cae a un grupo neutro ("Fuera del organigrama", "Sin fecha"), nunca `undefined`.
- **Mismo criterio en front y back**: si la lista calcula "te toca" en SQL, que replique exactamente la condición que usa el detalle (comentario que lo diga).
- **Navegar al mismo componente con otro id** (repetir/duplicar) obliga a reiniciar el estado local por `useEffect([id])`.
- **Hooks antes de los `return` tempranos** (carga/error): un valor usado por un `useEffect` se calcula arriba.
- Todo lo visual sigue `diseno-ui-spi` (40 px táctil, letra ≥ 12 px, chips `-50/-700`, `FiZap` = te toca).

---

## 4. Prueba en el staging local

- Backend del staging **no recarga solo**: detén tu tarea de fondo y vuelve a lanzar `.\scripts\staging_local.ps1 -Action backend`.
- Si el Playwright MCP está ocupado por otra sesión, usa node con `spi_front/node_modules/playwright` y la plantilla `e2e-plantilla.js` de esta carpeta (copiar al scratchpad, nunca guardar contraseñas en archivos).
- Contraseña de las cuentas `prueba.<rol>`: `gcloud secrets versions access latest --secret=STAGING_TEST_USERS_PASSWORD --project=famspi-sbox`, pasada por variable de entorno `STPW`.
- El script debe: recorrer cada mejora y **imprimir una verificación por mejora** (conteos, textos, URL final), medir `overflow` a 375 px, registrar respuestas `>= 400` de la API y sacar una captura por pantalla. Mira las capturas.
- Correo, push y Google están apagados en staging: dilo en el informe como "por confirmar en producción".
- Los datos de prueba creados (ids) se mencionan en el informe.

---

## 5. Informe al usuario

En español, sin tecnicismos de más:
1. Qué se hizo, numerado como en el menú que eligió, una línea cada uno con **antes → ahora**.
2. Qué se probó y qué dio (incluye lo que no se pudo probar en staging).
3. Migraciones: ninguna / cuáles y si ya están en Neon.
4. Riesgos encontrados fuera del alcance (permiso solo visual, etc.) como pregunta aparte.
5. Pregunta de commit/deploy en su propio párrafo.

---

## 6. Checklist

- [ ] Flujo real mapeado desde el código (rutas vivas, endpoints).
- [ ] Cada hallazgo verificado en el backend; huecos reales separados de comodidades.
- [ ] Menú propuesto con `AskUserQuestion` multiSelect antes de codear.
- [ ] Backend: lint + tests del módulo; sin migraciones innecesarias.
- [ ] Front: lint limpio, `diseno-ui-spi` respetada.
- [ ] Staging: script por mejora, overflow 0 a 375 px, sin errores de API, capturas revisadas.
- [ ] Memoria del módulo actualizada; informe con riesgos y pregunta de deploy.
