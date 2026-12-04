@echo off
setlocal
pushd "%~dp0"
set "BUILD="
for /f "delims=" %%i in ('node stage.mjs') do set "BUILD=%%i"
if not defined BUILD (
  pause
  popd
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0sandbox\releases\%BUILD%\launch.ps1" -Lab -Stage
popd
