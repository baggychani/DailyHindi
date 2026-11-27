# DailyHindi launcher: start the local server (hidden) if needed, then open the app window.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 5178
$url  = "http://127.0.0.1:$port/"

function Test-Up {
  try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 -Uri ($url + 'api/ping')).StatusCode -eq 200 } catch { $false }
}

if (-not (Test-Up)) {
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show('Node.js (v22.13+) is required. Install it from https://nodejs.org', 'DailyHindi') | Out-Null
    exit 1
  }
  Start-Process -FilePath $node -ArgumentList @('--no-warnings', "`"$root\server.mjs`"") -WorkingDirectory $root -WindowStyle Hidden
  for ($i = 0; $i -lt 60 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 200 }
}

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($edge) { Start-Process -FilePath $edge -ArgumentList @("--app=$url", '--window-size=1360,920') }
else { Start-Process $url }
