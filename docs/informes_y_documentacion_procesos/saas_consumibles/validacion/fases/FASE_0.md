# Registro de fase 0 · Descubrimiento y diseño

| Campo | Valor |
|---|---|
| Fechas | Inicio 21/11/2026 – en curso |
| Versión | Documentos sin commit en la rama de trabajo del SPI (carpeta `saas_consumibles/`) |
| Peso en el avance | 8 % · **Avance logrado: 1 %** (1 de 8 entregables completos; regla del plan §7) |

## 1. Qué se construyó

| Entregable | Archivo | Estado |
|---|---|---|
| Pilotos (D2) | [acta](../../fase0/acta_seleccion_pilotos.md) · [consulta](../../fase0/scripts/candidatos_piloto.js) | Bloqueado: requiere `gcloud auth login` y la decisión del SM |
| Acuerdo de datos | [borrador](../../fase0/acuerdo_tratamiento_datos_borrador.md) | Bloqueado: Legal |
| Modelo de configuración | [modelo](../../fase0/modelo_configuracion_cliente.md) | Bloqueado: validación con pilotos |
| ADR-001/002/003 | [fase0/](../../fase0/) | Por aprobar (las rutas de ADR-002 ya están aceptadas) |
| Contrato OpenAPI v0 | [yaml](../../fase0/openapi_labcontrol_bridge_v0.yaml) | ✅ Completo |
| Bocetos y guía de usabilidad | [bocetos](../../fase0/bocetos/index.html) | Bloqueado: sesiones con usuarios |
| Línea base de precisión | [documento](../../fase0/linea_base_precision.md) | Bloqueado: pilotos y gcloud |
| Infraestructura | [checklist](../../fase0/checklist_infraestructura.md) | Bloqueado: activación |

Adicionales: borrador LC-001 probado; 9 definiciones de agentes; expediente de validación (VAL-LC-00 a 09).

## 2. Validación realizada en la fase

| Etapa | ID | Requisitos | Resultado | Evidencia |
|---|---|---|---|---|
| Impacto | VAL-LC-00 | – | GxP indirecto con integridad de datos crítica; software a medida | VAL-LC-00 |
| URS | VAL-LC-02 | 33 requisitos (ver URS) | Borrador por aprobar | registros/requisitos.yaml |
| Riesgos | VAL-LC-03 | 18 riesgos | Controles definidos para todos | VAL-LC-03 |
| DQ | DQ-01 a DQ-06 | 31 de 33 con diseño | Revisado por TI; 2 sin diseño, previsto para las Fases 4 y 5 | VAL-LC-05 |
| DQ | DQ-LC-INT-001 | SEC-004, DI-003 | PASS | evidencias/fase0/DQ-LC-INT-001_20261121T110158.log |
| DQ | DQ-LC-UI-001 | UI, PUSH, ORD, INV | 8 capturas; 1 observación corregida (DQ-OBS-001) | evidencias/fase0/DQ-LC-UI-001_*.png |
| OQ preliminar | OQ-LC-SEC-001 | SEC-001, DI-002 | 9/9 PASS (no cuenta para la liberación) | evidencias/fase0/OQ-LC-SEC-001_20261121T110135.log |

## 3. Desviaciones y cambios

- DEV-LC-001 (cerrada): defecto del script de prueba.
- CC-LC-001: corrección del boceto de Inventario.
- CC-LC-002: tecnología y rutas confirmadas.

## 4. Riesgos revisados

Primera versión de VAL-LC-03. R-01 (fuga entre clientes) con evidencia preliminar favorable.

## 5. Pendientes que pasan a la siguiente fase

- Aprobaciones de VAL-LC-00, 01, 02, 03 y de los ADR.
- DQ-LC-UI-002: usabilidad con usuarios.
- Evaluación documental de Google Cloud y Neon (VAL-LC-04) antes de la IQ.
- Repoblar el staging local del SPI (está vacío) para las pruebas de integración.

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Sales Manager | | | |

---

## Cierre técnico condicionado (22/11/2026)

**Decisión del EITOH:** cerrar la Fase 0 en lo que depende del Área de TI, con los pendientes humanos como condiciones trazadas.

**Completado por TI:**

- ADR-001/002/003 con correcciones y enmiendas.
- Contrato OpenAPI v0.2.1.
- Bocetos y guía de usabilidad.
- Modelo de configuración.
- Acuerdo de datos (borrador).
- Checklist de infraestructura.
- Línea base de precisión general y método M1.
- Candidatos a piloto con datos reales de producción y recomendación.
- Expediente de validación VAL-LC-00 a 09.

| # | Condición para el cierre definitivo | Responsable | Estado |
|---|---|---|---|
| C0-1 | Firmar VAL-LC-00, 01, 02 y 03 y aprobar ADR-001 y ADR-003 | EITOH, Sales Manager, Calidad | Pendiente |
| C0-2 | Elegir los pilotos (decisión D2) con el acta ya llena | Sales Manager; firma el GM | Pendiente (TI recomienda HGP Puyo y Fundación Hogar del Ecuador) |
| C0-3 | Revisar y firmar el acuerdo de tratamiento de datos | Legal y los pilotos | Pendiente |
| C0-4 | 4 sesiones de usabilidad con los bocetos (≥ 4/5 tareas sin ayuda) | EITOH y Sales Manager | Pendiente: requiere C0-2 |
| C0-5 | Línea base de precisión por piloto (M1) | EITOH | Pendiente: requiere C0-2 y vincular el business case de cada piloto |
| C0-6 | Propuesta firmada (activa infraestructura y suscripciones) | GM, Sales Manager, FBOH, WCP | Pendiente |

**Avance según la regla del plan:** 1 % de 8 % (solo el contrato OpenAPI cumple su Definition of Done sin depender de una firma). Sube cuando se cumplan las condiciones.
