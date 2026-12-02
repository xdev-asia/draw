# xdev-draw: install the app to run locally on Windows, started at sign-in.
#
#   irm https://draw.xdev.asia/install.ps1 | iex
#
# Uninstall:  $env:XDRAW_UNINSTALL=1; irm https://draw.xdev.asia/install.ps1 | iex
# Options (environment): XDRAW_PORT (default 4318), XDRAW_SOURCE (default: the site that served this script)
#
# What it does: downloads the app into %LOCALAPPDATA%\xdev-draw, adds a hidden launcher to your Startup
# folder, starts it, puts an "xdev draw" shortcut on the Desktop and opens http://127.0.0.1:<port>.
# The app runs as you, with your PATH, so it uses the claude and codex CLIs you are signed in to.
# Nothing needs administrator rights. Running it again updates the app; the app does that itself when a new
# version is out (XDRAW_UPDATE=1: no browser is opened).

& {
  $ErrorActionPreference = 'Stop'
  $Source = if ($env:XDRAW_SOURCE) { $env:XDRAW_SOURCE.TrimEnd('/') } else { 'https://draw.xdev.asia' }
  $Port = if ($env:XDRAW_PORT) { [int]$env:XDRAW_PORT } else { 4318 }
  $Updating = [bool]$env:XDRAW_UPDATE
  $Dir = Join-Path $env:LOCALAPPDATA 'xdev-draw'
  $Launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'xdev-draw.vbs'
  $Shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'xdev draw.url'

  # The installed server: whatever node listens on the app's port, and anything running from the app folder.
  function Stop-XdrawServer {
    $app = Join-Path $Dir 'app'
    $ids = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess })
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $ids -contains $_.ProcessId -or ($_.CommandLine -and $_.CommandLine -like "*$app\server\index.ts*") } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  }

  if ($env:XDRAW_UNINSTALL) {
    Remove-Item Env:XDRAW_UNINSTALL -ErrorAction SilentlyContinue
    Stop-XdrawServer
    Remove-Item $Launcher, $Shortcut -Force -ErrorAction SilentlyContinue
    Remove-Item $Dir -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host 'xdev-draw removed.' -ForegroundColor Green
    return
  }

  Write-Host '==> Checking Node.js'
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { throw 'Node.js 22.18 or newer is required. Install it with:  winget install OpenJS.NodeJS.LTS   then open a new terminal and run this again.' }
  $version = [version]((& $node -v).TrimStart('v'))
  if ($version -lt [version]'22.18.0') { throw "Node.js $version is too old (22.18 or newer runs the app directly). Update with:  winget upgrade OpenJS.NodeJS.LTS" }
  foreach ($cli in 'claude', 'codex') {
    if (-not (Get-Command $cli -ErrorAction SilentlyContinue)) { Write-Host "    note: '$cli' is not on PATH; AI with $cli will not work until it is installed and signed in." -ForegroundColor Yellow }
  }

  # The version on offer, and the download's checksum when the site publishes one.
  $latest = $null
  try { $latest = Invoke-RestMethod "$Source/version.json?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" -UseBasicParsing -TimeoutSec 15 } catch { }
  if ($latest) { Write-Host "==> xdev-draw $($latest.version) (build $($latest.build))" }

  Write-Host "==> Downloading from $Source"
  $tgz = Join-Path $env:TEMP 'xdev-draw-local.tar.gz'
  Invoke-WebRequest "$Source/download/xdev-draw-local.tar.gz" -OutFile $tgz -UseBasicParsing
  if ($latest -and $latest.download -and $latest.download.sha256) {
    $hash = (Get-FileHash $tgz -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $latest.download.sha256.ToLowerInvariant()) {
      Remove-Item $tgz -Force
      throw "The download does not match its published checksum (got $hash). Nothing was changed."
    }
    Write-Host '    checksum ok'
  }

  Write-Host "==> Installing into $Dir"
  Stop-XdrawServer
  Start-Sleep -Milliseconds 500
  # Still held: a copy started from an administrator terminal cannot be stopped from here, and replacing the files
  # under it would leave the old version answering. Stop before changing anything.
  $held = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess } | Select-Object -Unique)
  if ($held) {
    $p = Get-Process -Id $held[0] -ErrorAction SilentlyContinue
    Remove-Item $tgz -Force -ErrorAction SilentlyContinue
    throw ("Port $Port is still in use by $($p.ProcessName) (PID $($held[0])), which could not be stopped; it was probably started from an administrator terminal. " +
      "Close it (Task Manager, or in an administrator PowerShell: Stop-Process -Id $($held[0]) -Force) and run this again. Nothing was changed.")
  }
  Remove-Item (Join-Path $Dir 'app') -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force (Join-Path $Dir 'app') | Out-Null
  tar.exe -xzf $tgz -C (Join-Path $Dir 'app')
  if ($LASTEXITCODE) { throw 'Could not unpack the download.' }
  Remove-Item $tgz -Force
  # Where updates come from (read by the app, server/update.ts).
  @{ source = $Source; installedAt = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json |
    Set-Content (Join-Path $Dir 'app\install.json') -Encoding UTF8

  # run.cmd starts the server; the .vbs in Startup runs it without a console window.
  $run = Join-Path $Dir 'run.cmd'
  $log = Join-Path $Dir 'server.log'
  @(
    '@echo off',
    "set XDRAW_PORT=$Port",
    "cd /d `"$Dir\app`"",
    "`"$node`" --disable-warning=ExperimentalWarning `"$Dir\app\server\index.ts`" > `"$log`" 2>&1"
  ) | Set-Content $run -Encoding ASCII
  "CreateObject(`"WScript.Shell`").Run `"`"`"$run`"`"`", 0, False" | Set-Content $Launcher -Encoding ASCII
  "[InternetShortcut]`r`nURL=http://127.0.0.1:$Port/" | Set-Content $Shortcut -Encoding ASCII

  Write-Host '==> Starting'
  Start-Process wscript.exe -ArgumentList "`"$Launcher`""
  $url = "http://127.0.0.1:$Port/"
  $running = $null
  for ($i = 0; $i -lt 40; $i++) {
    try { $running = Invoke-RestMethod "$url`api/version" -UseBasicParsing -TimeoutSec 2; break } catch { Start-Sleep -Milliseconds 500 }
  }
  if (-not $running) {
    Write-Warning "xdev-draw did not answer at $url. See the log: $log"
    return
  }
  if ($latest -and $latest.build -and $running.build -ne $latest.build) {
    Write-Warning "Another version (build $($running.build)) answers at $url, not build $($latest.build). Close it and run this again."
    return
  }
  # An update started by the app: the page that asked for it is already open.
  if (-not $Updating) { Start-Process $url }
  $label = if ($running.build) { "$($running.version) (build $($running.build))" } else { $running.version }
  Write-Host "xdev-draw $label is running at $url (it starts again each time you sign in)." -ForegroundColor Green
  Write-Host "Log: $log"
}
