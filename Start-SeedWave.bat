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

rem 2. Check if SeedWave server is already listening on port 3001 (IPv4 loopback, no proxy)
call :ping_server
if not %errorlevel%==0 (
  where node >nul 2>&1
  if errorlevel 1 if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
  start "SeedWave Server" /min cmd /k "cd /d "%~dp0" && node server/index.js"
  rem Wait up to ~30s until the server actually answers (big libraries take a few seconds to load)
  for /l %%i in (1,1,60) do (
    call :ping_server
    if not errorlevel 1 goto server_ready
    timeout /t 1 /nobreak >nul
  )
)
:server_ready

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

:ping_server
curl.exe -s -m 2 --noproxy "*" -o nul http://127.0.0.1:3001/api/cluster/ping >nul 2>&1
exit /b %errorlevel%
