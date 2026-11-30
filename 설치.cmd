@echo off
chcp 65001 >nul
if not exist "%~dp0install.ps1" (
  echo.
  echo  압축 파일 안에서는 실행할 수 없어요.
  echo  ZIP 파일을 오른쪽 클릭해서 [모두 압축 풀기]를 한 뒤,
  echo  풀린 폴더 안의 설치.cmd 를 다시 실행해 주세요.
  echo.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if errorlevel 1 pause
