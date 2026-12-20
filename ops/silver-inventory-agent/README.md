# Agente de inventario en vivo (Oracle Silver → SPI)

Envía cada 5 minutos las existencias por lote de Silver a SPI para reemplazar la subida diaria del CSV.
El diseño, los controles y los pendientes están en [docs/integraciones/silver/ADR-004_inventario_en_vivo_silver_spi.md](../../docs/integraciones/silver/ADR-004_inventario_en_vivo_silver_spi.md).

## Instalación con un clic (VM de IIS en la LAN, siempre encendida)

1. Copiar el paquete `ops/silver-inventory-agent-paquete.zip` a la VM y descomprimirlo, por ejemplo en `C:\spi-silver-agent`. El paquete trae **Node.js 22.12.0 portable** (descargado de nodejs.org con su SHA-256 verificado) y el driver **oracledb 6.10.0** ya instalados, más **Oracle Instant Client 19.25** (`instantclient\`), porque el Oracle de Silver es anterior a 12.1 y necesita el modo thick. La VM no necesita internet ni instalar nada, solo llegar a Oracle y a SPI. El paquete no va al repositorio; para regenerarlo hay que ejecutar `npm install` dentro de la carpeta, con `node\` incluido, y volver a comprimirla.
2. Doble clic en **`Instalar agente SPI.cmd`**. Pide permisos de administrador; hay que aceptarlos con el usuario de Windows que correrá la tarea.
3. Completar los datos:
   - la URL de SPI (viene precargada la de producción);
   - Oracle (`192.168.0.14:1521/famp`, ya precargado) y la compañía (`FAMP`);
   - el usuario y la clave de TICS;
   - el secreto HMAC.
4. **Instalar y probar.** El instalador hace y muestra cada paso en verde, ámbar o rojo:
   1. Node.js: usa el que viene en `node\`. Si se copió la carpeta sin él, lo descarga de nodejs.org.
   2. Comprueba la red hacia Oracle y la conexión con SPI (`/health`).
   3. Instala `oracledb`.
   4. Guarda las credenciales cifradas con DPAPI (`secrets.clixml`).
   5. Ejecuta la consulta en Oracle en solo lectura, sin enviar nada.
   6. Compara contra el inventario vigente en SPI sin guardar (`dry-run`).
5. Si la comparación da **0 diferencias**, escribir la clave de Windows y pulsar **Activar sincronización**. Se crea la tarea programada *SPI Silver Inventory Sync* cada 5 min. Si hay diferencias, el instalador pide confirmar.

Otros botones:
- **Sincronizar ahora:** una sincronización real y su resultado.
- **Desactivar:** apaga la tarea.
- **Ver logs:** abre `logs\`.

Al volver a abrir el instalador, los datos se cargan solos. Las claves se dejan vacías para conservar las actuales; para cambiar la de TICS, se escribe la nueva y se vuelve a pulsar **Instalar y probar**.

Sin ventana: `.\run.ps1 -Mode print`, `.\run.ps1 -Mode dry-run` o `.\run.ps1`, una vez que el instalador guardó la configuración.

## Validación antes de dejar el CSV

1. Logística sube el CSV del día en SPI.
2. Inmediatamente después: **Instalar y probar** en el instalador (o `.\run.ps1 -Mode dry-run`).
3. La respuesta debe tener `lots.mismatch_count = 0`. Si no, `lots.mismatches` muestra los lotes que no coinciden: corrige `query.sql` y repite.
4. Repetir 5 días hábiles. Después se puede encender la tarea programada.

## Operación

- **Logs:** `logs\agent-AAAA-MM.log`, una línea JSON por ejecución, con `applied`, `unchanged`, `rejected` o el error.
- **Si SPI rechaza una foto** porque desaparecen muchos productos o falta una bodega: se mantiene la anterior y Logística recibe un aviso. Si el cambio es real, subir el CSV del día lo resuelve y la siguiente sincronización vuelve a aplicarse.
- **Si el agente se detiene:** a los 30 minutos SPI muestra "Sin conexión con Silver" y habilita subir el CSV.
- **Detener:** `Disable-ScheduledTask -TaskName "SPI Silver Inventory Sync"`.
