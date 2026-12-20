# Instalador grafico del agente de inventario en vivo (Oracle Silver -> SPI). ADR-004 en docs/integraciones/silver.
# Se abre con doble clic en "Instalar agente SPI.cmd". Un boton verifica, instala y prueba todo; la sincronizacion
# automatica se activa aparte, cuando la comparacion con el CSV del dia sale bien.
# Las credenciales se guardan cifradas con DPAPI (secrets.clixml): solo este usuario de Windows, en este equipo, las lee.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$secretsPath = Join-Path $here "secrets.clixml"
$TaskName = "SPI Silver Inventory Sync"
$NodeVersion = "v22.12.0"
$DefaultSpiUrl = "https://spi-backend-983537733948.us-central1.run.app/internal/erp/v1/product-inventory/snapshot"

# ---------- utilidades ----------
function Wait-Ui { [System.Windows.Forms.Application]::DoEvents() }

function Get-NodeExe {
  $local = Join-Path $here "node\node.exe"
  if (Test-Path $local) { return $local }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) {
    $major = [int]((& $cmd.Source -v).TrimStart("v").Split(".")[0])
    if ($major -ge 18) { return $cmd.Source }
  }
  return $null
}

function Install-PortableNode {
  $name = "node-$NodeVersion-win-x64"
  $zip = Join-Path $env:TEMP "$name.zip"
  $tmp = Join-Path $env:TEMP "spi-node-$([guid]::NewGuid())"
  Invoke-WebRequest "https://nodejs.org/dist/$NodeVersion/$name.zip" -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath $tmp -Force
  Move-Item (Join-Path $tmp $name) (Join-Path $here "node")
  Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# Ejecuta un proceso sin congelar la ventana y devuelve codigo, salida y errores.
function Invoke-Proc([string]$file, [string[]]$arguments, [hashtable]$envVars = @{}) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $file
  $psi.Arguments = ($arguments | ForEach-Object { if ($_ -match "\s") { '"' + $_ + '"' } else { $_ } }) -join " "
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $here
  foreach ($k in $envVars.Keys) { $psi.EnvironmentVariables[$k] = $envVars[$k] }
  $p = [System.Diagnostics.Process]::Start($psi)
  $out = $p.StandardOutput.ReadToEndAsync()
  $err = $p.StandardError.ReadToEndAsync()
  $sw = [Diagnostics.Stopwatch]::StartNew(); $shown = -1
  while (-not $p.HasExited) {
    Wait-Ui; Start-Sleep -Milliseconds 100
    # Muestra el tiempo transcurrido en el paso en curso para que no parezca congelado.
    $secs = [int]$sw.Elapsed.TotalSeconds
    if ($script:progressStep -and $secs -ne $shown) {
      $shown = $secs
      Set-Step $script:progressStep "En curso" ("{0} ({1}:{2:00})" -f $script:progressText, [int][math]::Floor($secs / 60), ($secs % 60))
    }
  }
  $p.WaitForExit()
  $script:progressStep = $null
  [pscustomobject]@{ Code = $p.ExitCode; Out = $out.Result; Err = $err.Result }
}

# Ultima linea de log JSON del agente ({"at":...}).
function Get-AgentLog([string]$text) {
  # El agente escribe varias lineas (inventario y despues egresos): vale un error si lo hay; si no, la del inventario (trae "rows").
  $lines = @(($text -split "`r?`n") | Where-Object { $_ -like '{"at"*' })
  $line = ($lines | Where-Object { $_ -like '*"level":"error"*' } | Select-Object -Last 1)
  if (-not $line) { $line = ($lines | Where-Object { $_ -like '*"rows":*' } | Select-Object -Last 1) }
  if (-not $line) { $line = $lines | Select-Object -Last 1 }
  if ($line) { return $line | ConvertFrom-Json }
  return $null
}

function Invoke-Agent([string]$mode) {
  $procArgs = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $here "run.ps1"))
  if ($mode) { $procArgs += @("-Mode", $mode) }
  $r = Invoke-Proc "powershell.exe" $procArgs
  [pscustomobject]@{ Code = $r.Code; Log = (Get-AgentLog $r.Out); Raw = ($r.Out + $r.Err).Trim() }
}

