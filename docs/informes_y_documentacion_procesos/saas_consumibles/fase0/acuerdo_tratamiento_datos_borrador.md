# Acuerdo de tratamiento de datos · FAM LabControl (BORRADOR para Legal)

> **Borrador técnico del Área de TI.** No es un documento legal final. Legal debe revisarlo, adaptarlo a la Ley Orgánica de Protección de Datos Personales (LOPDP) del Ecuador, a su reglamento y a las resoluciones vigentes de la Superintendencia de Protección de Datos, y decidir si se firma como anexo del contrato comercial o como documento aparte.

## 1. Partes y roles

- **Responsable del tratamiento:** el CLIENTE (laboratorio u hospital), que decide para qué se usan los datos que registra.
- **Encargado del tratamiento:** Famproject, que opera la plataforma LabControl por cuenta del CLIENTE.

## 2. Objeto

Famproject trata los datos que el CLIENTE registra en LabControl con un único fin: prestar el servicio de control de inventario y consumo de consumibles de laboratorio, alertas, pedidos y predicción de demanda.

## 3. Datos que se tratan

| Categoría | Ejemplos | ¿Datos personales? |
|---|---|---|
| Usuarios de la plataforma | Nombre, correo, cargo, registros de acceso y de acciones | Sí (de los empleados del CLIENTE) |
| Inventario y consumo | Productos, lotes, vencimientos, cantidades, aperturas, ajustes | No |
| Producción del laboratorio | Totales de pruebas por día, prueba y equipo | No (agregados) |
| Configuración | Sedes, áreas, equipos, procesos, condiciones | No |

**Exclusión expresa:** la plataforma **no recibe, no almacena y no trata datos de pacientes** (nombres, documentos, resultados, historias clínicas ni ningún dato de salud identificable). El conector del LIS envía solo totales agregados y rechaza archivos con columnas de identificación. El CLIENTE se compromete a no cargar datos de pacientes por ningún medio.

## 4. Obligaciones de Famproject como encargado

1. Tratar los datos solo según las instrucciones documentadas del CLIENTE.
2. Confidencialidad de todo el personal con acceso.
3. **Medidas de seguridad:**
   - separación de datos entre clientes forzada en la base de datos;
   - cifrado en tránsito (TLS 1.2+) y en reposo;
   - doble factor para administradores;
   - auditoría de cambios;
   - respaldos diarios y prueba de restauración mensual;
   - prueba automática de separación entre clientes en cada despliegue.
4. **Subencargados:** Google Cloud (alojamiento, región a definir), Neon (base de datos PostgreSQL) y el proveedor de correo transaccional. Cualquier cambio se notifica con 30 días de anticipación.
5. **Transferencia internacional:** los servidores pueden estar fuera del Ecuador. Legal debe definir la base de la transferencia según la LOPDP.
6. **Brechas de seguridad:** notificación al CLIENTE sin demora indebida, y en un plazo máximo a definir por Legal (propuesta técnica: 48 h), con la información necesaria para que el CLIENTE cumpla sus propias obligaciones de notificación.
7. Asistencia al CLIENTE para atender derechos de los titulares (acceso, rectificación, eliminación, oposición, portabilidad) de sus usuarios.
8. Registro de actividades de tratamiento.

## 5. Uso de datos agregados para mejorar el servicio

El CLIENTE autoriza que Famproject use datos de inventario y consumo **agregados y anonimizados**, sin datos personales y sin identificar al CLIENTE ante terceros, para mejorar el motor de predicción de demanda y la planificación de abastecimiento. *(Cláusula a validar por Legal y por el Sales Manager: es la base del circuito cerrado de predicción.)*

## 6. Propiedad, exportación y fin del servicio

- Los datos son del CLIENTE. Puede exportarlos en cualquier momento (CSV o Excel).
- Al terminar el servicio, Famproject entrega una exportación completa y elimina los datos en un plazo de 60 días (a definir), salvo obligación legal de conservación. Los datos agregados y anonimizados de la sección 5 pueden conservarse.

## 7. Auditoría

El CLIENTE puede solicitar evidencia de las medidas de seguridad una vez al año, o tras una brecha de seguridad.

## 8. Pendientes para Legal

- [ ] Base legal y redacción conforme a la LOPDP, su reglamento y las resoluciones vigentes.
- [ ] Transferencia internacional (región de Google Cloud y Neon).
- [ ] Plazos de notificación de brechas y de eliminación.
- [ ] Clientes públicos: si se requiere incluirlo en el contrato o en el proceso de contratación pública.
- [ ] Relación con la cláusula `consentimiento_lopdp` que ya existe en el registro de clientes del SPI.
