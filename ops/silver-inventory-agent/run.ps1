# Descifra la configuracion (DPAPI) y ejecuta el agente. Lo llama la tarea programada.
#   .\run.ps1               -> sincroniza
#   .\run.ps1 -Mode print   -> solo consulta Oracle y muestra un resumen
#   .\run.ps1 -Mode dry-run -> SPI compara contra la foto vigente sin guardar
param([ValidateSet("sync", "print", "dry-run", "describe")][string]$Mode = "sync")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = Import-Clixml -Path (Join-Path $here "secrets.clixml")

function ConvertTo-Plain([securestring]$secure) {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

# Variables solo para este proceso: desaparecen al terminar.
$env:SPI_SNAPSHOT_URL = $cfg.SpiUrl
$env:SILVER_DB_CONNECT = $cfg.OracleConnect
$env:SILVER_COMPANIA = $cfg.Compania
$env:SILVER_OFICINA = $cfg.Oficina
$env:SILVER_DB_USER = $cfg.Tics.UserName
$env:SILVER_DB_PASSWORD = ConvertTo-Plain $cfg.Tics.Password
$env:ERP_BRIDGE_HMAC = ConvertTo-Plain $cfg.Hmac
if ($cfg.OracleClientDir) { $env:ORACLE_CLIENT_DIR = $cfg.OracleClientDir }

# Node portable que descarga el instalador (carpeta node\); si no existe, el del sistema.
$node = Join-Path $here "node\node.exe"
if (-not (Test-Path $node)) { $node = "node" }
$argsList = @((Join-Path $here "agent.js"))
if ($Mode -ne "sync") { $argsList += "--$Mode" }
& $node @argsList
exit $LASTEXITCODE
