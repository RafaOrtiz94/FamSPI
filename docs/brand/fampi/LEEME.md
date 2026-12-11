# FAMPI · mascota de FAMPI AI

Versión vectorial de FAMPI, fiel al dibujo original, armada por piezas para poder animarla.

## Dónde está

| Ruta | Contenido |
|---|---|
| `spi_front/public/brand/fampi/fampi.svg` | La mascota en vector (pose de reposo). Se abre en el navegador, Illustrator, Inkscape o Figma. |
| `spi_front/public/brand/fampi/fampi-rig.js` | Animaciones listas para páginas web: saludar, bailar, saltar, celebrar, señalar, parpadear y reposo. |
| `spi_front/public/brand/fampi/demo.html` | Abre en el navegador y prueba cada animación con los botones. Con el frontend corriendo: `/brand/fampi/demo.html`. |
| `spi_front/public/brand/fampi/fampi-original.png` | El dibujo original de referencia. |
| `spi_front/public/brand/fampi/exportes/*.png` | Poses en alta resolución con fondo transparente: reposo, saludo, celebra, señala. |
| `spi_front/public/brand/fampi/exportes/*.webm` | Cada animación en video con fondo transparente (web, OBS, editores de video, presentaciones). |
| `docs/brand/fampi/fampi-ai-mascota.mp4` | Video de FAMPI solo (sin título), 1000×1080, 14 s: aparece el original, se transforma en vector, saluda, baila, salta y se despide. Para insertar en cualquier presentación (PowerPoint: Insertar › Video › Este dispositivo). |
| `docs/brand/fampi/fampi-ai-mascota-sin-fondo.webm` | El mismo video con fondo transparente (VP9 con canal alfa), 1000×1080, 14 s. Para web, OBS, editores de video y PowerPoint de Microsoft 365. |
| `docs/brand/fampi/fampi-ai-mascota-sin-fondo.gif` | Versión GIF transparente, 500×540 a 15 cuadros por segundo. Funciona en cualquier PowerPoint y en Google Slides (Insertar › Imagen). |
| `docs/brand/fampi/fampi-ai-mascota-portada.png` | Cuadro fijo del video, para usar como portada o miniatura. |
| `docs/brand/fampi/fampi-ai-presentacion.mp4` | Video de FAMPI AI para la presentación FAM DAYS (original → vector animado). |
| `docs/brand/fampi/herramientas/` | Scripts para volver a generar los exportes y el video. |

Desde el frontend, los archivos se sirven en `/brand/fampi/...` (por ejemplo `<img src="/brand/fampi/exportes/fampi-saludo.png">`).

## Piezas que se mueven

Cada pieza tiene un `id` en el SVG y gira sobre su articulación:

| id | Pieza | Punto de giro (x, y) |
|---|---|---|
| `head` | cabeza (pelo, ojos, boca) | 260, 262 |
| `armR` / `armL` | brazo derecho / izquierdo (manga y mano) | 322, 276 / 196, 276 |
| `handR` / `handL` | mano derecha / izquierda | 358, 345 / 162, 345 |
| `legR` / `legL` | pierna derecha / izquierda | 284, 426 / 229, 426 |
| `eyeOpenL/R`, `eyeClosedL/R` | ojos abiertos / cerrados (parpadeo) | — |
| `pupilL/R` | pupilas (hacia dónde mira) | — |
| `mouth`, `mouthOpen` | sonrisa / boca abierta | — |
| `body` | todo el cuerpo (rebote, salto) | — |

## Uso en una página web

```html
<!-- pega aquí el contenido de fampi.svg -->
<script src="/brand/fampi/fampi-rig.js"></script>
<script>
  const rig = new FampiRig(document.getElementById('fampi'));
  rig.play('wave');                       // saludar una vez
  rig.play('dance', { loop: true });      // bailar en bucle
  rig.pose({ armR: -76, lookX: 7 });      // pose manual
</script>
```

Animaciones: `idle`, `wave`, `dance`, `jump`, `celebrate`, `point`, `blink`.

## Volver a generar los exportes

Requiere Node, Playwright (está en `spi_front/node_modules`) y ffmpeg (`python -m pip install imageio-ffmpeg`).

```
node docs/brand/fampi/herramientas/export.js spi_front/node_modules/playwright <ruta a ffmpeg> spi_front/public/brand/fampi/exportes
```
