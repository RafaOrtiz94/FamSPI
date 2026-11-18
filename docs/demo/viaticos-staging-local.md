# Demostracion local del flujo de viaticos

Ambiente: `http://localhost:3101` — debe mostrar la insignia **STAGING LOCAL**.

Todas las cuentas ingresan desde **Acceso pasantes**. La clave es el secreto
`STAGING_TEST_USERS_PASSWORD`; no se guarda en este documento.

## Orden recomendado

1. `prueba.comercial`: abrir **Mis viaticos**, noviembre de 2026. Mostrar los
   expedientes desde Ibarra (en preparacion) hasta Santo Domingo (cerrado), las
   facturas, RUC/razon social, categoria y forma de gasto.
2. `prueba.jefe_comercial`: abrir **Mis viaticos y aprobaciones**. Mostrar la
   tarjeta **Pendiente tu aprobacion** de Latacunga.
3. `prueba.talento_humano`: abrir **Cola de revision — Talento**, expandir
   **Prueba comercial** y mostrar Ambato (segmento sin tarjeta).
4. `prueba.financiero`: abrir **Cola de revision — Finanzas**, expandir
   **Prueba comercial** y mostrar que puede revisar el hijo con tarjeta, pero no
   dispone de la accion de pago.
5. `prueba.jefe_financiero`: expandir **Prueba comercial** y mostrar Riobamba:
   el hijo sin tarjeta aprobado por Talento aparece inmediatamente como
   **Devolucion sin tarjeta** como parte del pago mensual, aunque el hijo con
   tarjeta continue pendiente. La accion **Pagar mes completo** incluye todas
   las salidas aprobadas de ese colaborador durante el mes y no permite pagos
   individuales. Este rol tambien administra el valor por kilometro.

## Expedientes persistentes

| Demo | Ciudad | Estado preparado |
|---|---|---|
| DEMO-01 | Ibarra | Colaborador completa facturas |
| DEMO-02 | Latacunga | Revision del jefe inmediato |
| DEMO-03 | Ambato | Revision paralela Talento/Finanzas |
| DEMO-04 | Riobamba | Talento aprobado, Finanzas pendiente |
| DEMO-05 | Puyo | Aprobado y listo para pago; incluye kilometraje |
| DEMO-06 | Tena | Pagado, comprobante pendiente |
| DEMO-07 | Santo Domingo | Expediente cerrado |

Tambien se dejaron expedientes historicos para navegar y filtrar varios meses:

| Mes | Expedientes | Ciudades y etapas |
|---|---:|---|
| Agosto 2026 | 3 | Esmeraldas cerrado; Otavalo pagado; Tulcán en revisión mixta |
| Septiembre 2026 | 3 | Puyo listo para pago; Cuenca pendiente de Finanzas; Azogues en revisión mixta |
| Octubre 2026 | 3 | Manta revision mixta; Loja jefe inmediato; Guayaquil en preparacion |
| Noviembre 2026 | 12 | Recorrido completo y expedientes específicos por rol |

Las bandejas de Talento Humano y Finanzas cargan ocho meses y presentan una
navegacion visual por mes. Dentro del mes seleccionado, los expedientes se
agrupan por colaborador. Los datos incluyen `Prueba comercial`,
`Prueba acp comercial` y `Prueba ing servicio` para mostrar esa jerarquia.

Tambien existe una salida de teletrabajo del 10 de noviembre sin expediente,
para demostrar la regla de que teletrabajo no genera viatico.

### Procesamiento en vivo con TXT

Con `prueba.comercial`, seleccionar **Septiembre de 2026** y abrir el expediente
**Gira nacional demo TXT**. Está marcado como **PROCESAR EN VIVO - TXT
SEPTIEMBRE 2026**, cubre del 1 al 30 de septiembre y se deja deliberadamente
sin facturas. Desde su wizard se carga el archivo entregado para la presentación:

`C:\Users\Departamento de TI\.codex\attachments\f76f91b6-3b14-49b2-aee0-9415da1c80c0\Pasted text.txt`

Después de cargarlo se demuestra la lectura del RUC y razón social del proveedor,
la organización automática por fecha y la clasificación del tipo de gasto. No
ejecutar el seed nuevamente después de esta carga, porque restablecería el caso
en vivo a cero facturas.

### Expedientes nuevos por rol

| Rol demostrador | Ciudad | Accion preparada |
|---|---|---|
| `prueba.comercial` | Cayambe | Completar y revisar el expediente |
| `prueba.jefe_comercial` | Machachi | Aprobar la salida operacional |
| `prueba.talento_humano` | Baños | Aprobar el hijo sin tarjeta |
| `prueba.financiero` | Salcedo | Aprobar el hijo con tarjeta, sin permiso de pago |
| `prueba.jefe_financiero` | Quevedo | Incluir el hijo sin tarjeta en el pago mensual |

## Regenerar los datos

El script es idempotente y solo reemplaza registros con la marca
`[DEMO-VIATICOS]`. Debe ejecutarse con `STAGING_DATABASE_URL` apuntando a
`localhost:5544/famspi_staging`; tiene un bloqueo explicito contra otros destinos:

```powershell
cd backend
$dbPass = (Get-Content "$env:LOCALAPPDATA\FamSPI-staging\db_password.txt" -Raw).Trim()
$encoded = [uri]::EscapeDataString($dbPass)
$env:STAGING_DATABASE_URL = "postgresql://famspi_staging:$encoded@localhost:5544/famspi_staging"
node scripts/staging/seed_viaticos_demo.js
```

## Verificacion automatizada

```powershell
cd spi_front
$env:STAGING_TEST_PASSWORD = gcloud secrets versions access latest `
  --secret=STAGING_TEST_USERS_PASSWORD --project=famspi-sbox
npx playwright test e2e/viaticos-demo-presentation.spec.js --reporter=line
```
