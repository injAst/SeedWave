$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = "SeedWave — Установщик узла P2P-кластера"

$ServerUrl = "http://100.104.180.73:3001"
$InviteUrl = "https://login.tailscale.com/admin/invite/iUh1m5nhMkcutFovuWo421"
$InstallDir = Join-Path $env:LOCALAPPDATA "SeedWave"
$NodeDir = Join-Path $InstallDir "node"
$MusicDir = Join-Path $env:USERPROFILE "Music\SeedWave-P2P"
$TsExe = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
$TsIpn = Join-Path $env:ProgramFiles "Tailscale\tailscale-ipn.exe"

Write-Host "========================================================" -ForegroundColor DarkYellow
Write-Host "     SeedWave P2P Music — Установщик узла кластера" -ForegroundColor White
Write-Host "========================================================" -ForegroundColor DarkYellow
Write-Host ""
Write-Host "Стартовый узел:  $ServerUrl"
Write-Host "Папка установки: $InstallDir"
Write-Host ""

New-Item -ItemType Directory -Force -Path $InstallDir, $NodeDir, $MusicDir | Out-Null

function Refresh-Path {
    $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
}

function Test-ServerOnline([string]$url, [int]$timeoutSec = 3) {
    try {
        $r = Invoke-WebRequest -Uri "$url/api/network" -UseBasicParsing -TimeoutSec $timeoutSec
        return ($r.StatusCode -eq 200)
    } catch {
        return $false
    }
}

# 1. Tailscale
Write-Host "[1/6] Проверка и установка Tailscale..." -ForegroundColor Cyan
$hasTs = (Get-Command tailscale -ErrorAction SilentlyContinue) -or (Test-Path $TsExe)
if ($hasTs) {
    Write-Host "      Tailscale уже установлен." -ForegroundColor Green
} else {
    Write-Host "      Устанавливаю Tailscale..."
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        & winget install -e --id Tailscale.Tailscale --accept-package-agreements --accept-source-agreements
    } else {
        $msi = Join-Path $env:TEMP "tailscale-setup.msi"
        Invoke-WebRequest -Uri "https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi" -OutFile $msi
        Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /passive" -Wait
        Remove-Item $msi -Force -ErrorAction SilentlyContinue
    }
    Refresh-Path
}

# 2. Node.js
Write-Host ""
Write-Host "[2/6] Проверка и установка Node.js (для локального сервера)..." -ForegroundColor Cyan
$nodeExe = Join-Path $env:ProgramFiles "nodejs\node.exe"
$hasNode = (Get-Command node -ErrorAction SilentlyContinue) -or (Test-Path $nodeExe)
if ($hasNode) {
    Write-Host "      Node.js уже установлен." -ForegroundColor Green
} else {
    Write-Host "      Устанавливаю Node.js LTS..."
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        & winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        Refresh-Path
    } else {
        Write-Host "      [!] Не найден winget. Скачай Node.js с https://nodejs.org" -ForegroundColor Yellow
    }
}

if (Test-Path (Join-Path $env:ProgramFiles "nodejs")) {
    $env:Path = "$(Join-Path $env:ProgramFiles 'nodejs');$env:Path"
}

# 3. Connect Tailscale
Write-Host ""
Write-Host "[3/6] Подключение к сети SeedWave (Tailscale)..." -ForegroundColor Cyan
if (Test-Path $TsExe) {
    & $TsExe status *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "      Запускаю Tailscale — войди в аккаунт (Google/GitHub/Apple)..." -ForegroundColor Yellow
        if (Test-Path $TsIpn) { Start-Process $TsIpn }
        Start-Sleep -Seconds 3
        & $TsExe up
    }
}

if (-not (Test-ServerOnline $ServerUrl 3)) {
    Write-Host "      Открываю приглашение Tailscale в браузере — нажми Accept (Принять)!" -ForegroundColor Yellow
    Start-Process $InviteUrl
    Write-Host "      Жду подключения к серверу SeedWave (до 60 сек)..."
    for ($i = 1; $i -le 30; $i++) {
        Start-Sleep -Seconds 2
        if (Test-ServerOnline $ServerUrl 2) {
            Write-Host "      Подключение к стартовому узлу установлено!" -ForegroundColor Green
            break
        }
    }
} else {
    Write-Host "      Сервер SeedWave уже доступен!" -ForegroundColor Green
}

