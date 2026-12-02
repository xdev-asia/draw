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
# Nothing needs administrator rights.

& {
  $ErrorActionPreference = 'Stop'
  $Source = if ($env:XDRAW_SOURCE) { $env:XDRAW_SOURCE.TrimEnd('/') } else { 'https://draw.xdev.asia' }
  $Port = if ($env:XDRAW_PORT) { [int]$env:XDRAW_PORT } else { 4318 }
  $Dir = Join-Path $env:LOCALAPPDATA 'xdev-draw'
  $Launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'xdev-draw.vbs'
  $Shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'xdev draw.url'

  function Stop-XdrawServer {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -like "*xdev-draw*server*index.ts*" } |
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

  Write-Host "==> Downloading from $Source"
  $tgz = Join-Path $env:TEMP 'xdev-draw-local.tar.gz'
  Invoke-WebRequest "$Source/download/xdev-draw-local.tar.gz" -OutFile $tgz -UseBasicParsing

  Write-Host "==> Installing into $Dir"
  Stop-XdrawServer
  Start-Sleep -Milliseconds 500
  Remove-Item (Join-Path $Dir 'app') -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force (Join-Path $Dir 'app') | Out-Null
  tar.exe -xzf $tgz -C (Join-Path $Dir 'app')
  if ($LASTEXITCODE) { throw 'Could not unpack the download.' }
  Remove-Item $tgz -Force

  # run.cmd starts the server; the .vbs in Startup runs it without a console window.
  $run = Join-Path $Dir 'run.cmd'
  $log = Join-Path $Dir 'server.log'
  @(
    '@echo off',
    "set XDRAW_PORT=$Port",
    "cd /d `"$Dir\app`"",
    "`"$node`" --disable-warning=ExperimentalWarning server\index.ts > `"$log`" 2>&1"
  ) | Set-Content $run -Encoding ASCII
  "CreateObject(`"WScript.Shell`").Run `"`"`"$run`"`"`", 0, False" | Set-Content $Launcher -Encoding ASCII
  "[InternetShortcut]`r`nURL=http://127.0.0.1:$Port/" | Set-Content $Shortcut -Encoding ASCII

  Write-Host '==> Starting'
  Start-Process wscript.exe -ArgumentList "`"$Launcher`""
  $url = "http://127.0.0.1:$Port/"
  for ($i = 0; $i -lt 40; $i++) {
    try { Invoke-WebRequest "$url`healthz" -UseBasicParsing -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 }
  }
  Start-Process $url
  Write-Host "xdev-draw is running at $url (it starts again each time you sign in)." -ForegroundColor Green
  Write-Host "Log: $log"
}