function Test-Tcp([string]$hostName, [int]$port) {
  $client = New-Object Net.Sockets.TcpClient
  try {
    $ar = $client.BeginConnect($hostName, $port, $null, $null)
    for ($i = 0; $i -lt 40 -and -not $ar.IsCompleted; $i++) { Wait-Ui; Start-Sleep -Milliseconds 100 }
    return $ar.IsCompleted -and $client.Connected
  } catch { return $false } finally { $client.Close() }
}

# ---------- ventana ----------
$blue = [System.Drawing.Color]::FromArgb(37, 99, 235)
$sky = [System.Drawing.Color]::FromArgb(240, 249, 255)
$slate = [System.Drawing.Color]::FromArgb(71, 85, 105)
$font = New-Object System.Drawing.Font("Segoe UI", 9.5)

$form = New-Object System.Windows.Forms.Form
$form.Text = "Agente de inventario en vivo · Silver → SPI"
$form.Size = New-Object System.Drawing.Size(820, 860)
$form.StartPosition = "CenterScreen"
$form.BackColor = [System.Drawing.Color]::White
$form.Font = $font
$form.FormBorderStyle = "FixedSingle"
$form.MaximizeBox = $false

$header = New-Object System.Windows.Forms.Panel
$header.SetBounds(0, 0, 820, 74)
$header.BackColor = $sky
$title = New-Object System.Windows.Forms.Label
$title.Text = "Inventario en vivo para SPI"
$title.Font = New-Object System.Drawing.Font("Segoe UI Semibold", 15)
$title.ForeColor = [System.Drawing.Color]::FromArgb(15, 23, 42)
$title.SetBounds(20, 10, 760, 30)
$subtitle = New-Object System.Windows.Forms.Label
$subtitle.Text = "Lee las existencias de Oracle Silver y las envía a SPI cada pocos minutos. Complete los datos y pulse ""Instalar y probar""."
$subtitle.ForeColor = $slate
$subtitle.SetBounds(20, 42, 780, 22)
$header.Controls.AddRange(@($title, $subtitle))
$form.Controls.Add($header)

function New-Field([System.Windows.Forms.Control]$parent, [string]$label, [int]$y, [string]$value = "", [switch]$secret, [string]$hint = "") {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $label
  $l.SetBounds(14, $y + 3, 190, 22)
  $t = New-Object System.Windows.Forms.TextBox
  $t.SetBounds(210, $y, 330, 24)
  $t.Text = $value
  if ($secret) { $t.UseSystemPasswordChar = $true }
  $parent.Controls.AddRange(@($l, $t))
  if ($hint) {
    $h = New-Object System.Windows.Forms.Label
    $h.Text = $hint
    $h.ForeColor = $slate
    $h.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
    $h.SetBounds(548, $y + 3, 220, 22)
    $parent.Controls.Add($h)
  }
  return $t
}

$grpConn = New-Object System.Windows.Forms.GroupBox
$grpConn.Text = "Conexiones"
$grpConn.SetBounds(16, 84, 772, 200)
$txtSpi = New-Field $grpConn "URL de SPI" 26 $DefaultSpiUrl
$txtSpi.Width = 548
$txtOracle = New-Field $grpConn "Oracle (servidor:puerto/servicio)" 60 "192.168.0.14:1521/famp"
$txtCompania = New-Field $grpConn "Compañía en Silver" 94 "FAMP"
$txtOficina = New-Field $grpConn "Oficina" 128 "" -hint "Opcional: vacío = todas"
$txtClient = New-Field $grpConn "Oracle Instant Client" 162 "" -hint "Vacío = el incluido (19c)"
$form.Controls.Add($grpConn)

