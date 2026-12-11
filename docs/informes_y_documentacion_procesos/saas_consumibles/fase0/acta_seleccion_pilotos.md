# Acta de selección de clientes piloto (decisión D2)

- **Firma:** Sales Manager (responsable) y General Manager (aprueba). Consultados: EITOH, Jefe de Servicio Técnico.
- **Estado:** candidatos identificados con datos de producción (consulta de solo lectura del 22/11/2026). Pendiente: decisión del Sales Manager y firma del GM.

## Criterios

| # | Criterio | Por qué | Cómo se verifica |
|---|---|---|---|
| C1 | **1 cliente público y 1 privado** | Probar los dos tipos de proceso | `purchase_type` del expediente |
| C2 | Expediente **registrado** con vigencia de **al menos 9 meses más** | Que alcance a medir la precisión a 6 meses | `contract_end` |
| C3 | **Despachos con lote** en el SPI en los últimos 3 meses | La recepción automática necesita lote y vencimiento | `consumable_dispatch_lines.lot` |
| C4 | Recepciones por QR **respondidas** | Señal de que el cliente ya colabora con el registro | `consumable_dispatch_receipts.status <> 'pending'` |
| C5 | Business case con **predicción** del motor | Comparar el motor actual con el consumo real | `business_case_id` no nulo |
| C6 | LIS que **exporte un archivo diario** (deseable en al menos uno) | Fase 4 | Pregunta a Servicio Técnico |
| C7 | Jefe de laboratorio **dispuesto** a 4 sesiones y uso semanal | La adopción manda | Conversación del Sales Manager |
| C8 | **No** hay conflicto comercial ni contractual abierto | Evitar que el piloto se use en una negociación | Sales Manager |
| C9 | Revisión legal favorable (cliente público) | Contratación pública | Legal |

## Candidatos (datos de Neon producción, 22/11/2026, solo lectura)

Expedientes de Control de Consumibles **registrados**, con el cliente que propone la corrección CC-LC-008 (el mapeo está pendiente de confirmar).

| Cliente propuesto (client_requests) | Expediente(s) | Líneas de despacho | Con lote | Tipo real |
|---|---|---|---|---|
| HOSPITAL GENERAL PUYO (1463) | HGP Inmunoquímica 2026 · HGP Hematología 2025 | 174 + 0 | 0 | Público (MSP); en el SPI figura como "privado" |
| HOSPITAL PROVINCIAL ALFREDO NOBOA MONTENEGRO (858) | HANM Química e Inmunología 2026 | 139 | 0 | Público (MSP) |
| HOSPITAL JOSE MARIA VELASCO IBARRA DE TENA (757) | HJMVI Inmunoquímica 2026 · HJMVI Gasometrías 2026 | 130 + 16 | 0 | Público (MSP) |
| FUNDACION HOGAR DEL ECUADOR (1471) | Química 16_07_2026 | 53 | 0 | Privado |
| HOSPITAL GENERAL PROVINCIAL LUIS G. DAVILA (1458) | Inmuno 2026 | 28 | 0 | Público (MSP) |
| LABORATORIOS OCHOA & OCHOA (3353) · *confirmar* | Ochoa Latacunga Hematología 2025 | 10 | 0 | Privado |
| LABSER LABORATORIO SER (3682) | Hematología Loja 17_07_2026 | 2 | 0 | Privado |

**Lectura frente a los criterios:**

- **C3 (despachos con lote):** ninguno lo cumple; ningún despacho del SPI tiene lote. Se compensa con CC-LC-009: el lote se registra al recibir y Logística empieza a cargarlo al despachar.
- **C4 (recepciones por QR respondidas):** ninguno lo cumple; solo existe un acta en todo el SPI. No se considera eliminatorio: LabControl reemplaza ese canal.
- **C2 (vigencia):** ningún expediente tiene `contract_start` ni `contract_end` cargados (verificado). Debe confirmarlas el Sales Manager.
- **C5 (predicción del motor):** ningún expediente está vinculado a un business case (`business_case_id` vacío en los 9, verificado). La comparación con el motor actual exige vincular el business case de cada piloto, o medir contra la predicción del business case por separado.
- **Recomendación del Área de TI:**
  - Público: **Hospital General Puyo**, que tiene el mayor volumen de despachos (174 líneas) y dos procesos.
  - Privado: **Fundación Hogar del Ecuador**, el privado con más despachos (53 líneas).
  - Alternativa pública: HJMVI (Tena), con dos procesos sobre equipos distintos, lo que sirve para probar URS-LC-CFG-003.

**Hallazgos de calidad de datos que no bloquean, pero conviene corregir:**

- Clientes duplicados por la importación de cartera del 30/07/2026: 3779 duplica a 1471 y 3801 duplica a 858. Tienen el mismo `external_id` y un RUC sin el cero inicial.
- Hospitales públicos registrados con sector "privado".

## Decisión

| | Cliente público | Cliente privado |
|---|---|---|
| Cliente elegido | | |
| Usuario clave (cargo) | | |
| LIS | | |
| Fecha de inicio del piloto | | |

**Firmas**

| Cargo | Nombre | Firma | Fecha |
|---|---|---|---|
| Sales Manager | | | |
| General Manager | | | |
