# DailyLanguages 설치: Node.js 확인(없으면 설치) → 바로가기 만들기 → 앱 열기
# 설치.cmd 가 이 파일을 실행해요. 폴더를 옮긴 뒤에 다시 실행해도 돼요.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$need = [version]'22.13'

function Get-NodeVersion {
  $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $node) { return $null }
  try { return [version]((& $node.Source --version).Trim().TrimStart('v').Split('-')[0]) } catch { return $null }
}
function Update-PathFromSystem {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Stop-Setup($message) {
  Write-Host ''
  Write-Host "  $message" -ForegroundColor Yellow
  Write-Host ''
  exit 1
}

try {
  Write-Host ''
  Write-Host '  DailyLanguages 설치' -ForegroundColor Cyan
  Write-Host ''

  # 인터넷에서 받은 파일 표시 풀기 (바로가기로 열 때 막히지 않게)
  Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

  # 1) Node.js
  $v = Get-NodeVersion
  if ($v -and $v -ge $need) {
    Write-Host "  [1/3] Node.js $v 확인"
  } elseif ($v) {
    Start-Process 'https://nodejs.org'
    Stop-Setup "Node.js $v 은(는) 너무 오래됐어요. 열린 사이트에서 LTS 버전을 설치한 뒤 설치.cmd 를 다시 실행해 주세요."
  } else {
    Write-Host '  [1/3] Node.js가 없어요. 먼저 설치해야 해요.'
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
      Start-Process 'https://nodejs.org'
      Stop-Setup '열린 사이트에서 LTS 버전을 설치한 뒤 설치.cmd 를 다시 실행해 주세요.'
    }
    $answer = Read-Host '        지금 설치할까요? (Y/N)'
    if ($answer -notmatch '^\s*[yYㅛ]') { Stop-Setup '취소했어요. 설치하려면 설치.cmd 를 다시 실행해 주세요.' }
    Write-Host '        설치 중이에요. 권한을 묻는 창이 뜨면 [예]를 눌러 주세요.'
    & winget.exe install --exact --id OpenJS.NodeJS.LTS --source winget --accept-source-agreements --accept-package-agreements
    Update-PathFromSystem
    $v = Get-NodeVersion
    if (-not $v -or $v -lt $need) { Stop-Setup '설치가 끝나지 않았어요. 이 창을 닫고 설치.cmd 를 다시 실행해 주세요.' }
    Write-Host "        Node.js $v 설치 완료"
  }

  # 2) 바로가기 (바탕화면과 이 폴더)
  & (Join-Path $root 'make-shortcut.ps1') | Out-Null
  Write-Host '  [2/3] 바탕화면에 DailyLanguages 바로가기 만들기'

  # 3) 앱 열기
  Write-Host '  [3/3] 앱 여는 중'
  Start-Process -FilePath (Join-Path $root 'DailyLanguages.lnk')

  Write-Host ''
  Write-Host '  끝났어요! 앞으로는 바탕화면의 DailyLanguages 를 더블클릭하면 돼요.' -ForegroundColor Green
  Write-Host '  이 폴더를 옮기면 설치.cmd 를 한 번 더 실행해 주세요.'
  Write-Host ''
  Start-Sleep -Seconds 5
} catch {
  Stop-Setup ("설치 중 문제가 생겼어요: " + $_.Exception.Message)
}