$grpCred = New-Object System.Windows.Forms.GroupBox
$grpCred.Text = "Credenciales (se guardan cifradas solo en este equipo)"
$grpCred.SetBounds(16, 292, 772, 166)
$txtUser = New-Field $grpCred "Usuario de TICS en Oracle" 26
$txtPass = New-Field $grpCred "Clave de TICS" 60 -secret
$txtHmac = New-Field $grpCred "Secreto HMAC de SPI" 94 -secret -hint "ERP_BRIDGE_HMAC"
$txtWin = New-Field $grpCred "Clave de Windows" 128 -secret -hint "De $env:USERNAME, para la tarea"
$form.Controls.Add($grpCred)

$note = New-Object System.Windows.Forms.Label
$note.ForeColor = $slate
$note.SetBounds(16, 462, 772, 20)
$form.Controls.Add($note)

function New-Button([string]$text, [int]$x, [int]$w, [switch]$primary) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $text
  $b.SetBounds($x, 486, $w, 38)
  $b.FlatStyle = "Flat"
  if ($primary) {
    $b.BackColor = $blue; $b.ForeColor = [System.Drawing.Color]::White
    $b.FlatAppearance.BorderSize = 0
    $b.Font = New-Object System.Drawing.Font("Segoe UI Semibold", 10)
  } else {
    $b.BackColor = [System.Drawing.Color]::White
    $b.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(203, 213, 225)
  }
  $form.Controls.Add($b)
  return $b
}
$btnInstall = New-Button "Instalar y probar" 16 190 -primary
$btnActivate = New-Button "Activar sincronización" 214 170
$btnSync = New-Button "Sincronizar ahora" 392 140
$btnDisable = New-Button "Desactivar" 540 110
$btnLogs = New-Button "Ver logs" 658 130
$btnActivate.Enabled = $false

$list = New-Object System.Windows.Forms.ListView
$list.View = "Details"
$list.FullRowSelect = $true
$list.HeaderStyle = "Nonclickable"
$list.SetBounds(16, 534, 772, 196)
[void]$list.Columns.Add("Paso", 210)
[void]$list.Columns.Add("Estado", 90)
[void]$list.Columns.Add("Detalle", 450)
$steps = [ordered]@{
  node = "Node.js"; oracleNet = "Red hacia Oracle"; spiNet = "Conexión con SPI"; deps = "Dependencias (oracledb)"
  secrets = "Credenciales cifradas"; query = "Consulta en Oracle"; compare = "Comparación con SPI"; task = "Sincronización automática"
}
$items = @{}
foreach ($k in $steps.Keys) {
  $it = New-Object System.Windows.Forms.ListViewItem($steps[$k])
  [void]$it.SubItems.Add("—"); [void]$it.SubItems.Add("")
  [void]$list.Items.Add($it)
  $items[$k] = $it
}
$form.Controls.Add($list)

$logBox = New-Object System.Windows.Forms.TextBox
$logBox.Multiline = $true
$logBox.ReadOnly = $true
$logBox.ScrollBars = "Vertical"
$logBox.BackColor = [System.Drawing.Color]::FromArgb(248, 250, 252)
$logBox.Font = New-Object System.Drawing.Font("Consolas", 8.5)
$logBox.SetBounds(16, 738, 772, 74)
$form.Controls.Add($logBox)

function Write-UiLog([string]$text) { $logBox.AppendText("[$(Get-Date -Format HH:mm:ss)] $text`r`n"); Wait-Ui }

function Set-Step([string]$key, [string]$state, [string]$detail = "") {
  $colors = @{ "OK" = [System.Drawing.Color]::FromArgb(4, 120, 87); "Error" = [System.Drawing.Color]::FromArgb(190, 18, 60)
               "Revisar" = [System.Drawing.Color]::FromArgb(180, 83, 9); "En curso" = $blue; "—" = $slate }
  $it = $items[$key]
  $it.UseItemStyleForSubItems = $false
  $it.SubItems[1].Text = $state
  $it.SubItems[1].ForeColor = $colors[$state]
  $it.SubItems[2].Text = $detail
  Wait-Ui
}

