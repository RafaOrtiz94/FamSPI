# Evidencia: módulo `attendance`, marcación desde el celular

| Dato | Valor |
|---|---|
| Fecha y hora | 2026-12-09, 07:10–07:20 (hora de Ecuador) |
| Ambiente | Staging local (frontend `localhost:3101`, backend `localhost:8090`, datos de prueba) |
| Versión | Rama `codex/task-title-s8unft`, commit base `c30dd35f` + cambios del working tree sin commit (rework del widget de asistencia) |
| Usuario / rol | `prueba.comercial` / comercial |
| Dispositivo simulado | Teléfono de 375 × 812 px (emulación móvil de Chromium) |

> Es evidencia **previa a producción**. La guía de validación (`GUIA_EJECUCION_Y_CAPTURAS.md`) pide capturar en producción (`https://fam-spi-front.web.app`), así que hay que repetir estas capturas allí después del despliegue.

## Capturas

| Archivo | Qué muestra |
|---|---|
| `01_boton_flotante_en_camino.png` | Botón flotante de asistencia en estado "en camino" (icono de navegación, punto de pendiente) |
| `02_widget_estado_actual.png` | Widget abierto: estado actual, siguiente acción y línea del día |
| `03_en_camino_falta_ciudad.png` | Salida sin ciudad: aviso "Falta la ciudad del destino" y buscador para corregirla |
| `04_buscador_ciudad_filtrando.png` | Buscador de ciudad filtrando mientras se escribe ("amba" → Ambato, Chaguarpamba, Riobamba) |
| `05_ciudad_elegida_llegada_habilitada.png` | Ciudad elegida: el botón "Llegada a destino y entrada a cliente" queda habilitado |
| `06_combustible_semana.png` | Tarjeta de combustible de la semana |
| `07_cobertura_en_ruta.png` | Cobertura en ruta: personal disponible por ciudad |
| `08_pagina_marcacion_celular.png` | Página `/asistencia/marcar/cliente-entrada`: el atajo no corresponde al paso del día y propone el correcto |
| `09_boton_flotante_en_destino.png` | Botón flotante tras registrar la llegada (estado "en el destino", icono de ubicación) |
| `10_widget_en_destino.png` | Widget en el destino: tiempo transcurrido legible ("5 d 20 h") |
| `11_widget_en_destino_acciones.png` | Acciones después de salir del cliente y tipo de la siguiente visita |
| `12_widget_en_destino_acciones_2.png` | Clientes del cronograma del día para la siguiente visita |

Medición en el widget a 375 px: sin desborde horizontal, ningún texto menor de 12 px y ningún botón menor de 40 px.

## Segunda ronda: pantalla principal del widget (mismo día, ~07:20–07:35)

| Archivo | Qué muestra |
|---|---|
| `13_principal_te_toca.png` | Pantalla principal rehecha: estado en la cabecera, línea del día sin "Ahora" falso durante la salida, bloque "Te toca" con el botón principal y avisos del día en texto completo |
| `14_ir_a_salida_operacional.png` | El botón "Ir a la salida operacional" lleva directo a la tarjeta de la salida |
| `15_clientes_compactos_ver_mas.png` | Clientes del cronograma en filas compactas (pendientes primero), 4 visibles y "Ver 20 clientes más" |
| `16_buscar_cliente_y_pista.png` | Búsqueda por nombre entre los clientes del día y pista "Para continuar: elige el cliente al que vas" bajo el botón deshabilitado |
| `17_companeros_en_ruta_desplegado.png` | "Compañeros en ruta" plegado por defecto con resumen; desplegado muestra ciudades y personas |

## Tercera ronda: gestión en destino sin tarjetas anidadas (~07:40)

| Archivo | Qué muestra |
|---|---|
| `18_en_destino_plano.png` | "En el destino" como una sola sección: encabezado con icono, pasos en línea simple, "¿Qué sigue?" y "Siguiente visita" sin cajas alrededor |
| `19_siguiente_visita_boton_fijo.png` | Al recorrer la lista de clientes, "Entrada a cliente" y la pista quedan fijos abajo |

## Cuarta ronda: ilustraciones y botón flotante (~07:30–07:45)

Capturas 20 y 21 con `prueba.jefe_comercial` (día normal, jornada iniciada); 22 y 23 con `prueba.comercial` (salida en destino).

| Archivo | Qué muestra |
|---|---|
| `20_dia_normal_principal_ilustrado.png` | Pantalla principal en día normal: ilustración del estado, "Llevas 52 min · faltan 7 h 8 min", "Te toca: Salida al almuerzo" como único botón azul y "¿Sales a ver un cliente?" como acción secundaria |
| `21_boton_flotante_anillo_jornada.png` | Botón flotante ampliado: degradado por estado y anillo con el avance de la jornada de 8 h |
| `22_en_destino_ilustrado.png` | Etapa "En el destino" con ilustración quieta |
| `23_busqueda_sin_resultados_ilustrada.png` | Estado vacío ilustrado: "Ningún cliente de hoy coincide" |

## Quinta ronda: almuerzo y entrada pendiente (~07:36–07:38)

24 y 25 con `prueba.jefe_comercial` tras registrar la salida al almuerzo a las 07:36 en el staging; 26 a 28 con `prueba.acp_comercial`, sin entrada marcada.

| Archivo | Qué muestra |
|---|---|
| `24_almuerzo_widget.png` | En almuerzo: ilustración ámbar, cuenta regresiva de 60 min, línea del día con Retorno "Ahora" y "Te toca: Retorno del almuerzo" |
| `25_almuerzo_boton_flotante.png` | Botón flotante ámbar con taza y anillo del almuerzo (recién empezado, arco corto arriba) |
| `26_entrada_pendiente_pantalla.png` | Pantalla de inicio con la etiqueta "Marcar entrada" junto al botón flotante |
| `27_entrada_pendiente_widget.png` | Widget con "Marca tu entrada" y el botón "Registrar entrada" |
| `28_entrada_pendiente_boton_flotante.png` | Botón flotante azul ampliado: etiqueta, pulso y punto de atención |

## Sexta ronda: alineación y escena del día (~07:45–07:50)

| Archivo | Qué muestra |
|---|---|
| `29_escenas_del_dia.png` | Las cinco escenas de la cabecera (entrada pendiente, jornada, almuerzo, tarde, jornada cerrada) renderizadas con el componente real `WorkdayScene` y el CSS compilado, a horas fijas de ejemplo; no es una pantalla de la app |
| `30_boton_flotante_alineado.png` | Botón de asistencia a 48 px, mismo centro horizontal que la campana (medido: ambos a 23 px del borde en la emulación) |
| `31_almuerzo_escena_y_alineacion.png` | Widget en almuerzo con la escena del día y "Compañeros en ruta" alineado con las demás secciones |

| `32_companeros_en_ruta_1.png` | "Compañeros en ruta" desplegado y aplanado: ciudades en fila deslizable (Tena elegida) y lista simple de personas con estado bajo el nombre |
| `33_companeros_en_ruta_otra_ciudad.png` | Al tocar Ambato la lista cambia a las personas de esa ciudad |
