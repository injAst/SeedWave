@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title SeedWave — Установка узла P2P-кластера

set "SERVER_URL=http://100.104.180.73:3001"
set "INVITE_URL=https://login.tailscale.com/admin/invite/iUh1m5nhMkcutFovuWo421"
set "INSTALL_DIR=%LOCALAPPDATA%\SeedWave"
set "NODE_DIR=%INSTALL_DIR%\node"
set "MUSIC_DIR=%USERPROFILE%\Music\SeedWave-P2P"
set "TS_EXE=%ProgramFiles%\Tailscale\tailscale.exe"

echo ========================================================
echo      SeedWave P2P Music — Установка узла кластера
echo ========================================================
echo.
echo Каждый ПК с этим установщиком становится полноценным
echo узлом SeedWave: треки, аккаунты и плейлисты сами
echo синхронизируются, и музыка работает даже если
echo основной ПК выключен!
echo.
echo Стартовый узел: %SERVER_URL%
echo Папка установки: %INSTALL_DIR%
echo.

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if not exist "%NODE_DIR%" mkdir "%NODE_DIR%"
if not exist "%MUSIC_DIR%" mkdir "%MUSIC_DIR%"

echo [1/6] Проверка и установка Tailscale...
where tailscale >nul 2>&1
if %errorlevel%==0 (
  echo       Tailscale уже установлен.
) else if exist "%TS_EXE%" (
  echo       Tailscale уже установлен.
) else (
  echo       Устанавливаю Tailscale...
  where winget >nul 2>&1
  if %errorlevel%==0 (
    winget install -e --id Tailscale.Tailscale --accept-package-agreements --accept-source-agreements
  ) else (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -Uri 'https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi' -OutFile '%TEMP%\tailscale-setup.msi'"
    if exist "%TEMP%\tailscale-setup.msi" (
      msiexec /i "%TEMP%\tailscale-setup.msi" /passive
      del /q "%TEMP%\tailscale-setup.msi" 2>nul
    )
  )
)

echo.
echo [2/6] Проверка и установка Node.js (для локального узла-сервера)...
where node >nul 2>&1
if %errorlevel%==0 (
  echo       Node.js уже установлен.
) else if exist "%ProgramFiles%\nodejs\node.exe" (
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
  echo       Node.js уже установлен.
) else (
  echo       Устанавливаю Node.js LTS...
  where winget >nul 2>&1
  if %errorlevel%==0 (
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    set "PATH=%ProgramFiles%\nodejs;%PATH%"
  ) else (
    echo       [!] Не найден winget. Установи Node.js вручную с https://nodejs.org
  )
)

