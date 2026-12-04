# DailyLanguages launcher: wait for the local server before opening the app window.
param([switch]$Lab, [switch]$Stage, [switch]$PcB)
if ($Stage) { $Lab = $true; $PcB = $false }
if ($PcB) { $Lab = $true } # 개발실 컴퓨터 B: 기기 연동 연습용 두 번째 개발실
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = if ($Stage) { 5180 } elseif ($PcB) { 5181 } elseif ($Lab) { 5179 } else { 5178 }
$url = "http://127.0.0.1:$port/"
$data = Join-Path $root $(if ($PcB) { 'sandbox\pc-b' } elseif ($Lab) { 'sandbox' } else { 'data' })
$serverLog = Join-Path $data $(if ($Lab) { 'data\server.log' } else { 'server.log' })
$errorLog = Join-Path $data 'launch-error.log'

function Test-Up {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 -Uri ($url + 'api/ping') -ErrorAction Stop
    $ping = $response.Content | ConvertFrom-Json -ErrorAction Stop
    if ($Stage -and $ping.stage -ne (Split-Path -Leaf $root)) { return $false }
    return $response.StatusCode -eq 200 -and $ping.ok -eq $true -and $ping.app -in @('DailyLanguages', 'DailyHindi') -and [bool]$ping.lab -eq [bool]$Lab -and [string]$ping.pc -eq $(if ($PcB) { 'b' } else { '' })
  } catch { return $false }
}

function Show-LaunchError($message) {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show($message, 'DailyLanguages') | Out-Null
}

if (-not (Test-Up)) {
  $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $node) {
    Show-LaunchError 'DailyLanguages를 시작하려면 Node.js 22.13 이상이 필요합니다. https://nodejs.org 에서 설치해 주세요.'
    exit 1
  }

  try {
    $versionText = & $node --version
    $version = [version](([string]$versionText).Trim().TrimStart('v').Split('-')[0])
    if ($LASTEXITCODE -ne 0 -or $version -lt [version]'22.13') {
      throw "Node.js 22.13 이상이 필요합니다. 현재 버전 $versionText"
    }

    if ($Lab -and (Test-Path -LiteralPath $data) -and ((Get-Item -LiteralPath $data).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw '개발실에는 연결된 폴더를 사용할 수 없어요.'
    }
    New-Item -ItemType Directory -Path $data -Force -ErrorAction Stop | Out-Null
    $env:PORT = [string]$port
    $serverPath = Join-Path $root 'server.mjs'
    $serverArgs = @('--no-warnings', ('"' + $serverPath + '"'))
    if ($Lab) { $serverArgs += '--lab' }
    if ($PcB) { $serverArgs += '--pc=b' }
    if ($Stage) {
      $serverArgs += '--stage'
      $env:DAILYHINDI_IDLE_MS = '5000'
      $env:DAILYHINDI_IDLE_TICK_MS = '2000'
    }
    $process = Start-Process -FilePath $node -ArgumentList $serverArgs -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardError $errorLog -PassThru -ErrorAction Stop
  } catch {
    Show-LaunchError ("서버를 시작하지 못했습니다." + [Environment]::NewLine + $_.Exception.Message)
    exit 1
  }

  $watch = [Diagnostics.Stopwatch]::StartNew()
  $ready = $false
  do {
    $ready = Test-Up
    if ($ready -or $process.HasExited) { break }
    Start-Sleep -Milliseconds 200
  } while ($watch.Elapsed.TotalSeconds -lt 12)

  if (-not $ready) {
    $reason = if ($process.HasExited) {
      "서버가 준비되기 전에 종료됐습니다. 종료 코드 $($process.ExitCode)"
    } else {
      '서버가 제한 시간 안에 응답하지 않았습니다.'
    }
    $detail = @(Get-Content -LiteralPath $errorLog -Encoding UTF8 -Tail 4 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
    if (-not $detail) {
      $detail = @(Get-Content -LiteralPath $serverLog -Encoding UTF8 -Tail 2 -ErrorAction SilentlyContinue) -join [Environment]::NewLine
    }
    $message = @($reason, $detail, '', '오류 로그', $errorLog, '', '서버 로그', $serverLog) -join [Environment]::NewLine
    if ($Stage) { $message = "이전 배포 검수 창이 열려 있다면 닫고 10초 뒤 다시 실행하세요." + [Environment]::NewLine + $message }
    Show-LaunchError $message
    exit 1
  }
}

# 앱 창: Chrome → Edge → 기본 브라우저. 앱 창 안의 링크(사용량 관리 등)도 같은 브라우저로 열림
$x86ProgramFiles = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
$browser = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$x86ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$x86ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

$open = $url + '?start=1' # 시작 언어 설정을 따르라는 표시
if ($browser) { Start-Process -FilePath $browser -ArgumentList @("--app=$open", '--window-size=1360,920') }
else { Start-Process $open }