function Update-TaskStep {
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($task) {
    $info = Get-ScheduledTaskInfo -TaskName $TaskName
    $state = if ($task.State -eq "Disabled") { "Revisar" } else { "OK" }
    $label = if ($task.State -eq "Disabled") { "Desactivada" } else { "Activa" }
    $last = if ($info.LastRunTime -and $info.LastRunTime.Year -gt 2000) { "última ejecución $($info.LastRunTime.ToString('dd/MM HH:mm')), resultado $($info.LastTaskResult)" } else { "aún no se ejecuta" }
    Set-Step "task" $state "$label · $last"
  } else { Set-Step "task" "—" "No instalada" }
}

# ---------- configuracion guardada ----------
$saved = $null
if (Test-Path $secretsPath) {
  try {
    $saved = Import-Clixml $secretsPath
    $txtSpi.Text = $saved.SpiUrl; $txtOracle.Text = $saved.OracleConnect; $txtCompania.Text = $saved.Compania
    $txtOficina.Text = $saved.Oficina; $txtClient.Text = $saved.OracleClientDir; $txtUser.Text = $saved.Tics.UserName
    $note.Text = "Ya hay una configuración guardada. Deje las claves vacías para conservar las actuales."
  } catch { $note.Text = "La configuración guardada no se pudo leer (¿otro usuario de Windows?). Vuelva a ingresar los datos." }
} else { $note.Text = "Primera instalación: complete todos los campos obligatorios." }

function Save-Config {
  $missing = @()
  foreach ($pair in @(@($txtSpi, "URL de SPI"), @($txtOracle, "Oracle"), @($txtCompania, "Compañía"), @($txtUser, "Usuario de TICS"))) {
    if (-not $pair[0].Text.Trim()) { $missing += $pair[1] }
  }
  $sameUser = $saved -and $saved.Tics.UserName -eq $txtUser.Text.Trim()
  if (-not $txtPass.Text -and -not $sameUser) { $missing += "Clave de TICS" }
  if (-not $txtHmac.Text -and -not $saved) { $missing += "Secreto HMAC" }
  if ($missing.Count) { throw "Faltan datos: $($missing -join ', ')" }
  if ($txtOracle.Text.Trim() -notmatch "^[^:/\s]+(:\d+)?/\S+$") { throw "Oracle debe tener la forma servidor:puerto/servicio" }

  $tics = if ($txtPass.Text) {
    New-Object System.Management.Automation.PSCredential($txtUser.Text.Trim(), (ConvertTo-SecureString $txtPass.Text -AsPlainText -Force))
  } else { $saved.Tics }
  $hmac = if ($txtHmac.Text) { ConvertTo-SecureString $txtHmac.Text -AsPlainText -Force } else { $saved.Hmac }
  $config = [pscustomobject]@{
    SpiUrl = $txtSpi.Text.Trim(); OracleConnect = $txtOracle.Text.Trim(); Compania = $txtCompania.Text.Trim()
    Oficina = $txtOficina.Text.Trim(); OracleClientDir = $txtClient.Text.Trim(); Tics = $tics; Hmac = $hmac
  }
  $config | Export-Clixml -Path $secretsPath
  $script:saved = $config
  $txtPass.Text = ""; $txtHmac.Text = ""
  $note.Text = "Configuración guardada. Deje las claves vacías para conservar las actuales."
}

# ---------- flujo principal ----------
$script:lastCompare = $null

