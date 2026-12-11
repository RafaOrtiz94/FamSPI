@echo off
rem Prueba de egresos de Silver: lee las salidas SA desde el corte y el inventario, SIN enviar nada a SPI.
rem El resultado queda en logs\prueba-egresos-silver.json y se abre al terminar.
cd /d "%~dp0"
if exist "%~dp0logs\prueba-egresos-silver.json" del "%~dp0logs\prueba-egresos-silver.json"
echo Consultando Silver en solo lectura (no se envia nada a SPI)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" -Mode print
if exist "%~dp0logs\prueba-egresos-silver.json" (
  echo.
  echo Listo: se abre logs\prueba-egresos-silver.json. Envialo a TI.
  start notepad "%~dp0logs\prueba-egresos-silver.json"
) else (
  echo.
  echo No se genero el resultado. Revisa los mensajes de arriba y envialos a TI.
)
pause