# 4. Download & setup local SeedWave Node
Write-Host ""
Write-Host "[4/6] Скачивание и настройка локального узла SeedWave..." -ForegroundColor Cyan
# Stop any previously running local SeedWave node before updating files
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*server\index.js*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$bundleOk = $false
$zipFile = Join-Path $env:TEMP "seedwave-node.zip"
try {
    Invoke-WebRequest -Uri "$ServerUrl/api/download/node-bundle" -OutFile $zipFile -TimeoutSec 60
    Expand-Archive -Path $zipFile -DestinationPath $NodeDir -Force
    Remove-Item $zipFile -Force -ErrorAction SilentlyContinue
    $dataDir = Join-Path $NodeDir "server\data"
    New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
    Set-Content -Path (Join-Path $dataDir "cluster_peers.json") -Value "[`"$ServerUrl`"]" -Encoding UTF8

    if (Get-Command npm.cmd -ErrorAction SilentlyContinue) {
        Write-Host "      Устанавливаю зависимости сервера (express, ws)..."
        Push-Location $NodeDir
        & npm.cmd install --omit=dev --no-audit --no-fund
        Pop-Location
        if ($LASTEXITCODE -eq 0) { $bundleOk = $true }
    } else {
        Write-Host "      [!] npm не найден в PATH, настрою прямое подключение." -ForegroundColor Yellow
    }
} catch {
    Write-Host "      [!] Не удалось скачать архив узла ($($_.Exception.Message)). Настрою прямое подключение к $ServerUrl." -ForegroundColor Yellow
}

# 5. Create pure-ASCII CRLF Launcher
Write-Host ""
Write-Host "[5/6] Создание запускателя SeedWave..." -ForegroundColor Cyan
$launcherPath = Join-Path $InstallDir "Launch-SeedWave.cmd"
if ($bundleOk) {
    $launcherContent = @"
@echo off
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "NODE_DIR=$NodeDir"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { `$r = Invoke-WebRequest -Uri 'http://localhost:3001/api/network' -UseBasicParsing -TimeoutSec 1; if (`$r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  start "SeedWave Node" /min cmd /c "cd /d `"%NODE_DIR%`" && node server\index.js"
  timeout /t 2 /nobreak >nul
)
set "URL=http://localhost:3001"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "CHROME86=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE64=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% & exit /b )
if exist "%CHROME86%" ( start "" "%CHROME86%" --app=%URL% & exit /b )
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% & exit /b )
if exist "%EDGE64%" ( start "" "%EDGE64%" --app=%URL% & exit /b )
start "" "%URL%"
"@
} else {
    $launcherContent = @"
@echo off
set "URL=$ServerUrl"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "CHROME86=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE64=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% & exit /b )
if exist "%CHROME86%" ( start "" "%CHROME86%" --app=%URL% & exit /b )
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% & exit /b )
if exist "%EDGE64%" ( start "" "%EDGE64%" --app=%URL% & exit /b )
start "" "%URL%"
"@
}
[System.IO.File]::WriteAllText($launcherPath, ($launcherContent -replace "`r?`n", "`r`n"), [System.Text.Encoding]::ASCII)

# 6. Shortcuts
Write-Host ""
Write-Host "[6/6] Создание ярлыков на Рабочем столе и в меню «Пуск»..." -ForegroundColor Cyan
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath("Desktop")
$startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
foreach ($dir in @($desktop, $startMenu)) {
    $sc = $ws.CreateShortcut((Join-Path $dir "SeedWave.lnk"))
    $sc.TargetPath = $launcherPath
    $sc.WorkingDirectory = $InstallDir
    $sc.Description = "SeedWave P2P Music"
    $sc.WindowStyle = 7
    $sc.Save()
}

Write-Host ""
Write-Host "========================================================" -ForegroundColor Green
if ($bundleOk) {
    Write-Host "  Готово! Локальный узел SeedWave установлен." -ForegroundColor Green
    Write-Host "  Твой ПК теперь держит сервер и синхронизирует треки!" -ForegroundColor Green
} else {
    Write-Host "  Готово! Клиент SeedWave установлен." -ForegroundColor Green
}
Write-Host "  Ярлык SeedWave создан на Рабочем столе." -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Green
Write-Host ""

Start-Process -FilePath $launcherPath -WindowStyle Minimized
Start-Sleep -Seconds 3
