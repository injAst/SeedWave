@echo off
chcp 65001 >nul
title SeedWave P2P Music Server
cd /d "%~dp0"

echo ========================================
echo    SeedWave P2P Music Server
echo ========================================
echo.
echo [1/2] Checking Tailscale...
where tailscale >nul 2>&1
if %errorlevel%==0 (
  tailscale up 2>nul
  tailscale ip -4 2>nul
) else if exist "C:\Program Files\Tailscale\tailscale.exe" (
  "C:\Program Files\Tailscale\tailscale.exe" up 2>nul
  "C:\Program Files\Tailscale\tailscale.exe" ip -4 2>nul
)
echo.
echo [2/2] Starting SeedWave server on port 3001...
echo       PC:    http://localhost:3001
echo       Phone: http://100.104.180.73:3001  (or http://injast:3001)
echo.
echo Keep this window open while listening! Press Ctrl+C to stop.
echo.

start "" http://localhost:3001
node server/index.js
pause
