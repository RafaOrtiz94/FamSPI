@echo off
rem Lee la estructura de la vista de existencias por lote de Silver (solo lectura) y abre el resultado.
cd /d "%~dp0"
echo Consultando Silver en solo lectura...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" -Mode describe
if exist "%~dp0logs\diagnostico-silver.json" start notepad "%~dp0logs\diagnostico-silver.json"
pause
