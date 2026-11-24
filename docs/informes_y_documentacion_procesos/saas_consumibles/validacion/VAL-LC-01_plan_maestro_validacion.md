# VAL-LC-01 · Plan maestro de validación de FAM LabControl

| Campo | Valor |
|---|---|
| Código | VAL-LC-01 |
| Sistema / versión | FAM LabControl · se valida cada versión liberada a producción |
| Estado | Borrador 0.1 · 21/11/2026 |
| Base normativa | WHO TRS 1019 (2019) Anexo 3, Apéndice 5: *Validation of computerized systems* · WHO TRS 1033 (2021) Anexo 4: *Guideline on data integrity* · LOPDP (Ecuador) · ISO 15189:2022 (como contexto del cliente) |
| Guía interna | [docs/validation/Guia_Validacion_Software_WHO.md](../../../validation/Guia_Validacion_Software_WHO.md) (adaptada a validación **prospectiva**) |

## 1. Objetivo

Demostrar con evidencia documentada que LabControl hace lo que dice su uso previsto (VAL-LC-00), de forma confiable y protegiendo la integridad de los datos, y mantener ese estado validado durante su vida útil.

## 2. Alcance

- **Incluye:**
  - aplicación web y PWA;
  - API de LabControl;
  - base de datos;
  - jobs de alertas, push y pronóstico;
  - módulo `labcontrol-bridge` del SPI y eventos `labcontrol.*`;
  - conector del LIS;
  - infraestructura en Google Cloud y Neon.
- **Excluye:** el resto del SPI, que tiene su propia validación retrospectiva en `docs/validation`. Se revalida solo lo que el bridge toque.

## 3. Roles

| Rol | Responsabilidad |
|---|---|
| Propietario del sistema: EITOH | Ejecuta y documenta la validación; mantiene el estado validado |
| Propietario del proceso: Sales Manager | Aprueba la URS y la PQ; acepta el uso en clientes |
| Usuarios clave (pilotos) | Participan en la usabilidad (DQ) y en la PQ |
| Calidad | Revisa y aprueba el plan, los protocolos, las desviaciones y el informe final; autoriza el uso rutinario |
| General Manager | Aprueba el informe final junto con Calidad |
| Agentes de IA (`lc-qa`, `lc-revisor-senior`) | Ejecutan pruebas automatizadas y revisiones bajo supervisión del EITOH. **No firman ni aprueban** |

> Las herramientas de IA son herramientas de desarrollo. Toda salida (código, pruebas, documentos) la revisa y aprueba una persona antes de entrar a la línea base. La evidencia de ejecución viene de herramientas deterministas (pruebas automatizadas, registros, capturas), no de la IA.

## 4. Enfoque por etapas y su relación con las fases del plan de ejecución

| Etapa | Qué demuestra | Fase del plan | Documento |
|---|---|---|---|
| Requisitos (URS) | Requisitos completos, aprobados y verificables | 0 (y se actualiza en cada fase con control de cambios) | VAL-LC-02 (generado desde `registros/requisitos.yaml`) |
| Análisis de riesgos | Riesgos identificados y controlados; criticidad justificada | 0 y revisión en cada fase | VAL-LC-03 |
| Evaluación de proveedores | Los servicios de terceros son adecuados | 0 (y al cambiar de proveedor) | VAL-LC-04 |
| DQ: cualificación de diseño | El diseño cubre cada requisito | 0 (arquitectura y UI) + diseño de cada módulo antes de programarlo | VAL-LC-05 |
| IQ: cualificación de instalación | Infraestructura y despliegue instalados según la especificación | 1 (staging y producción) y cada cambio de infraestructura | VAL-LC-06 |
| OQ: cualificación de operación | Cada función opera según el requisito, también ante entradas erróneas | Al cierre de las Fases 1 a 6, por módulo | VAL-LC-07 |
| PQ: cualificación de desempeño | Funciona en el proceso real con usuarios capacitados | Pilotos desde la Fase 2 hasta la Fase 6 | VAL-LC-08 |
| Informe final | Resultado, desviaciones y liberación | Cierre de la Fase 6 | VAL-LC-09 |

