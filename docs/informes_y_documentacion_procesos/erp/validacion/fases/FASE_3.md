# Registro de fase 3 · Facturación electrónica y SRI (prototipo parcial)

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Versión | `fam-erp` **sin commit**: migración ERP-005, módulo fiscal de la API, pantallas de comprobantes |
| Orden del plan | La Fase 3 entra en producción después del acta de estabilización contable. Este avance es solo de prototipo, en ambiente de pruebas |
| Estado | **Facturas y notas de crédito hasta el XML sin firma.** Firma, envío al SRI, validación XSD oficial, retenciones, guías, liquidaciones, notas de débito y ATS pendientes |

## 1. Qué se construyó y qué no

| Entregable del plan | Estado |
|---|---|
| Secuenciales por establecimiento y punto de emisión | ✅ sin huecos, por tipo de comprobante |
| Clave de acceso | ✅ 49 dígitos, verificador módulo 11 |
| XML según la ficha técnica | ⚠️ Factura y nota de crédito 1.1.0 con validación **interna**. ❌ Validación contra el XSD oficial (no se encontró una fuente oficial descargable en esta sesión; se archiva según el plan §11) |
| Firma XAdES-BES | ❌ Requiere el certificado de firma electrónica de la empresa |
| Servicios SOAP de recepción y autorización | ❌ Requiere la firma y el acceso al ambiente de pruebas del SRI |
| RIDE | ⚠️ Representación impresa con marca "sin validez tributaria". Falta el código de barras de la clave |
| Factura y nota de crédito | ✅ con inmutabilidad y límites de la nota de crédito |
| Retenciones, liquidaciones de compra, guías de remisión, notas de débito | ❌ |
| ATS | ❌ |
| Asientos automáticos de cada comprobante | ✅ en borrador, contabilizados por otra persona (C16) |

## 2. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | Suite de la API: 5 archivos, **53 pruebas** (8 nuevas) | 53/53 PASS, estable en 3 corridas | `evidencias/fase3/OQ-ERP-F3_vitest_api_20261122T152029.json` |
| OQ | Recorrido en navegador: 13 capturas | PASS tras DEV-ERP-005 y DEV-ERP-006 | `evidencias/fase3/OQ-ERP-SRI-*.png` |
| OQ | Verificación en la base: claves, contadores, SHA-256 del XML, asientos que cuadran, ambiente 1 | PASS | `evidencias/fase3/OQ-ERP-DB-003_verificacion_base_20261122T152029.log` |
| OQ | Tipos y compilación | PASS | `evidencias/fase3/OQ-ERP-QA-003_tipos_y_compilacion_20261122T152029.log` |

**Caso de la demostración:**

- **Factura 001-001-000000001:** 12 × 84,75 + (350,00 − 35,00) = 1.332,00 más IVA 15 % de 199,80, total **1.531,80**.
- **Nota de crédito 001-001-000000001:** devolución de 2 kits, 169,50 más IVA de 25,43, total **194,93**.
- Los dos asientos cuadran y aparecen en la cartera del cliente.

## 3. Desviaciones y cambios

- **DEV-ERP-005 (mayor):** después de una compilación nueva, una pestaña abierta fallaba al cargar secciones que ya no existían. Se corrigió con una recarga única y se verificó simulando un despliegue (`evidencias/fase3/DEV-ERP-005_recarga_tras_despliegue_ok.png`).
- **DEV-ERP-006 (menor):** el origen de los asientos de factura y nota de crédito se mostraba como "undefined". Se agregaron las etiquetas y se repitió la captura. En la misma revisión se ajustó el texto de las partidas a favor del cliente para incluir las notas de crédito.
- **CC-ERP-005:** prototipo parcial de la Fase 3. Decisiones pendientes del asesor tributario:
  - el redondeo del IVA (por línea, sumado por tarifa);
  - los códigos de porcentaje del catálogo de IVA;
  - la versión de esquema (1.1.0).
- **Instrumento de prueba:** las funciones que generan cédulas y RUC de prueba se movieron a `helpers.ts`. Importarlas desde otro archivo de pruebas hacía que esas pruebas se ejecutaran dos veces.

## 4. Riesgos

Nuevos R-20 a R-23 (VAL-ERP-03): XML no conforme al XSD vigente, secuenciales, custodia del certificado y redondeo del IVA.

## 5. Pendientes para cerrar la Fase 3

1. Descargar y archivar la ficha técnica vigente y sus XSD; validar cada tipo de comprobante (URS-ERP-SRI-006).
2. Certificado de firma electrónica de la empresa y su custodia (Secret Manager o HSM); firma XAdES-BES (SRI-007).
3. Envío y autorización en el ambiente de pruebas del SRI (SRI-008).
4. Código de barras de la clave en el RIDE (SRI-012).
5. Retenciones, liquidaciones, guías, notas de débito y ATS (SRI-013).
6. Validación del asesor tributario y emisión en paralelo con Oracle.

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| Asesor tributario | | | |