function Start-InstallAndTest {
  foreach ($k in $steps.Keys) { if ($k -ne "task") { Set-Step $k "—" "" } }
  $btnInstall.Enabled = $false; $btnActivate.Enabled = $false
  try {
    # 1. Node.js (si falta, se descarga una copia portable dentro de esta carpeta)
    Set-Step "node" "En curso" "Buscando Node.js…"
    $node = Get-NodeExe
    if (-not $node) {
      Set-Step "node" "En curso" "Descargando Node.js $NodeVersion (unos 30 MB)…"
      Write-UiLog "Descargando Node.js portable desde nodejs.org"
      Install-PortableNode
      $node = Get-NodeExe
    }
    if (-not $node) { throw "No se pudo obtener Node.js" }
    Set-Step "node" "OK" "$((& $node -v)) · $node"

    # 2. Red hacia Oracle
    $m = [regex]::Match($txtOracle.Text.Trim(), "^([^:/\s]+)(?::(\d+))?/")
    $oHost = $m.Groups[1].Value; $oPort = if ($m.Groups[2].Success) { [int]$m.Groups[2].Value } else { 1521 }
    Set-Step "oracleNet" "En curso" "Probando $oHost`:$oPort…"
    if (-not (Test-Tcp $oHost $oPort)) { Set-Step "oracleNet" "Error" "No responde $oHost`:$oPort desde este equipo"; throw "Sin red hacia Oracle" }
    Set-Step "oracleNet" "OK" "$oHost`:$oPort responde"

    # 3. SPI (salida HTTPS)
    $health = ([Uri]$txtSpi.Text.Trim()).GetLeftPart([UriPartial]::Authority) + "/health"
    Set-Step "spiNet" "En curso" $health
    try { $r = Invoke-WebRequest $health -UseBasicParsing -TimeoutSec 15 } catch { Set-Step "spiNet" "Error" "No se pudo abrir $health"; throw "Sin conexión con SPI: $($_.Exception.Message)" }
    Set-Step "spiNet" "OK" "SPI responde ($($r.StatusCode))"

    # 4. Dependencias
    if (Test-Path (Join-Path $here "node_modules\oracledb")) {
      Set-Step "deps" "OK" "Ya instaladas"
    } else {
      Set-Step "deps" "En curso" "npm install…"
      $nodeDir = Split-Path $node
      $npm = Invoke-Proc (Join-Path $nodeDir "npm.cmd") @("install", "--omit=dev", "--no-fund", "--no-audit") @{ PATH = "$nodeDir;$env:PATH" }
      if ($npm.Code -ne 0) { Write-UiLog $npm.Err; Set-Step "deps" "Error" "npm install falló (ver registro)"; throw "No se instalaron las dependencias" }
      Set-Step "deps" "OK" "oracledb instalado"
    }

    # 5. Credenciales cifradas
    Set-Step "secrets" "En curso" ""
    Save-Config
    Set-Step "secrets" "OK" "Guardadas con DPAPI para $env:USERNAME en $env:COMPUTERNAME"

    # 6. Consulta en Oracle (no envia nada)
    $script:progressStep = "query"; $script:progressText = "Consultando Silver en solo lectura (puede tardar varios minutos)"
    $q = Invoke-Agent "print"
    if ($q.Code -ne 0 -or -not $q.Log -or $q.Log.level -eq "error") {
      $msg = if ($q.Log) { $q.Log.message } else { $q.Raw }
      Write-UiLog $q.Raw; Set-Step "query" "Error" $msg; throw "La consulta a Oracle falló"
    }
    if ([int]$q.Log.rows -eq 0) { Set-Step "query" "Error" "La consulta no devolvió filas"; throw "Consulta vacía" }
    $cl = $q.Log.control_lotes
    $secsQ = [math]::Round([double]$q.Log.query_ms / 1000)
    Set-Step "query" "OK" "$($q.Log.rows) lotes de $($q.Log.products) productos en $secsQ s · lotes que cuadran: $($cl.cuadran) de $($cl.productos_con_lote)"
    Write-UiLog ("Control de lotes: " + ($cl | ConvertTo-Json -Compress -Depth 4))

    # 7. Comparacion con SPI (dry-run: no guarda)
    $script:progressStep = "compare"; $script:progressText = "Consultando Silver y comparando con SPI"
    $c = Invoke-Agent "dry-run"
    if ($c.Code -ne 0 -or -not $c.Log -or $c.Log.level -eq "error") {
      $msg = if ($c.Log) { $c.Log.message } else { $c.Raw }
      Write-UiLog $c.Raw; Set-Step "compare" "Error" $msg; throw "SPI rechazó la prueba"
    }
    $mismatch = [int]$c.Log.lots.mismatch_count
    $script:lastCompare = $mismatch
    if ($mismatch -eq 0) {
      Set-Step "compare" "OK" "Igual al inventario de SPI: $($c.Log.lots.lots_snapshot) lotes, 0 diferencias"
    } else {
      $sample = ($c.Log.lots.mismatches | Select-Object -First 5 | ForEach-Object { "$($_.lot): SPI $($_.current) / Silver $($_.snapshot)" }) -join "`r`n  "
      Write-UiLog "Diferencias por lote (primeras 5):`r`n  $sample"
      Set-Step "compare" "Revisar" "$mismatch lotes distintos. ¿Se subió el CSV de hoy justo antes? Ver registro"
    }
    $btnActivate.Enabled = $true
    Write-UiLog "Instalación y pruebas terminadas."
  } catch {
    Write-UiLog "Detenido: $($_.Exception.Message)"
    foreach ($k in $steps.Keys) { if ($items[$k].SubItems[1].Text -eq "En curso") { Set-Step $k "Error" $_.Exception.Message } }
  } finally {
    $btnInstall.Enabled = $true
    Update-TaskStep
  }
}

