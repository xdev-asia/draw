# Start the xdev-draw agent when you sign in to Windows, hidden, restarted after a crash.
#
#   powershell -ExecutionPolicy Bypass -File scripts/agent-autostart.ps1           # add it and start it now
#   powershell -ExecutionPolicy Bypass -File scripts/agent-autostart.ps1 -Remove   # take it out and stop it
#
# Needs `.env.agent` (XDRAW_HUB, XDRAW_AGENT_TOKEN) next to package.json and Node.js 22.18+ (it runs the
# TypeScript directly). The log is %LOCALAPPDATA%\xdev-draw-agent\agent.log.
param([switch]$Remove, [switch]$NoStart)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath('Startup')
$launcher = Join-Path $startup 'xdev-draw agent.vbs'

function Stop-Agent {
  # Only this checkout's agent and its loop, matched by their command lines.
  $mine = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*server\agent.ts*' -and $_.ExecutablePath) -or
    ($_.Name -eq 'powershell.exe' -and $_.CommandLine -like "*$repo\scripts\agent-loop.ps1*")
  }
  foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  return @($mine).Count
}

if ($Remove) {
  if (Test-Path $launcher) { Remove-Item $launcher }
  $n = Stop-Agent
  Write-Host "Removed the Startup entry; stopped $n process(es)."
  return
}

if (-not (Test-Path (Join-Path $repo '.env.agent'))) { throw ".env.agent is missing in $repo (XDRAW_HUB, XDRAW_AGENT_TOKEN)." }
$node = (Get-Command node -ErrorAction Stop).Source
$ver = [version]((& $node --version).TrimStart('v'))
if ($ver -lt [version]'22.18.0') { throw "Node.js $ver is too old: 22.18 or newer runs the TypeScript directly." }

$loop = Join-Path $repo 'scripts\agent-loop.ps1'
# wscript runs PowerShell with no window at all (-WindowStyle Hidden still flashes one).
$q = [char]34
$cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File $q$loop$q -Node $q$node$q"
# In a VBScript string a quote is written twice.
$vbs = 'CreateObject("WScript.Shell").Run "' + $cmd.Replace("$q", "$q$q") + '", 0, False'
# UTF-16 with a BOM: wscript reads that, so a path with Vietnamese letters still works.
[IO.File]::WriteAllText($launcher, $vbs + "`r`n", [Text.Encoding]::Unicode)
Write-Host "Startup entry: $launcher"

if (-not $NoStart) {
  Stop-Agent | Out-Null
  Start-Process wscript.exe -ArgumentList "`"$launcher`""
  Write-Host "Started. Log: $(Join-Path $env:LOCALAPPDATA 'xdev-draw-agent\agent.log')"
}
