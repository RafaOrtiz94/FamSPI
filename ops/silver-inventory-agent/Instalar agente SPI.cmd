@echo off
rem Abre el instalador grafico del agente de inventario en vivo (pide permisos de administrador).
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-STA','-WindowStyle','Hidden','-File','\"%~dp0instalador.ps1\"'"
