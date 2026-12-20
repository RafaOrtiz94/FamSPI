# Rework de inicios — fallas encontradas (2026-12-02)

## Resueltas

| # | Falla | Solución |
|---|---|---|
| 1 | `jefe_financiero` es el único que decide créditos y no tenía ninguna ruta a la bandeja | Ruta `/dashboard/finanzas/creditos` y menú "Créditos" |
| 2 | `jefe_financiero` recibía 403 al listar adjuntos de una solicitud | Rol añadido en `files.routes.js` (`GET /files/by-request/:id`) |
| 3 | El detalle de solicitud nunca mostraba botón para abrir adjuntos (leía `path`/`original_name`; el backend da `drive_link`/`title`) | `RequestDetailModal.jsx` corregido y rediseñado |
| 4 | Se podía aprobar un crédito sin monto o rechazar sin motivo desde la pantalla | Validación en el modal |
| 5 | Operaciones pedía `/mantenimientos`, que su rol no puede leer (403 y aviso de error en cada entrada) | Bloque retirado del inicio |
| 6 | Operaciones y Logística mostraban códigos de estado crudos (`waiting dispatch`, `acta_generated`) | "Te toca" con textos del expediente |
| 7 | "Actualizar" no hacía nada en Finanzas y Calidad (mostraba éxito falso) | Recarga datos reales |
| 8 | Gerencia: margen doble y 4 indicadores en una sola columna en móvil | Corregido |
| 9 | Botones flotantes tapaban el final de las pantallas | Espacio inferior en `core/layout/DashboardLayout.jsx` |

## Abiertas (necesitan decisión)

| # | Falla | Detalle |
|---|---|---|
| A | **Seguridad:** `GET /files/:fileId/download` y `/metadata` no comprueban rol ni pertenencia | Cualquier usuario con sesión que conozca un ID puede descargar cualquier archivo al que llegue la cuenta de servicio de Drive. Business Case también usa esta ruta, así que hay que definir la regla antes de cerrarla |
| B | Texto con caracteres rotos ("Simulaci�n") | Datos de prueba del staging, no del código |
| C | Los botones flotantes siguen superpuestos mientras se hace scroll | Reubicarlos o agruparlos es un cambio de diseño global |

## Sin revisar
Inicios de usuarios externos, pasantes y CRM.
