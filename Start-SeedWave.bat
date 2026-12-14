@echo off
chcp 65001 >nul
title SeedWave P2P Music Server
cd /d "%~dp0"

set "URL=http://localhost:3001"
set "PROFILE=%LOCALAPPDATA%\SeedWaveDesktopProfile"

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

rem 3. Compute centered window coordinates for a sleek 1120x700 desktop window on any monitor
for /f "tokens=1,2" %%a in ('powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; $b = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; $w = [Math]::Min(1120, [int]($b.Width * 0.72)); $h = [Math]::Min(700, [int]($b.Height * 0.76)); $x = [int]($b.Left + ($b.Width - $w) / 2); $y = [int]($b.Top + ($b.Height - $h) / 2); Write-Output ($w.ToString() + ',' + $h.ToString() + ' ' + $x.ToString() + ',' + $y.ToString())"') do (
  set "WSIZE=%%a"
  set "WPOS=%%b"
)
if "%WSIZE%"=="" set "WSIZE=1120,700"
if "%WPOS%"=="" set "WPOS=220,120"

rem 4. Launch SeedWave in its own dedicated standalone desktop window (never maximized)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=%URL% --user-data-dir="%PROFILE%" --window-size=%WSIZE% --window-position=%WPOS%
  exit /b 0
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=%URL% --user-data-dir="%PROFILE%" --window-size=%WSIZE% --window-position=%WPOS%
  exit /b 0
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%URL% --user-data-dir="%PROFILE%" --window-size=%WSIZE% --window-position=%WPOS%
  exit /b 0
)
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app=%URL% --user-data-dir="%PROFILE%" --window-size=%WSIZE% --window-position=%WPOS%
  exit /b 0
)
if exist "%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe" (
  start "" "%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe" --app=%URL% --user-data-dir="%PROFILE%" --window-size=%WSIZE% --window-position=%WPOS%
  exit /b 0
)

start "" %URL%
exit /b 0
