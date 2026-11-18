# Informe de actividades en horas extras — noviembre 2026

**Colaborador:** Rafael Ortiz (rafael.ortiz@fam-project.com) · Departamento de TI
**Sistema:** SPI FAM
**Estado de los cambios:** probados en el ambiente de pruebas local; pendientes de publicar en producción.

## Registro de jornadas

| Fecha | Hora inicio | Hora fin | Total horas | Actividad |
|---|---|---|---|---|
| 05/11/2026 | _por completar_ | _por completar_ | _por completar_ | Mejoras del Business Case y del flujo de compras privadas (detalle abajo) |

## Actividades del 05/11/2026

### 1. Business Case (pantalla de trabajo comercial)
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

### 2. Compras privadas — disponibilidad de equipos (comodato)
Cambio de proceso solicitado: la disponibilidad se gestiona desde el inicio del expediente, sin esperar la factibilidad, porque el proveedor puede tardar hasta 90 días.
- Primero se revisa el stock interno. El asesor puede reservar una unidad; se notifica por correo que quedó reservada para ese Business Case, y se libera sola si el caso no es factible.
- Si no hay stock interno, la solicitud se envía automáticamente al ACP para pedirla al proveedor.
- Se corrigió un error por el que, en el camino habitual de creación, la solicitud de disponibilidad nunca se enviaba y el expediente quedaba detenido.
- Se corrigieron las indicaciones de "próxima acción" para que cada rol vea solo lo que le corresponde y en el orden correcto.

### 3. Otras correcciones
- Fechas de entrega y fechas del proveedor que se mostraban un día antes (zona horaria).
- Fechas de entrega que podían quedar guardadas aunque la operación fallara.
- Mensajes de error de Google mostrados en inglés; ahora se explican en español y no cierran la sesión.
- Pantalla "Instala la app" reducida a un aviso pequeño que se puede cerrar.
- Textos con caracteres dañados corregidos.

### 4. Verificación
- Recorrido completo de la solicitud de disponibilidad con los roles Asesor Comercial, ACP Comercial, Gerencia General y Jefe Comercial en el ambiente de pruebas.
- Pruebas automáticas de los módulos de Business Case y Compras privadas sin fallos.
- Pendiente de validar con Google (no disponible en el ambiente de pruebas): envío de correos desde el chat, carga de proformas y la hoja de cálculo con varios equipos.