function Enable-Sync {
  if ($script:lastCompare -gt 0) {
    $answer = [System.Windows.Forms.MessageBox]::Show("La comparación dio $($script:lastCompare) lotes distintos al inventario de SPI.`n`nSi el CSV de hoy está al día, la consulta aún no es exacta. ¿Activar de todos modos?", "Activar sincronización", "YesNo", "Warning")
    if ($answer -ne "Yes") { return }
  }
  if (-not $txtWin.Text) { [System.Windows.Forms.MessageBox]::Show("Ingrese la clave de Windows de $env:USERNAME: la tarea la necesita para correr sin sesión iniciada.", "Falta un dato") | Out-Null; return }
  try {
    $minutes = 5
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $here 'run.ps1')`"" -WorkingDirectory $here
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $minutes) -RepetitionDuration (New-TimeSpan -Days 3650)
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -StartWhenAvailable
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
      -User "$env:USERDOMAIN\$env:USERNAME" -Password $txtWin.Text -Force | Out-Null
    $txtWin.Text = ""
    Write-UiLog "Tarea '$TaskName' activa cada $minutes min."
  } catch {
    Write-UiLog "No se pudo crear la tarea: $($_.Exception.Message)"
    [System.Windows.Forms.MessageBox]::Show("No se pudo crear la tarea. Revise la clave de Windows o abra el instalador como administrador.`n`n$($_.Exception.Message)", "Error") | Out-Null
  }
  Update-TaskStep
}

function Start-SyncNow {
  $btnSync.Enabled = $false
  Write-UiLog "Sincronizando ahora…"
  $s = Invoke-Agent ""
  if ($s.Log) {
    $texts = @{ applied = "Aplicada: SPI ya muestra el inventario nuevo"; unchanged = "Sin cambios: SPI confirmó la foto vigente"; rejected = "Rechazada por SPI (se mantiene la anterior)" }
    $result = ($s.Log.message -replace "^sincronizacion: ", "")
    $text = if ($texts[$result]) { $texts[$result] } else { $s.Log.message }
    Write-UiLog $text
    if ($s.Log.warnings) { $s.Log.warnings | ForEach-Object { Write-UiLog "  $($_.message)" } }
  } else { Write-UiLog $s.Raw }
  $btnSync.Enabled = $true
}

$btnInstall.Add_Click({ Start-InstallAndTest })
$btnActivate.Add_Click({ Enable-Sync })
$btnSync.Add_Click({ if (Test-Path $secretsPath) { Start-SyncNow } else { Write-UiLog "Primero use ""Instalar y probar""." } })
$btnDisable.Add_Click({
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Disable-ScheduledTask -TaskName $TaskName | Out-Null; Write-UiLog "Sincronización automática desactivada." }
  Update-TaskStep
})
$btnLogs.Add_Click({
  $dir = Join-Path $here "logs"
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory $dir | Out-Null }
  Start-Process explorer.exe $dir
})

Update-TaskStep
[void]$form.ShowDialog()
