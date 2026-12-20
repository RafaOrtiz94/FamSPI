# Revisión de los complementos web de Oracle Silver

**Fecha:** 2026-12-08 · **Fuente:** `FamSPI/Referencias Silver/app_net` (copia local, sin trackear en git)
**Alcance:** lectura del código fuente y la configuración. No se abrieron los `.rar`, el `.exe` portable ni la fuente del web service (no existe); no se ejecutó nada.

## 1. Qué hay

Cuatro aplicaciones ASP.NET WebForms (C#, .NET 4.5–4.7, ~70.000 líneas, 585 MB) conectadas directamente al Oracle de producción de Silver (`192.168.1.76:1521`, servicio `pamnf`).

| App | Funciones | Última modificación | Estado |
|---|---|---|---|
| silverComplementos | Cruce SRI emitidos/recibidos, carga masiva de facturas de compra, XML de retenciones, descarga ATS/RDEP, artículos masivos y edición, toma física, inventario Roche, conciliación bancaria, notas de pedido de importación, ver diario, consultas SQL libres (QueryBuilder) | nov-2024 | Activa |
| silverNPWeb | Pedidos web: notas de pedido y proformas, consulta de artículos, precios por lote, existencias, estadística de ventas, estado de cuenta, PDF de factura y nota de crédito | jul-2026 | Activa |
| silverComplementosValidar | Copia antigua de Complementos (58 archivos difieren) | feb-2022 | Abandonada |
| webservice | `WebServiceSinv.dll`: pedidos, clientes, artículos, crédito. **Sin código fuente** | — | Desconocido |

**La lógica de negocio vive en paquetes PL/SQL** (`pkgeneral`, `pkgcomplementos`: `f_costo_promedio`, `f_articulo_existencia`, `p_grabarasiento`, `p_crear_ats`, `p_retenciones_xml`, `f_consumo_mensual`…), que no están en la carpeta. Para cualquier reemplazo en el ERP hay que pedir su exportación.

Tablas que escriben: `alm_articulos`, `alm_ubicacion`, `alm_tmpdetamovi`, `ven_proforma`, `ven_detaprof`, `ven_precdesc`, `com_tmpcompras`, `cnt_detasiento`, `cnt_retencion`, `cnt_anexoxml`, `cob_detacobro`, `imp_notapedi`, `imp_denotapedi`, `cli_cliente`, `tmp_roche`, `seg_mensaje`.

## 2. Hallazgos de seguridad

| # | Severidad | Hallazgo | Dónde |
|---|---|---|---|
| S1 | Crítica | "Olvidé mi clave" envía la clave **desencriptada** de cualquier cédula/RUC al correo que escriba quien la pide, sin verificar que sea del cliente. Claves con cifrado reversible (`f_encripta`/`f_desencripta`). SMTP sin TLS | `Formularios/Auth/Inicio.aspx.cs`, `controlesusuario/ucOlvidoClave.ascx.cs` |
| S2 | Crítica | Usuario de base `prd` y su clave en texto plano en los tres `web.config` | `*/web.config` |
| S3 | Crítica | ~200 consultas armadas con `string.Format` sobre texto del usuario (búsqueda de artículos, login de clientes, recuperación de clave) → inyección SQL, incluida la lectura de claves de clientes | `silverNPWeb/App_Code/Articulo.cs:137-148`, `Inicio.aspx.cs:124` |
| S4 | Alta | QueryBuilder ejecuta SQL libre en producción; solo lo frena una lista negra de texto (`diccionarioOperaciones.txt`) que se evade fácilmente | `Formularios/Utilidades/QueryBuilder.aspx.cs` |
| S5 | Alta | Credenciales Oracle del usuario en las URL de Oracle Reports (`userid=usuario/clave@sid`); si la descarga falla, se redirige el navegador a esa URL | `silverNPWeb/App_Code/Facturacion.cs:76`, `Formularios/General/Reporte.aspx.cs:31` |
| S6 | Alta | Login arma la cadena de conexión con usuario, clave y "empresa" (Data Source) escritos por el usuario; la cadena con clave queda en la sesión | `App_Code/Usuario.cs:226` |
| S7 | Media | `debug="true"`, `customErrors="Off"`, 13 pantallas muestran `ex.Message`; sin `<authorization>` en web.config | `*/web.config` |
| S8 | Media | Web service sin autenticación y con SQL concatenado; no se puede corregir (sin fuente) | `webservice/` |
| S9 | Media | Archivos "Recibidos" del SRI con RUC reales en `XLSTemporales/` que no se borran; 24 `.pdb`, 162 MB en `bk/`, 211 MB de `.rar` | varias |

## 3. Calidad

- `App_Code` copiado casi idéntico en las tres apps (~55 clases).
- 134 conexiones abiertas a mano y solo 16 transacciones: proformas y asientos de varios pasos pueden quedar a medias.
- `new Guid()` (siempre ceros) en cargas masivas: los archivos de distintos usuarios se pisan.
- Tres versiones de `Oracle.DataAccess`, AjaxControlToolkit, iTextSharp, .NET 4.5 sin soporte.

## 4. Recomendaciones

1. **Inmediato:** rotar la clave de `prd` y la del correo (`CLAVECORREONP`); ignorar `Referencias Silver/` en el git de FamSPI.
2. **Corto plazo:** desactivar la recuperación de clave y el QueryBuilder; `customErrors="On"`, `debug="false"`; quitar el `Response.Redirect(pdf)`.
3. **Si siguen en uso:** parametrizar búsquedas y login; hash en lugar de cifrado reversible; cuenta propia para Oracle Reports.
4. **Para el ERP:** estas apps son el inventario funcional de lo que Silver no cubría (SRI, ATS/RDEP, retenciones XML, pedidos web, inventario Roche, conciliación). Pedir el export de `pkgeneral` y `pkgcomplementos`.
5. **Ninguna integración nueva debe usar estas apps ni el web service.** Ver ADR-004 para el inventario en vivo.
