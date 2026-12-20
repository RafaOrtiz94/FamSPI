# Informe de horas extras — noviembre 2026

**Colaborador:** Rafael Ortiz (rafael.ortiz@fam-project.com) · Departamento de TI
**Sistema:** SPI FAM
**Remuneración mensual (base de cálculo):** USD 1.200,00 (valor bruto, antes del aporte al IESS)
**Valor hora ordinaria:** 1.200,00 ÷ 240 = **USD 5,00**

## 1. Cómo se clasifican y pagan las horas (Código del Trabajo, art. 55)

| Código | Tipo | Cuándo aplica | Recargo | Valor por hora |
|---|---|---|---|---|
| **S50** | Suplementaria entre semana | Lunes a viernes, después de la jornada de 8 h, hasta las 24:00 | 50 % | 5,00 × 1,5 = **USD 7,50** |
| **S100** | Suplementaria nocturna entre semana | Lunes a viernes, entre las 24:00 y las 06:00 | 100 % | 5,00 × 2 = **USD 10,00** |
| **E100** | Extraordinaria de fin de semana | Sábado o domingo | 100 % | 5,00 × 2 = **USD 10,00** |
| **F100** | Extraordinaria en feriado | Días de descanso obligatorio (feriados nacionales/locales) | 100 % | 5,00 × 2 = **USD 10,00** |

**Salida operacional extendida:** cuando una salida de trabajo (instalación, visita a cliente, soporte en sitio) se alarga más allá del horario, esas horas se registran con la marca **SO** y se pagan según el día en que ocurren (S50/S100 entre semana, E100 en fin de semana, F100 en feriado). La marca sirve para identificar el motivo; no cambia el recargo. **El teletrabajo no es salida operacional:** no lleva la marca SO y se reporta aparte.

Límite legal de suplementarias: máximo 4 horas al día y 12 a la semana.

Feriados del mes: 02/11 (Día de Difuntos, lunes), 03/11 (Independencia de Cuenca, martes) y 20/11 (viernes, Decreto Ejecutivo 507). Las horas de esos días van con F100.

## 2. Registro de jornadas

| Fecha | Día | Código | SO | Hora inicio | Hora fin | Horas | Recargo | Valor USD | Actividad |
|---|---|---|---|---|---|---|---|---|---|
| 05/11/2026 | Jueves | S50 | — | _por completar_ | _por completar_ | _por completar_ | 50 % | _por completar_ | Mejoras del Business Case y del flujo de compras privadas (detalle en la sección 4) |

Si una jornada cruza las 24:00, se divide en dos filas y cada parte cuenta en su propio día: la parte hasta las 24:00 con el código de ese día y la parte posterior en el día siguiente (S100 si es lunes a viernes antes de las 06:00, E100 si es sábado o domingo, F100 si es feriado). Ejemplo: miércoles 21:00 a jueves 03:00 = miércoles 3 h y jueves 3 h. Una salida de más de 16 h o sin regreso no se suma hasta declararla.

## 3. Resumen y valor a pagar

| Código | Total horas | Factor | Valor USD |
|---|---|---|---|
| S50 — suplementarias entre semana | _por completar_ | 1,5 | _por completar_ |
| S100 — suplementarias nocturnas | 0 | 2 | 0,00 |
| E100 — fines de semana | 0 | 2 | 0,00 |
| F100 — feriados | 0 | 2 | 0,00 |
| **Total** | _por completar_ | | **_por completar_** |
| De las cuales, salidas operacionales extendidas (SO) | 0 | | 0,00 |

Fórmula por fila: **horas × USD 5,00 × factor** (S50 = USD 7,50 por hora; S100, E100 y F100 = USD 10,00 por hora). Los valores son brutos: el aporte personal al IESS (9,45 %) se descuenta en el rol de pagos, no en este informe.

## 4. Detalle de actividades

### 05/11/2026 (jueves) — S50

**Estado:** probado en el ambiente de pruebas local; publicado después en las versiones de noviembre.

