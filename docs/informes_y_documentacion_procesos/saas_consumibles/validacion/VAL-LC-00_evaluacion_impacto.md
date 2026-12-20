# VAL-LC-00 · Evaluación de impacto GxP y categoría del sistema

| Campo | Valor |
|---|---|
| Sistema | FAM LabControl (SaaS de control de consumibles para clientes) |
| Versión evaluada | Diseño Fase 0 (sin código productivo) |
| Estado del documento | Borrador 0.1 · 21/11/2026 |
| Autor | Área de TI (EITOH) |
| Aprobación | Pendiente: EITOH, propietario del proceso (Sales Manager), Calidad |

## 1. Uso previsto

LabControl permite a los clientes de Famproject (laboratorios clínicos y hospitales):

- llevar el inventario por lote y vencimiento de los reactivos y consumibles que Famproject les entrega;
- registrar su consumo real;
- recibir alertas;
- aprobar pedidos sugeridos que se crean en el SPI de Famproject.

Los datos agregados de consumo alimentan el motor de predicción de Famproject.

**Qué no hace:**

- no procesa datos de pacientes;
- no emite resultados de laboratorio;
- no controla equipos analíticos;
- no libera producto;
- no reemplaza el registro de distribución de Famproject, que sigue en el SPI y el ERP.

## 2. Evaluación de impacto

| Pregunta | Respuesta | Fundamento |
|---|---|---|
| ¿Genera o controla un registro regulado? | **Parcialmente.** Extiende hasta el laboratorio la trazabilidad por lote de dispositivos médicos de diagnóstico in vitro que Famproject distribuye, y es evidencia de control de reactivos para clientes con ISO 15189 | Resolución ARCSA-DE-2026-003-DASP; ISO 15189:2022 §6.6 |
| ¿Puede afectar la seguridad del paciente? | **Indirectamente.** Un quiebre de stock o un reactivo vencido no detectado puede retrasar análisis. No interviene en el resultado clínico | Uso previsto |
| ¿Puede afectar la integridad de datos regulados? | **Sí,** para la trazabilidad por lote (recepción, apertura, vencimiento) y los pedidos que entran al SPI | ADR-001, ADR-002 |
| ¿Trata datos personales? | **Sí, solo de los usuarios** (empleados del cliente). Pacientes: no | LOPDP; acuerdo de tratamiento de datos |

**Clasificación: GxP indirecto, con requisitos de integridad de datos críticos.** Se valida con enfoque basado en riesgo según WHO TRS 1019 Anexo 3, Apéndice 5 y WHO TRS 1033 Anexo 4. El esfuerzo se concentra en los requisitos marcados `Crítica` o `di: true` en [requisitos.yaml](registros/requisitos.yaml).

## 3. Categoría tecnológica

**Software a medida, desarrollado por el Área de TI de Famproject** (equivalente a la categoría 5 de GAMP 5, 2.ª ed., usada solo como referencia de esfuerzo). Corre sobre infraestructura en la nube: Google Cloud Run y Neon PostgreSQL (servicios de plataforma) y servicios de push de Apple, Google y Mozilla.

**Consecuencia:** se exige ciclo de desarrollo documentado, diseño, revisión de código, pruebas unitarias, de integración y de seguridad, e IQ/OQ/PQ (Guía WHO del área de TI, §5.3).

## 4. Estrategia

**Validación prospectiva y concurrente con el desarrollo.** Cada fase del plan de ejecución produce su registro de fase y su evidencia, y actualiza la matriz de trazabilidad. El informe final de validación se arma con lo acumulado (VAL-LC-01 §6).

## 5. Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Propietario del proceso (Sales Manager) | | | |
| Calidad | | | |