Cada fase produce además un **registro de fase** (`fases/FASE_N.md`) con lo construido, la evidencia generada (hash SHA-256), las desviaciones y los cambios.

## 5. Criterios de aceptación

1. El 100 % de los requisitos `Crítica` tienen al menos una verificación formal en estado `pasa`, con evidencia.
2. El 100 % de los requisitos `Mayor` tienen verificación `pasa`, o una desviación aceptada por Calidad con control compensatorio.
3. **Ninguna desviación crítica abierta.**
4. **Evidencia:**
   - cada archivo de evidencia citado existe y su SHA-256 coincide con el manifiesto;
   - el generador del paquete **falla** si falta una evidencia citada (regla de no fabricación).
5. La prueba de fuga entre tenants (OQ-LC-SEC-001) pasa en la versión liberada y en cada despliegue posterior.
6. **Aprobaciones:** la URS, el plan y el informe final están aprobados por las personas de §3.

**Ejecución preliminar:** es una prueba ejecutada sobre un borrador, antes de la línea base del código. Sirve para el diseño, pero **no cuenta** para el criterio 1. Se marca `preliminar_pasa`.

## 6. Documentación acumulativa y documento final

- **Fuente de verdad:** los `.md` y `registros/requisitos.yaml` en el repositorio, con historial en git.
- `scripts/generar_paquete.py`:
  1. genera VAL-LC-02 (URS) y `registros/RTM.md` desde `requisitos.yaml`;
  2. calcula el manifiesto SHA-256 de `evidencias/`;
  3. verifica que toda evidencia citada exista;
  4. arma `entregables/VAL-LC_Paquete_Validacion_vX.Y.docx` con portada, control documental, índice y todos los documentos en orden.
- El paquete se regenera al cerrar cada fase. Mientras el proyecto no termina, la portada lleva **BORRADOR · EN EJECUCIÓN** y el porcentaje de requisitos verificados.

## 7. Gestión de desviaciones

Todo resultado distinto del esperado se registra en `registros/desviaciones.md`, sin modificar el resultado original. Cada desviación tiene:

- código `DEV-LC-NNN`;
- descripción y clasificación (crítica, mayor o menor);
- causa raíz, corrección y verificación;
- cierre aprobado por el EITOH (y por Calidad si es crítica o mayor).

## 8. Control de cambios

Todo cambio a un requisito, al diseño aprobado o a un sistema ya validado se registra en `registros/control_cambios.md`, con:

- código `CC-LC-NNN`;
- impacto en los requisitos y en la revalidación necesaria;
- aprobación.

Los cambios de código siguen además el ciclo del plan de ejecución (§3.3): PR, revisión, pruebas y staging.

## 9. Integridad de datos (ALCOA+)

| Principio | Cómo se cumple en LabControl | Requisito |
|---|---|---|
| Atribuible | Usuario autenticado y `tenant_id` en cada registro y en la auditoría | SEC-002, SEC-003, DI-002 |
| Legible | UI en lenguaje del laboratorio; exportación CSV o Excel | UI-001 |
| Contemporáneo | Hora del servidor con zona horaria; escaneo sin conexión con hora del dispositivo y hora de sincronización | DI-004, PWA-001 |
| Original | Movimientos inmutables; reversas en lugar de ediciones | DI-001 |
| Exacto | Conciliación exacta; validación del lote y vencimiento escaneados contra el despacho | INV-003, INV-004 |
| Completo | Auditoría sin borrado; idempotencia sin duplicados ni pérdidas; conciliación nocturna con el SPI | DI-002, DI-003, INT-001 |
| Consistente | El SPI como fuente de verdad comercial; un solo método de medición | ORD-002, PRED-002 |
| Perdurable | Respaldos diarios y restauración probada | CONT-001 |
| Disponible | Exportación por el cliente; retención según el acuerdo | Acuerdo de datos §6 |

## 10. Mantenimiento del estado validado

Después de la liberación:

- prueba de fuga en cada despliegue;
- restauración mensual;
- revisión de accesos cada trimestre;
- medición mensual de precisión;
- revisión periódica anual del sistema;
- control de cambios con análisis de revalidación.

## 11. Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Propietario del proceso (Sales Manager) | | | |
| Calidad | | | |
| General Manager | | | |
