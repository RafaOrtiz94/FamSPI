# Guía de prueba de usabilidad de los bocetos (Fase 0)

- **Qué se prueba:** [bocetos/index.html](bocetos/index.html), abierto en el teléfono del usuario o en un portátil.
- **Con quién:** 1 usuario clave por piloto (jefe de laboratorio) + 1 persona de bodega. Total: 4 sesiones de 30 minutos.
- **Quién la conduce:** EITOH. El Sales Manager o el asesor del cliente acompaña sin intervenir.
- **Criterio de salida de la Fase 0:** al menos 4 de las 5 tareas resueltas **sin ayuda** por cada usuario.

## Cómo abrir los bocetos

- **En el portátil:** abrir `bocetos/index.html` con doble clic. Si el navegador bloquea archivos locales, ejecutar `python -m http.server` en la carpeta y abrir `http://localhost:8000`.
- **En el teléfono:** publicar la carpeta en una URL privada temporal (staging) o compartir la pantalla del portátil en modo móvil (DevTools, 390 × 844).

## Antes de empezar (leer en voz alta)

> "Vamos a ver unos dibujos de una herramienta que todavía no existe. No estamos evaluándote a ti, sino a los dibujos: si algo no se entiende, es culpa del diseño. Piensa en voz alta mientras lo usas. No te voy a ayudar durante las tareas, pero al final conversamos."

## Las 5 tareas

| # | Tarea (se lee tal cual) | Éxito si… | Mide |
|---|---|---|---|
| 1 | "Llegó un despacho de Famproject. Regístralo." | Toca *Recibir 2 despachos* o *Escanear* → *Simular lectura* → *Confirmar recepción* | Toques (meta ≤ 3), segundos |
| 2 | "¿Qué reactivo de Química se te va a acabar primero y en cuántos días?" | Responde "ALB2, 4 días" desde Inicio o Mi laboratorio | Segundos, ruta usada |
| 3 | "Famproject te sugiere un pedido. Sube la Albúmina a 5 y apruébalo." | Ajusta con + y toca *Aprobar y enviar* | ¿Leyó "¿Por qué 4?"? |
| 4 | "¿Cuál lote de TSH deberías usar primero?" | Va a Inventario e identifica el lote marcado *Usar primero* | Segundos |
| 5 | "Quieres que te avise el teléfono cuando falte un reactivo." | Toca *Activar* (o, en iPhone, abre la guía de instalación) | ¿Entendió el paso de iOS? |

## Preguntas al final

1. Del 1 al 5, ¿qué tan fácil fue? ¿Qué fue lo más difícil?
2. ¿Hay algo que esperabas ver y no viste?
3. ¿Quién de tu equipo usaría esto y para qué?
4. ¿Qué aviso te habría evitado el último faltante?
5. Preguntas del [modelo de configuración](modelo_configuracion_cliente.md#preguntas-para-el-usuario-clave-del-piloto).

## Registro

| Sesión | Cliente | Rol | T1 | T2 | T3 | T4 | T5 | Facilidad (1–5) | Hallazgos |
|---|---|---|---|---|---|---|---|---|---|
| 1 | | | ✅/⚠️/❌ | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |
| 4 | | | | | | | | | |

✅ sin ayuda · ⚠️ con dudas, pero lo logró · ❌ no lo logró o necesitó ayuda

## Después de las sesiones

- Cada hallazgo repetido por 2 o más usuarios se corrige en los bocetos antes de la Fase 1.
- Los hallazgos se anotan en [README.md](README.md#hallazgos-de-usabilidad) con la decisión tomada.
