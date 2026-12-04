# Guía de uso — Business Case (Caso de Negocio)

> **Para quién es esta guía:** Comercial, asesor comercial, analista comercial, ACP comercial, backoffice, jefes de comercial y de operaciones, jefe financiero, jefe de calidad, técnicos, gerencia y gerencia general que evalúa propuestas económicas y operacionales de instalación de equipos.
>
> **Actualizada:** diciembre 2026. Incluye los consumibles obligatorios pendientes de cantidad, el precio reutilizado por unidad y el resumen de productos para Calidad.

---

## ¿Para qué sirve este módulo?

Este módulo gestiona el **caso de negocio (Business Case)** de cada propuesta comercial que evalúa la viabilidad de instalar un equipo en un cliente. Centraliza todo lo necesario para tomar una decisión informada:

- Selección del equipo del catálogo.
- Determinaciones (pruebas de laboratorio que el equipo deberá realizar).
- Cálculo automático de ROI (retorno de inversión).
- Datos operacionales (entorno de laboratorio, integración con LIS, requerimientos).
- Inversiones y consumos asociados.
- Decisión de viabilidad por parte de la gerencia.
- Exportación a PDF y Excel, y generación de hojas en Google Sheets.
- Observabilidad y métricas de uso.

El objetivo es evitar que se envíen propuestas sin análisis previo y asegurar que cada caso cuente con la información económica y técnica requerida antes de pasar a cierre comercial.

---

## ¿Quién puede usarlo?

| Rol o perfil | Acceso principal |
|---|---|
| `comercial`, `asesor_comercial`, `analista_comercial` | Crear y editar BC |
| `acp_comercial`, `backoffice`, `backoffice_comercial` | Editar y apoyar |
| `jefe_comercial`, `jefe_operaciones`, `jefe_tecnico` | Visión y edición |
| `jefe_financiero` | Precios financieros de las inversiones; recibe el aviso cuando cambian |
| `jefe_calidad` | Solo el resumen de productos de cada BC (sin el workspace completo) |
| `gerencia`, `gerencia_general` | Acceso completo + decisión de viabilidad |
| `admin` | Acceso para gestión |

---

## Pantalla principal

La pantalla principal del módulo es el **Workspace del Business Case**. Se divide en secciones ordenadas (según el perfil del usuario):

| Sección | Qué contiene |
|---|---|
| **Datos Generales** | Información base del caso: cliente, responsable, fechas. |
| **Entorno Laboratorio** | Características del laboratorio del cliente: espacio, condiciones, etc. |
| **Condiciones del BC** | Requerimientos específicos del caso. |
| **Equipamiento** | Selección de equipo del catálogo, capacidades y detalles. |
| **Integración LIS** | Configuración de conexión con el sistema de información del laboratorio (LIS). |
| **Determinaciones** | Pruebas de laboratorio asociadas al equipo, validadas por compatibilidad y capacidad. |
| **Inversiones** | Costos estimados de adquisición, instalación y puesta en marcha. |
| **Valores Operativos** | Costos operativos mensuales/anuales. |
| **Valores Financieros** | Métricas financieras: ROI, payback, márgenes. |
| **Sincronización** | Estado de sincronización con sistemas externos (consumibles, etc.). |
| **Cantidades Máximas** | Límites operativos del equipo. |
| **Factibilidad** | Registro de la decisión final sobre la viabilidad del proyecto. |

---

## Flujo principal — Crear un Business Case

### Paso 1 — Acceder al workspace

Ve a **"Business Case"** desde el área comercial. Si es la primera vez, es posible que debas seleccionar un cliente o una oportunidad asociada.

### Paso 2 — Completar "Datos Generales"

Ingresa la información base:
- Nombre o código del caso.
- Cliente.
- Fecha de creación.
- Responsable comercial.

### Paso 3 — Definir "Entorno Laboratorio"

Describe el entorno donde se instalará el equipo:
- Tipo de laboratorio.
- Espacio físico disponible.
- Condiciones ambientales.

### Paso 4 — Configurar "Condiciones del BC"

Registra requerimientos específicos del cliente que afectan la viabilidad.

### Paso 5 — Seleccionar el "Equipamiento"

Elige el equipo del catálogo. El sistema valida:
- Que el equipo exista en el catálogo.
- Que la capacidad del equipo alcance para las determinaciones seleccionadas.

### Paso 6 — Agregar "Determinaciones"

Selecciona las pruebas (determinaciones) que deberá realizar el equipo. Cada determinación se valida contra el equipo elegido para confirmar compatibilidad.

### Paso 7 — Revisar "Inversiones" y "Valores Operativos / Financieros"

