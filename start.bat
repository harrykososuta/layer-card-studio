@echo off
setlocal
cd /d "%~dp0"

set "PORT=3456"
set "URL=http://127.0.0.1:%PORT%"

echo ================================================
echo   Layer-Card Studio
echo   URL: %URL%
echo ================================================

powershell -NoProfile -Command "try { $null = Invoke-WebRequest -UseBasicParsing -Uri '%URL%/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  echo Server is already running. Opening browser...
  start "" "%URL%"
  exit /b 0
)

echo Starting local server...
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process '%URL%'"
node server.js
if errorlevel 1 (
  echo.
  echo Failed to start server. Press any key to close...
  pause > nul
)
