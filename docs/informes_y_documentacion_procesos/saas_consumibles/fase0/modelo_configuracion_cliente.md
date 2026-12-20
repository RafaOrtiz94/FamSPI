# Modelo de configuración por cliente (Fase 0)

- **Para validar con:** el usuario clave de cada piloto.
- **Objetivo:** que un cliente quede configurado en **menos de 30 minutos**, con 6 pasos guiados y casi todo precargado desde el SPI.

## Principio

El cliente **confirma y ajusta**, no escribe desde cero. Cada campo indica su origen:

- 🔗 viene del SPI y es de solo lectura en LabControl;
- ✏️ viene del SPI como sugerencia y el cliente lo puede cambiar;
- ➕ lo define el cliente.

## Los 6 pasos del asistente

| Paso | Pantalla | Qué ve el cliente | Campos | Origen |
|---|---|---|---|---|
| 1 | **Tu laboratorio** | Ilustración del edificio con sus sedes | Nombre comercial, logo, color de acento, zona horaria, sedes (nombre, dirección, sede principal) | 🔗 razón social, RUC · ✏️ sedes (`client_locations`) · ➕ logo, acento |
| 2 | **Tus áreas** | Plano con tarjetas de área e icono (Química, Hematología, Inmunología, Microbiología, Gases…) | Nombre, icono, responsable, ubicaciones de almacenamiento con temperatura (ambiente, 2–8 °C, congelado) | ✏️ áreas desde las secciones del expediente (`consumable_file_sections.label`) · ➕ ubicaciones |
| 3 | **Tus equipos** | Cada equipo como tarjeta ilustrada dentro de su área (arrastrar para moverlo de área) | Equipo, serie, área, propiedad (comodato, propio, arriendo) | 🔗 equipos del cliente (`equipment_assets`) · ✏️ área · ➕ equipos propios que Famproject no conoce |
| 4 | **Tus procesos** | Tarjeta por contrato o compra con la barra de vigencia | Nombre, tipo (pública/privada), vigencia, productos con techo | 🔗 expedientes registrados, techos (`max_units`), vigencia (`contract_start/end`) |
| 5 | **Cómo trabajas** | Calendario semanal ilustrado + reloj de turnos | Días de trabajo, turnos, niveles y frecuencia de control de calidad, frecuencia de calibración, % de desperdicio aceptado, días de entrega del pedido, nivel de servicio deseado | ✏️ desde el entorno del laboratorio del business case · ➕ el resto |
| 6 | **Tus avisos** | Lista de avisos con interruptores y ejemplo de notificación en un teléfono dibujado | Por tipo: activo, umbral, destinatarios por rol, canal (app, push, correo), horario de silencio | ✏️ valores por defecto de la tabla siguiente |

Al terminar: pantalla de celebración ("Tu laboratorio está listo") y tres primeras acciones: recibir el último despacho, invitar al equipo y activar los avisos.

## Valores por defecto de las alertas

| Alerta | Umbral por defecto | Destinatarios por defecto | Canal |
|---|---|---|---|
| Cobertura | Días de cobertura < días de entrega + 7 | Jefe de laboratorio, bodega | Push + app |
| Consumo anómalo | ±30 % sobre lo esperado en 7 días | Jefe de laboratorio | App (resumen semanal) |
| Vencimiento | Lote que vencerá antes de usarse al ritmo actual, 30 días antes | Jefe de laboratorio, bodega | Push + app |
| Estabilidad | Kit abierto que supera su estabilidad | Analista del área | Push |
| Pedido | Sugerido listo · sin aprobar en 2 días · despacho atrasado · recepción sin confirmar en 1 día | Admin del cliente, jefe de laboratorio | Push + correo |
| Contrato | Saldo < 20 % o se agota antes del fin de la vigencia | Admin del cliente + asesor de Famproject | Correo + app |

Escalamiento por defecto: si una alerta crítica no se abre en 24 h, se envía al administrador del cliente.

## Roles del cliente

| Rol | Puede |
|---|---|
| Administrador del cliente | Todo lo del cliente: configuración, usuarios, aprobar pedidos |
| Jefe de laboratorio | Aprobar pedidos, configurar alertas de su sede, ver todo |
| Analista | Escanear aperturas, ver inventario de su área |
| Bodega | Recibir, contar, ajustar, traspasar |
| Solo lectura | Ver tableros e informes |

Roles de Famproject, limitados a sus clientes asignados:

- **Soporte:** configuración y verificación de GTIN.
- **Asesor:** lectura y alertas de contrato.
- **Operaciones y Logística:** lectura de pedidos y recepciones.

## Casos que el modelo debe soportar (validar con los pilotos)

1. **Dos procesos sobre el mismo equipo:** un contrato público cubre parte de las pruebas y una compra privada el resto. El inventario físico es uno; el saldo es por proceso. Al recibir, el despacho ya dice a qué proceso pertenece; al abrir un kit, se consume del lote y no del proceso.
2. **Dos equipos del mismo modelo:** el expediente liga productos al **modelo**. El cliente reparte el consumo entre equipos (por defecto, partes iguales) o deja que el LIS lo diga.
3. **Un área sin equipo:** por ejemplo, Microbiología manual. Los productos se ligan al área.
4. **Un producto compartido entre áreas:** por ejemplo, material de toma de muestra. Se guarda en una ubicación común y se traspasa.
5. **Cambio de versión del producto** (nueva presentación): el factor del catálogo convierte las cantidades, y el saldo se mantiene en determinaciones, como en el SPI.
6. **Fin de la vigencia del contrato:** el proceso pasa a cerrado; el inventario remanente sigue visible y se puede asignar a un proceso nuevo.

## Preguntas para el usuario clave del piloto

- ¿Cuántas sedes y bodegas tiene el laboratorio y quién recibe los despachos?
- ¿Cuántas personas abrirían kits? ¿Tienen teléfono propio o una tablet compartida en el área?
- ¿Cuentan hoy los reactivos? ¿Cada cuánto y quién lo hace?
- ¿Qué LIS usan y si pueden exportar un archivo diario de pruebas por equipo?
- ¿Qué aviso les habría evitado el último faltante?
- ¿Quién aprueba hoy un pedido y en cuánto tiempo?