El sistema calcula automáticamente:
- Costo total de inversión.
- Costos operativos.
- ROI (retorno de inversión).
- Otras métricas financieras.

Puedes ajustar estos valores manualmente. El sistema recalcula al guardar.

#### Consumibles obligatorios: quedan pendientes de cantidad

Algunas inversiones traen consumibles que no pueden faltar:

| Si agregas… | También se necesita |
|---|---|
| **Impresora** | **Tinta** y **A4 printer paper** |
| **Impresora Zebra Termica ZD230** | **Etiquetas** |

SPI no inventa la cantidad de esos consumibles. Al guardar la impresora, quedan marcados en ámbar como **"Pendiente de cantidad"**, y arriba de la lista aparece un aviso con cuántos faltan, por ejemplo: *"2 obligatorios pendientes de cantidad: Tinta (con Impresora), A4 printer paper (con Impresora)"*.

1. Abre el consumible pendiente con el botón de cantidad.
2. Escribe la cantidad real y sus características.
3. Guarda.

> **No bloquea:** puedes guardar la lista aunque haya pendientes, pero el aviso sigue hasta que tengan cantidad. Una vez que un obligatorio tiene cantidad, no se puede bajar a 0 mientras la impresora siga en la lista.
>
> **Pendientes en el filtro:** el filtro **En la lista** también muestra los pendientes, para que no se pierdan.

Cada vez que se guarda un cambio de cantidad en inversiones, **jefe financiero** (y quienes editan inversiones) recibe un aviso **push y por correo** con el detalle de lo que cambió. Si hay obligatorios pendientes, el aviso los lista como *"Obligatoria con Impresora - pendiente de cantidad"*. El enlace lo lleva directo a **Precios financieros**.

#### Precios financieros: reutilizar un precio de otro BC

En **Precios financieros**, cada inversión tiene su historial de precios en otros Business Case. Con **Usar este precio** copias el precio de un BC anterior.

El precio de un BC anterior corresponde a **la cantidad de ese BC**, así que SPI lo divide para obtener el precio por unidad:

> **Ejemplo:** en el BC anterior, Tinta tiene **$160 por 2 unidades**. Al usar ese precio, SPI copia **$80 por unidad**. Si en este BC son 3 unidades, el total queda en **$240** (no $480).

- En el historial, cada fila con más de una unidad muestra el unitario: *"Financiero $160,00 · Unitario $80,00 (÷ 2)"*.
- El aviso al copiar repite la cuenta: *"$80,00 por unidad ($160,00 ÷ 2)"*.
- Si el precio no se divide exacto (por ejemplo $100 ÷ 3), el unitario se guarda con 4 decimales para que el total no pierda centavos.

> **El resumen de arriba no se divide:** el rango del historial muestra los precios tal como se guardaron en cada BC, sin dividir.

### Paso 8 — Registrar una "Decisión de Viabilidad"

Las aprobaciones comerciales (`acp_comercial`, `jefe_comercial`, `gerencia`, `gerencia_general`) pueden registrar la decisión:
- ¿El proyecto es viable?
- ¿Requiere ajustes?
- Observaciones.

---

## Flujo principal — Exportar y compartir

### Paso 1 — Exportar a PDF o Excel

Una vez completado el caso, usa las opciones de exportación:
- **PDF**: presentación ejecutiva del caso.
- **Excel**: hoja de cálculo detallada.

### Paso 2 — Generar hoja en Google Sheets

El sistema puede generar una hoja automáticamente en Google Sheets para colaboración o revisión.

> Algunas hojas se generan en segundo plano. Puedes consultar el estado del job de generación.

---

## Flujo principal — Reabrir una sección cerrada

### Paso 1 — Solicitar reapertura

Si una sección ya estaba confirmada pero necesita cambios, el sistema permite solicitar la reapertura.

### Paso 2 — Justificar el cambio

Agrega la razón por la cual se requiere modificar la sección.

### Paso 3 — Confirmar

El responsable de la sección o un rol autorizado aprueba la reapertura. El caso vuelve a edición solo en las secciones permitidas.

---

## Flujo de Calidad — Resumen de productos del BC (jefe de calidad)

El jefe de calidad no entra al workspace completo: tiene una vista de solo lectura con los productos de cada Business Case.

### Paso 1 — Abrir el resumen

En el menú, entra a **Business Case (resumen)** (`/dashboard/business-case/resumen`). A la izquierda está la lista de Business Cases con su cliente y su etapa.

### Paso 2 — Elegir el Business Case

Haz clic en un BC. A la derecha verás sus productos:

- **Separados por equipo:** cada equipo elegido en el BC tiene su propio encabezado.
- **En el orden del Sheets:** reactivos, calibradores, controles y materiales, en el mismo orden que la hoja de Sheets de ese equipo.
- **Solo los que tienen cantidad:** los productos sin cantidad no aparecen. La columna **Cantidad anual** muestra la cantidad anual del Sheets; si no hay, la del producto a enviar.

### Paso 3 — Descargar el Excel o abrir el Sheets

| Botón | Qué hace |
|---|---|
| **Descargar Excel** | Baja el resumen con **una hoja por equipo**: Cliente, Estado del BC, Equipo, Producto, ID del Sheets, ID de catálogo, Tipo y Cantidad anual. |
| **Abrir Sheets del BC** | Abre en otra pestaña la hoja de Google Sheets del Business Case. |

> Si el BC todavía no tiene hoja generada, en lugar del botón verás **"Sheets aún no generado"**. Si Google te pide acceso al abrir el Sheets, solicítalo al dueño del archivo: SPI solo abre el enlace.

---

## Roles — Secciones visibles

El sistema controla qué secciones ve cada rol. Por ejemplo:
- Un `comercial` puede ver las secciones operativas y económicas.
- Un `analista` puede ver determinaciones y equipamiento.
- Un `gerente` ve todo, incluida la factibilidad.
- Un técnico puede ver el entorno de laboratorio y el equipamiento.

> No todas las secciones están visibles para todos los roles. El menú se adapta automáticamente.

---

## Flujo principal — Cerrar o archivar un Business Case

### Paso 1 — Verificar que todas las secciones estén completas

Asegúrate de que:
- Equipo y determinaciones estén definidos.
- Inversiones y valores financieros estén cargados.
- La decisión de viabilidad esté registrada.

### Paso 2 — Registrar el cierre

Cambia el estado del caso a cerrado si corresponde, o déjalo en borrador hasta tener aprobación final.

---

## Preguntas frecuentes

**[El sistema me advierte que una determinación no es compatible con el equipo]**

Significa que el equipo seleccionado no puede realizar esa determinación (por capacidad, método o tipo). Cambia el equipo o elimina la determinación incompatible.

**[No veo la sección "Inversiones"]**

Algunas secciones solo están visibles para ciertos roles. Si necesitas ver inversiones, verifica que tu rol esté en la lista autorizada.

**[La tinta (o el papel, o las etiquetas) aparece como "Pendiente de cantidad"]**

Agregaste una impresora y su consumible obligatorio todavía no tiene cantidad. Ponle la cantidad real y guarda. Mientras tanto, el aviso a jefe financiero lo lista como pendiente.

**[Usé un precio de otro BC y me salió distinto del historial]**

Es lo esperado: SPI divide el precio del BC anterior entre su cantidad para obtener el precio por unidad (por ejemplo, $160 por 2 = $80). Luego este BC lo multiplica por su propia cantidad.

**[En el resumen de Calidad falta un producto]**

El resumen solo muestra los productos con cantidad. Si el producto debería tener cantidad, revisa la cantidad anual en el Sheets del BC.

**[El cálculo de ROI no se actualiza]**

Asegúrate de guardar la sección luego de modificar valores. Si el problema persiste, usa el botón de **recalcular** o solicita apoyo a TI.

**[Puedo eliminar un Business Case ya aprobado]**

Solo roles con permiso (`gerencia` o `admin`) pueden eliminar BC. Un comercial no podrá eliminar casos ya aprobados o en factibilidad.

---

## Resumen rápido

| Si necesitas... | Haz esto |
|---|---|
| Iniciar una nueva propuesta | Ve a "Business Case" → completa Datos Generales |
| Definir qué pruebas hará el equipo | Ve a "Determinaciones" → agrega pruebas compatibles |
| Ver la viabilidad económica | Ve a "Valores Financieros" → revisa ROI |
| Tomar una decisión de viabilidad | Ve a "Factibilidad" → registra la decisión (gerencia/ACP) |
| Presentar la propuesta en PDF | Ve a "Exportar" → PDF o Excel |
| Generar hoja colaborativa | Usa la opción de Google Sheets |
| Completar la tinta de una impresora | En "Inversiones", busca la etiqueta "Pendiente de cantidad" y pon la cantidad real |
| Reutilizar un precio de otro BC | En "Precios financieros", abre el historial y pulsa "Usar este precio" (se copia por unidad) |
| Ver los productos de un BC (Calidad) | Menú "Business Case (resumen)" → elige el BC → "Descargar Excel" o "Abrir Sheets del BC" |
