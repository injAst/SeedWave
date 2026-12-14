@echo off
chcp 65001 >nul
title SeedWave P2P Music Server
cd /d "%~dp0"

set "URL=http://localhost:3001"

rem 1. Ensure Tailscale is connected (silent)
where tailscale >nul 2>&1
if %errorlevel%==0 (
  tailscale up >nul 2>&1
) else if exist "C:\Program Files\Tailscale\tailscale.exe" (
  "C:\Program Files\Tailscale\tailscale.exe" up >nul 2>&1
)

rem 2. Check if SeedWave server is already listening on port 3001
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:3001/api/cluster/ping' -UseBasicParsing -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>&1
if not %errorlevel%==0 (
  start "SeedWave Server" /min cmd /c "cd /d "%~dp0" && node server/index.js"
  timeout /t 2 /nobreak >nul
)

rem 3. Launch SeedWave as a standalone desktop app window (no address bar, no browser tabs!)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=%URL% --window-size=1280,820
  exit /b 0
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=%URL% --window-size=1280,820
  exit /b 0
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%URL% --window-size=1280,820
  exit /b 0
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app=%URL% --window-size=1280,820
  exit /b 0
)
if exist "%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe" (
  start "" "%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe" --app=%URL% --window-size=1280,820
  exit /b 0
)

start "" %URL%
exit /b 0