#### Business Case (pantalla de trabajo comercial)
- El indicador "Listo" de Datos comerciales ya no aparece si faltan datos obligatorios.
- Se dejó un solo contador de avance (antes había dos que no coincidían).
- Los asesores ya no pueden elegir clientes asignados a otro asesor; se les indica pedir la reasignación (antes recibían un error sin explicación).
- El buscador de clientes muestra que está cargando y sugiere elegir de la lista.
- Se corrigió que algunas secciones aparecieran como "solo lectura" cuando sí se podían editar (Equipamiento para el asesor).
- Selección de equipos más simple (tarjeta seleccionable en lugar de varios botones).
- Aviso de "Enviado a <área>" al terminar la parte comercial.
- Sección Oferta: barra de íconos más clara y vista previa del PDF a pantalla completa, sin pedir cuenta de Google.
- Determinaciones: un solo mensaje indica a quién le toca editar, y si la hoja de cálculo no se generó se ofrece reintentar.
- El aviso al salir de la página solo aparece si hay cambios sin guardar.
- La hoja de cálculo del Business Case ahora lista todos los equipos seleccionados (antes solo el primero). Error reportado desde producción.

#### Compras privadas — disponibilidad de equipos (comodato)
Cambio de proceso solicitado: la disponibilidad se gestiona desde el inicio del expediente, sin esperar la factibilidad, porque el proveedor puede tardar hasta 90 días.
- Primero se revisa el stock interno. El asesor puede reservar una unidad; se notifica por correo que quedó reservada para ese Business Case, y se libera sola si el caso no es factible.
- Si no hay stock interno, la solicitud se envía automáticamente al ACP para pedirla al proveedor.
- Se corrigió un error por el que, en el camino habitual de creación, la solicitud de disponibilidad nunca se enviaba y el expediente quedaba detenido.
- Se corrigieron las indicaciones de "próxima acción" para que cada rol vea solo lo que le corresponde y en el orden correcto.

#### Otras correcciones
- Fechas de entrega y fechas del proveedor que se mostraban un día antes (zona horaria).
- Fechas de entrega que podían quedar guardadas aunque la operación fallara.
- Mensajes de error de Google mostrados en inglés; ahora se explican en español y no cierran la sesión.
- Pantalla "Instala la app" reducida a un aviso pequeño que se puede cerrar.
- Textos con caracteres dañados corregidos.

#### Verificación
- Recorrido completo de la solicitud de disponibilidad con los roles Asesor Comercial, ACP Comercial, Gerencia General y Jefe Comercial en el ambiente de pruebas.
- Pruebas automáticas de los módulos de Business Case y Compras privadas sin fallos.
- Pendiente de validar con Google (no disponible en el ambiente de pruebas): envío de correos desde el chat, carga de proformas y la hoja de cálculo con varios equipos.

## 5. Días con trabajo registrado en el sistema, pendientes de confirmar como horas extras

Hubo trabajo en el SPI en estas fechas, pero el horario no está registrado. Se agregan a la sección 2 solo si se confirma que fueron fuera de la jornada, con su hora de inicio y de fin.

| Fecha | Día | Código si se confirma | Trabajo realizado |
|---|---|---|---|
| 18/11/2026 | Miércoles | S50 | Publicación de la versión 5.0 |
| 22/11/2026 | Domingo | E100 | Servicio técnico (formularios F.ST) y versiones de producto |
| 24/11/2026 | Martes | S50 | Publicación de la versión 5.1.1; rediseño del módulo de Servicio |
| 25/11/2026 | Miércoles | S50 | Consumibles: registro de egreso antes del despacho |
| 28/11/2026 | Sábado | E100 | Talento Humano, Cronograma comercial, Compras, Gerencia General |
| 29/11/2026 | Domingo | E100 | Publicación de la versión 6.0 |
| 30/11/2026 | Lunes | S50 | Permisos por días compensatorios, estructura de la compañía, tema navideño |