echo.
echo [3/6] Подключение к сети SeedWave (Tailscale)...
if exist "%TS_EXE%" (
  "%TS_EXE%" status >nul 2>&1
  if errorlevel 1 (
    echo       Открываю вход в Tailscale...
    start "" "%ProgramFiles%\Tailscale\tailscale-ipn.exe"
    timeout /t 3 >nul
    "%TS_EXE%" up
  )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { $r = Invoke-WebRequest -Uri '%SERVER_URL%/api/network' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"

if errorlevel 1 (
  echo       Открываю приглашение Tailscale в браузере — нажми «Accept»!
  start "" "%INVITE_URL%"
  echo       Жду подтверждения подключения...
  for /L %%i in (1,1,30) do (
    timeout /t 2 /nobreak >nul
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "try { $r = Invoke-WebRequest -Uri '%SERVER_URL%/api/network' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
    if !errorlevel!==0 (
      echo       Подключение к стартовому узлу установлено!
      goto :download_bundle
    )
  )
)

:download_bundle
echo.
echo [4/6] Скачивание и настройка локального узла SeedWave...
set "BUNDLE_OK=0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { Invoke-WebRequest -Uri '%SERVER_URL%/api/download/node-bundle' -OutFile '%TEMP%\seedwave-node.zip' -TimeoutSec 60; Expand-Archive -Path '%TEMP%\seedwave-node.zip' -DestinationPath '%NODE_DIR%' -Force; Remove-Item '%TEMP%\seedwave-node.zip' -Force; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  set "BUNDLE_OK=1"
  if not exist "%NODE_DIR%\server\data" mkdir "%NODE_DIR%\server\data"
  echo ["%SERVER_URL%"]> "%NODE_DIR%\server\data\cluster_peers.json"
  echo       Устанавливаю зависимости сервера (express, ws)...
  pushd "%NODE_DIR%"
  call npm.cmd install --omit=dev --no-audit --no-fund
  popd
) else (
  echo       [!] Не удалось скачать архив узла — настрою прямое подключение к %SERVER_URL%.
)

echo.
echo [5/6] Создание запускателя SeedWave...
if "%BUNDLE_OK%"=="1" (
  (
    echo @echo off
    echo chcp 65001 ^>nul
    echo set "PATH=%%ProgramFiles%%\nodejs;%%PATH%%"
    echo set "NODE_DIR=%NODE_DIR%"
    echo powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:3001/api/network' -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
    echo if errorlevel 1 ^(
    echo   start "SeedWave Node" /min cmd /c "cd /d %%NODE_DIR%% && node server\index.js"
    echo   timeout /t 2 /nobreak ^>nul
    echo ^)
    echo set "URL=http://localhost:3001"
    echo set "EDGE=%%ProgramFiles(x86)%%\Microsoft\Edge\Application\msedge.exe"
    echo set "EDGE64=%%ProgramFiles%%\Microsoft\Edge\Application\msedge.exe"
    echo set "CHROME=%%ProgramFiles%%\Google\Chrome\Application\chrome.exe"
    echo set "CHROME86=%%ProgramFiles(x86)%%\Google\Chrome\Application\chrome.exe"
    echo if exist "%%CHROME%%" ^( start "" "%%CHROME%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%CHROME86%%" ^( start "" "%%CHROME86%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%EDGE%%" ^( start "" "%%EDGE%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%EDGE64%%" ^( start "" "%%EDGE64%%" --app=%%URL%% ^& exit /b ^)
    echo start "" "%%URL%%"
  ) > "%INSTALL_DIR%\Launch-SeedWave.cmd"
) else (
  (
    echo @echo off
    echo chcp 65001 ^>nul
    echo set "URL=%SERVER_URL%"
    echo set "EDGE=%%ProgramFiles(x86)%%\Microsoft\Edge\Application\msedge.exe"
    echo set "EDGE64=%%ProgramFiles%%\Microsoft\Edge\Application\msedge.exe"
    echo set "CHROME=%%ProgramFiles%%\Google\Chrome\Application\chrome.exe"
    echo set "CHROME86=%%ProgramFiles(x86)%%\Google\Chrome\Application\chrome.exe"
    echo if exist "%%CHROME%%" ^( start "" "%%CHROME%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%CHROME86%%" ^( start "" "%%CHROME86%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%EDGE%%" ^( start "" "%%EDGE%%" --app=%%URL%% ^& exit /b ^)
    echo if exist "%%EDGE64%%" ^( start "" "%%EDGE64%%" --app=%%URL%% ^& exit /b ^)
    echo start "" "%%URL%%"
  ) > "%INSTALL_DIR%\Launch-SeedWave.cmd"
)

echo.
echo [6/6] Создание ярлыков на Рабочем столе и в меню «Пуск»...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'; " ^
  "foreach ($dir in @($desktop, $startMenu)) { " ^
  "  $s = $ws.CreateShortcut((Join-Path $dir 'SeedWave.lnk')); " ^
  "  $s.TargetPath = '%INSTALL_DIR%\Launch-SeedWave.cmd'; " ^
  "  $s.WorkingDirectory = '%INSTALL_DIR%'; " ^
  "  $s.Description = 'SeedWave P2P Music Node'; " ^
  "  $s.WindowStyle = 7; " ^
  "  $s.Save(); " ^
  "}"

echo.
echo ========================================================
echo   Готово! Локальный узел SeedWave установлен.
echo   Ярлык «SeedWave» создан на Рабочем столе.
echo   Твой ПК теперь сам держит сервер и синхронизирует
echo   треки с остальными узлами кластера!
echo ========================================================
echo.
call "%INSTALL_DIR%\Launch-SeedWave.cmd"
timeout /t 4 >nul
endlocal
