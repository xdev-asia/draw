# Keeps the agent running: started hidden at sign-in by the Startup entry that agent-autostart.ps1 adds.
# Restarts it after a crash; stops when it exits on purpose (0: another machine took over, 2: setup problem).
param([string]$Node = 'node')
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:LOCALAPPDATA 'xdev-draw-agent'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'agent.log'
Set-Location $repo
$env:NODE_NO_WARNINGS = '1'

while ($true) {
  # Keep one old log; a log only grows by a line per job.
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item -Force $log "$log.old" }
  Add-Content -Path $log -Encoding UTF8 -Value "=== $(Get-Date -Format s) start"
  # cmd does the redirection so the agent's UTF-8 output lands in the log as it is.
  & cmd.exe /d /c "`"$Node`" server\agent.ts >> `"$log`" 2>&1"
  $rc = $LASTEXITCODE
  Add-Content -Path $log -Encoding UTF8 -Value "=== $(Get-Date -Format s) exit $rc"
  if ($rc -eq 0 -or $rc -eq 2) { break }
  Start-Sleep -Seconds 15
}
