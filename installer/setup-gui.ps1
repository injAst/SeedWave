# SeedWave Windows GUI Installer
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$ServerUrlDefault = "http://100.104.180.73:3001"
$InviteUrl = "https://login.tailscale.com/admin/invite/iUh1m5nhMkcutFovuWo421"
$TailscaleAuthKeyDefault = ""
$RegPath = "HKCU:\Software\SeedWave"

# Read previously saved install path from Registry if already installed
$savedInstallDir = $null
$savedServerUrl = $ServerUrlDefault
if (Test-Path $RegPath) {
    try {
        $regProps = Get-ItemProperty -Path $RegPath -ErrorAction SilentlyContinue
        if ($regProps.InstallDir) { $savedInstallDir = [string]$regProps.InstallDir }
        if ($regProps.ServerUrl) { $savedServerUrl = [string]$regProps.ServerUrl }
    } catch {}
}
$defaultInstallDir = if ($savedInstallDir) { $savedInstallDir } else { Join-Path $env:LOCALAPPDATA "SeedWave" }
$isAlreadyInstalled = ($savedInstallDir -and (Test-Path (Join-Path $savedInstallDir "node\server\index.js"))) -or (Test-Path (Join-Path $defaultInstallDir "node\server\index.js"))

# Colors (SeedWave dark + fire accent)
$cBg      = [System.Drawing.Color]::FromArgb(14, 13, 16)
$cCard    = [System.Drawing.Color]::FromArgb(24, 22, 27)
$cBorder  = [System.Drawing.Color]::FromArgb(52, 48, 58)
$cText    = [System.Drawing.Color]::FromArgb(244, 244, 246)
$cMuted   = [System.Drawing.Color]::FromArgb(161, 161, 170)
$cAccent  = [System.Drawing.Color]::FromArgb(255, 77, 26)
$cGreen   = [System.Drawing.Color]::FromArgb(34, 197, 94)
$cDanger  = [System.Drawing.Color]::FromArgb(185, 28, 28)
$cInputBg = [System.Drawing.Color]::FromArgb(18, 17, 21)

$form = New-Object System.Windows.Forms.Form
$form.Text = "SeedWave v2.0 — Установщик и Обновление"
$form.Size = New-Object System.Drawing.Size(600, 620)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.BackColor = $cBg
$form.ForeColor = $cText
$form.Font = New-Object System.Drawing.Font("Segoe UI", 9.5)

# Header
$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = "SeedWave P2P Music"
$lblTitle.Font = New-Object System.Drawing.Font("Segoe UI", 18, [System.Drawing.FontStyle]::Bold)
$lblTitle.ForeColor = $cText
$lblTitle.Location = New-Object System.Drawing.Point(24, 18)
$lblTitle.AutoSize = $true
$form.Controls.Add($lblTitle)

$lblBadge = New-Object System.Windows.Forms.Label
$lblBadge.Text = if ($isAlreadyInstalled) { "Установлен — доступно обновление" } else { "Мастер установки узла Windows" }
$lblBadge.Font = New-Object System.Drawing.Font("Segoe UI", 9.5)
$lblBadge.ForeColor = if ($isAlreadyInstalled) { $cGreen } else { $cAccent }
$lblBadge.Location = New-Object System.Drawing.Point(26, 52)
$lblBadge.AutoSize = $true
$form.Controls.Add($lblBadge)

# Install Directory row
$lblDir = New-Object System.Windows.Forms.Label
$lblDir.Text = "Папка установки приложения:"
$lblDir.ForeColor = $cMuted
$lblDir.Location = New-Object System.Drawing.Point(24, 86)
$lblDir.AutoSize = $true
$form.Controls.Add($lblDir)

$txtDir = New-Object System.Windows.Forms.TextBox
$txtDir.Text = $defaultInstallDir
$txtDir.Location = New-Object System.Drawing.Point(24, 108)
$txtDir.Size = New-Object System.Drawing.Size(436, 28)
$txtDir.BackColor = $cInputBg
$txtDir.ForeColor = $cText
$txtDir.BorderStyle = "FixedSingle"
$form.Controls.Add($txtDir)

$btnBrowse = New-Object System.Windows.Forms.Button
$btnBrowse.Text = "Обзор..."
$btnBrowse.Location = New-Object System.Drawing.Point(470, 107)
$btnBrowse.Size = New-Object System.Drawing.Size(92, 28)
$btnBrowse.FlatStyle = "Flat"
$btnBrowse.BackColor = $cCard
$btnBrowse.ForeColor = $cText
$btnBrowse.FlatAppearance.BorderColor = $cBorder
$btnBrowse.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = "Выбери папку для установки SeedWave"
    $dlg.SelectedPath = $txtDir.Text
    $dlg.ShowNewFolderButton = $true
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $chosen = $dlg.SelectedPath
        if (-not $chosen.EndsWith("SeedWave")) {
            $chosen = Join-Path $chosen "SeedWave"
        }
        $txtDir.Text = $chosen
    }
})
$form.Controls.Add($btnBrowse)

# Server URL row
$lblSrv = New-Object System.Windows.Forms.Label
$lblSrv.Text = "Стартовый узел кластера (Tailscale IP):"
$lblSrv.ForeColor = $cMuted
$lblSrv.Location = New-Object System.Drawing.Point(24, 146)
$lblSrv.AutoSize = $true
$form.Controls.Add($lblSrv)

$txtSrv = New-Object System.Windows.Forms.TextBox
$txtSrv.Text = $savedServerUrl
$txtSrv.Location = New-Object System.Drawing.Point(24, 168)
$txtSrv.Size = New-Object System.Drawing.Size(538, 28)
$txtSrv.BackColor = $cInputBg
$txtSrv.ForeColor = $cText
$txtSrv.BorderStyle = "FixedSingle"
$form.Controls.Add($txtSrv)

# Tailscale Auth Key row (optional — for 1-click zero-Share join!)
$lblKey = New-Object System.Windows.Forms.Label
$lblKey.Text = "Ключ сети Tailscale (tskey-auth-... — необязательно, для автоподключения без Share):"
$lblKey.ForeColor = $cMuted
$lblKey.Location = New-Object System.Drawing.Point(24, 206)
$lblKey.AutoSize = $true
$form.Controls.Add($lblKey)

$txtAuthKey = New-Object System.Windows.Forms.TextBox
$txtAuthKey.Text = $TailscaleAuthKeyDefault
$txtAuthKey.Location = New-Object System.Drawing.Point(24, 228)
$txtAuthKey.Size = New-Object System.Drawing.Size(538, 28)
$txtAuthKey.BackColor = $cInputBg
$txtAuthKey.ForeColor = $cText
$txtAuthKey.BorderStyle = "FixedSingle"
$form.Controls.Add($txtAuthKey)

# Checkboxes
$chkDesktop = New-Object System.Windows.Forms.CheckBox
$chkDesktop.Text = "Создать ярлык на Рабочем столе"
$chkDesktop.Checked = $true
$chkDesktop.ForeColor = $cText
$chkDesktop.Location = New-Object System.Drawing.Point(24, 266)
$chkDesktop.AutoSize = $true
$form.Controls.Add($chkDesktop)

$chkLaunch = New-Object System.Windows.Forms.CheckBox
$chkLaunch.Text = "Запустить SeedWave сразу после установки/обновления"
$chkLaunch.Checked = $true
$chkLaunch.ForeColor = $cText
$chkLaunch.Location = New-Object System.Drawing.Point(260, 266)
$chkLaunch.AutoSize = $true
$form.Controls.Add($chkLaunch)

# Progress bar + status
$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = "Готов к работе. Выбери папку и нажми «Установить» или «Обновить»."
$lblStatus.ForeColor = $cMuted
$lblStatus.Location = New-Object System.Drawing.Point(24, 300)
$lblStatus.Size = New-Object System.Drawing.Size(538, 20)
$form.Controls.Add($lblStatus)

$progress = New-Object System.Windows.Forms.ProgressBar
$progress.Location = New-Object System.Drawing.Point(24, 324)
$progress.Size = New-Object System.Drawing.Size(538, 14)
$progress.Minimum = 0
$progress.Maximum = 100
$progress.Value = 0
$form.Controls.Add($progress)

# Log box
$txtLog = New-Object System.Windows.Forms.TextBox
$txtLog.Multiline = $true
$txtLog.ReadOnly = $true
$txtLog.ScrollBars = "Vertical"
$txtLog.Location = New-Object System.Drawing.Point(24, 348)
$txtLog.Size = New-Object System.Drawing.Size(538, 168)
$txtLog.BackColor = $cInputBg
$txtLog.ForeColor = [System.Drawing.Color]::FromArgb(212, 212, 216)
$txtLog.BorderStyle = "FixedSingle"
$txtLog.Font = New-Object System.Drawing.Font("Consolas", 9)
$form.Controls.Add($txtLog)

# Action buttons
$btnInstall = New-Object System.Windows.Forms.Button
$btnInstall.Text = "Установить"
$btnInstall.Location = New-Object System.Drawing.Point(24, 530)
$btnInstall.Size = New-Object System.Drawing.Size(172, 38)
$btnInstall.FlatStyle = "Flat"
$btnInstall.BackColor = if ($isAlreadyInstalled) { $cCard } else { $cAccent }
$btnInstall.ForeColor = $cText
$btnInstall.FlatAppearance.BorderColor = if ($isAlreadyInstalled) { $cBorder } else { $cAccent }
$btnInstall.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnInstall)

$btnUpdate = New-Object System.Windows.Forms.Button
$btnUpdate.Text = "Обновить приложение"
$btnUpdate.Location = New-Object System.Drawing.Point(208, 530)
$btnUpdate.Size = New-Object System.Drawing.Size(196, 38)
$btnUpdate.FlatStyle = "Flat"
$btnUpdate.BackColor = if ($isAlreadyInstalled) { $cAccent } else { $cCard }
$btnUpdate.ForeColor = $cText
$btnUpdate.FlatAppearance.BorderColor = if ($isAlreadyInstalled) { $cAccent } else { $cBorder }
$btnUpdate.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnUpdate)

$btnUninstall = New-Object System.Windows.Forms.Button
$btnUninstall.Text = "Удалить"
$btnUninstall.Location = New-Object System.Drawing.Point(416, 530)
$btnUninstall.Size = New-Object System.Drawing.Size(146, 38)
$btnUninstall.FlatStyle = "Flat"
$btnUninstall.BackColor = $cCard
$btnUninstall.ForeColor = [System.Drawing.Color]::FromArgb(248, 113, 113)
$btnUninstall.FlatAppearance.BorderColor = $cBorder
$btnUninstall.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($btnUninstall)

function Log-Line([string]$msg) {
    $txtLog.AppendText("$msg`r`n")
    $txtLog.SelectionStart = $txtLog.Text.Length
    $txtLog.ScrollToCaret()
    [System.Windows.Forms.Application]::DoEvents()
}

function Set-Step([string]$statusText, [int]$pct) {
    $lblStatus.Text = $statusText
    $progress.Value = [Math]::Max(0, [Math]::Min(100, $pct))
    [System.Windows.Forms.Application]::DoEvents()
}

function Set-UiBusy([bool]$busy) {
    $btnInstall.Enabled = -not $busy
    $btnUpdate.Enabled = -not $busy
    $btnUninstall.Enabled = -not $busy
    $btnBrowse.Enabled = -not $busy
    $txtDir.Enabled = -not $busy
    $txtSrv.Enabled = -not $busy
    $txtAuthKey.Enabled = -not $busy
    [System.Windows.Forms.Application]::DoEvents()
}

function Refresh-PathEnv {
    $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
    $nodeFolder = Join-Path $env:ProgramFiles "nodejs"
    if (Test-Path $nodeFolder) { $env:Path = "$nodeFolder;$env:Path" }
}

function Test-ServerOnline([string]$url, [int]$timeoutSec = 3) {
    try {
        $r = Invoke-WebRequest -Uri "$url/api/network" -UseBasicParsing -TimeoutSec $timeoutSec
        return ($r.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Stop-LocalSeedWaveNode {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*server\index.js*" } |
        ForEach-Object {
            Log-Line "Останавливаю запущенный локальный сервер (PID $($_.ProcessId))..."
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
}

function Run-InstallOrUpdate([bool]$isUpdateMode) {
    $InstallDir = $txtDir.Text.Trim().TrimEnd('\')
    $ServerUrl = $txtSrv.Text.Trim().TrimEnd('/')
    if (-not $InstallDir) {
        [System.Windows.Forms.MessageBox]::Show("Укажи папку установки!", "SeedWave", "OK", "Warning") | Out-Null
        return
    }
    if (-not $ServerUrl.StartsWith("http://") -and -not $ServerUrl.StartsWith("https://")) {
        $ServerUrl = if ($ServerUrl.Contains(":")) { "http://$ServerUrl" } else { "http://${ServerUrl}:3001" }
        $txtSrv.Text = $ServerUrl
    }

    $NodeDir = Join-Path $InstallDir "node"
    $TsExe = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
    $TsIpn = Join-Path $env:ProgramFiles "Tailscale\tailscale-ipn.exe"

    # HOST GUARD: if this PC IS the SeedWave server (installer opened on the host), never kill the running server
    # and never replace shortcuts with a thin client — point them to the host project's Start-SeedWave.bat instead.
    $hostRoot = $null
    try {
        $hi = Invoke-RestMethod -Uri "http://127.0.0.1:3001/api/host-info" -TimeoutSec 2
        if ($hi -and $hi.rootDir -and (Test-Path (Join-Path $hi.rootDir "Start-SeedWave.bat"))) { $hostRoot = [string]$hi.rootDir }
    } catch {}
    if (-not $hostRoot) {
        try {
            $srvHost = ([Uri]$ServerUrl).Host
            $localIps = @(Get-NetIPAddress -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddress }) + @("localhost", "127.0.0.1")
            if ($localIps -contains $srvHost) {
                [System.Windows.Forms.MessageBox]::Show(
                    "Этот ПК и есть сервер SeedWave ($srvHost).`n`nУстановщик нужен только для других компьютеров. Здесь запускай SeedWave через Start-SeedWave.bat в папке проекта — он сам поднимет сервер и откроет приложение.",
                    "SeedWave", "OK", "Information") | Out-Null
                return
            }
        } catch {}
    }
    if ($hostRoot) {
        $hostBat = Join-Path $hostRoot "Start-SeedWave.bat"
        New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
        $hostLauncher = Join-Path $InstallDir "Launch-SeedWave.cmd"
        [System.IO.File]::WriteAllText($hostLauncher, "@echo off`r`ncall `"$hostBat`"`r`n", [System.Text.Encoding]::ASCII)
        try {
            $wsh = New-Object -ComObject WScript.Shell
            $desk = [Environment]::GetFolderPath("Desktop")
            $lnk = $wsh.CreateShortcut((Join-Path $desk "SeedWave.lnk"))
            $lnk.TargetPath = $hostBat
            $lnk.WorkingDirectory = $hostRoot
            $lnk.WindowStyle = 7
            $ico = Join-Path $hostRoot "installer\seedwave.ico"
            if (Test-Path $ico) { $lnk.IconLocation = $ico }
            $lnk.Save()
        } catch {}
        [System.Windows.Forms.MessageBox]::Show(
            "Этот ПК — сервер SeedWave (папка: $hostRoot).`n`nСервер НЕ останавливался. Ярлык SeedWave на рабочем столе теперь запускает сервер и приложение напрямую.",
            "SeedWave", "OK", "Information") | Out-Null
        return
    }

    Set-UiBusy $true
    $txtLog.Clear()
    Log-Line ("=== " + ($(if ($isUpdateMode) { "ОБНОВЛЕНИЕ SEEDWAVE" } else { "УСТАНОВКА SEEDWAVE" })) + " ===")
    Log-Line "Папка: $InstallDir"
    Log-Line "Стартовый сервер: $ServerUrl"

    try {
        New-Item -ItemType Directory -Force -Path $InstallDir, $NodeDir | Out-Null

        # Step 1: Tailscale
        if (-not $isUpdateMode) {
            Set-Step "[1/6] Проверка и установка Tailscale..." 10
            $hasTs = (Get-Command tailscale -ErrorAction SilentlyContinue) -or (Test-Path $TsExe)
            if ($hasTs) {
                Log-Line "[OK] Tailscale уже установлен."
            } else {
                Log-Line "Устанавливаю Tailscale..."
                if (Get-Command winget -ErrorAction SilentlyContinue) {
                    $p = Start-Process winget -ArgumentList "install -e --id Tailscale.Tailscale --accept-package-agreements --accept-source-agreements" -Wait -PassThru
                    Log-Line "winget Tailscale завершён (код $($p.ExitCode))."
                } else {
                    $msi = Join-Path $env:TEMP "tailscale-setup.msi"
                    Invoke-WebRequest -Uri "https://pkgs.tailscale.com/stable/tailscale-setup-latest-amd64.msi" -OutFile $msi
                    Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /passive" -Wait
                    Remove-Item $msi -Force -ErrorAction SilentlyContinue
                }
                Refresh-PathEnv
            }

            # Step 2: Node.js
            Set-Step "[2/6] Проверка и установка Node.js..." 25
            Refresh-PathEnv
            $hasNode = (Get-Command node -ErrorAction SilentlyContinue) -or (Test-Path (Join-Path $env:ProgramFiles "nodejs\node.exe"))
            if ($hasNode) {
                Log-Line "[OK] Node.js уже установлен."
            } else {
                Log-Line "Устанавливаю Node.js LTS..."
                if (Get-Command winget -ErrorAction SilentlyContinue) {
                    $p = Start-Process winget -ArgumentList "install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements" -Wait -PassThru
                    Log-Line "winget Node.js завершён (код $($p.ExitCode))."
                    Refresh-PathEnv
                } else {
                    Log-Line "[!] Не найден winget — установи Node.js вручную с https://nodejs.org"
                }
            }
        } else {
            Refresh-PathEnv
            Set-Step "[1/4] Остановка старой версии узла..." 20
        }

        # Step 3: Tailscale connectivity (instant zero-click auto-join if Reusable Auth Key is provided!)
        Set-Step "Подключение к сети SeedWave..." 40
        $activeAuthKey = $txtAuthKey.Text.Trim()
        if (Test-Path $TsExe) {
            if ($activeAuthKey -and $activeAuthKey.StartsWith("tskey-")) {
                Log-Line "Автоподключение к сети Tailscale по ключу (без входа и без Share)..."
                if (Test-Path $TsIpn) { Start-Process $TsIpn }
                Start-Sleep -Seconds 2
                Start-Process $TsExe -ArgumentList "up --authkey=`"$activeAuthKey`" --unattended" -Wait -WindowStyle Hidden
                Start-Sleep -Seconds 2
                Log-Line "[OK] ПК автоматически добавлен в общую сеть SeedWave!"
            } else {
                & $TsExe status *> $null
                if ($LASTEXITCODE -ne 0) {
                    Log-Line "Запускаю Tailscale — войди в аккаунт в открывшемся окне..."
                    if (Test-Path $TsIpn) { Start-Process $TsIpn }
                    Start-Sleep -Seconds 3
                    Start-Process $TsExe -ArgumentList "up" -Wait
                }
            }
        }

        if (-not (Test-ServerOnline $ServerUrl 3)) {
            Log-Line "Открываю приглашение Tailscale в браузере — нажми Accept!"
            Start-Process $InviteUrl
            for ($i = 1; $i -le 30; $i++) {
                Set-Step "Ожидание подтверждения Tailscale ($($i * 2) сек)..." (40 + [Math]::Min(15, [int]($i / 2)))
                Start-Sleep -Seconds 2
                if (Test-ServerOnline $ServerUrl 2) {
                    Log-Line "[OK] Связь со стартовым сервером установлена!"
                    break
                }
            }
        } else {
            Log-Line "[OK] Стартовый сервер $ServerUrl доступен!"
        }

        # Step 4: Download & extract latest node bundle (preserves server/data/!)
        Stop-LocalSeedWaveNode
        Set-Step "Скачивание последней версии SeedWave..." 62
        $bundleOk = $false
        $zipFile = Join-Path $env:TEMP "seedwave-node.zip"
        try {
            Invoke-WebRequest -Uri "$ServerUrl/api/download/node-bundle" -OutFile $zipFile -TimeoutSec 60
            Log-Line "[OK] Архив SeedWave скачан, распаковываю в $NodeDir..."
            Expand-Archive -Path $zipFile -DestinationPath $NodeDir -Force
            Remove-Item $zipFile -Force -ErrorAction SilentlyContinue

            $dataDir = Join-Path $NodeDir "server\data"
            New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
            $peersFile = Join-Path $dataDir "cluster_peers.json"
            if (-not (Test-Path $peersFile)) {
                Set-Content -Path $peersFile -Value "[`"$ServerUrl`"]" -Encoding UTF8
            }

            Set-Step "Установка зависимостей сервера (express, ws)..." 78
            if (Get-Command npm.cmd -ErrorAction SilentlyContinue) {
                Push-Location $NodeDir
                $npmProc = Start-Process npm.cmd -ArgumentList "install --omit=dev --no-audit --no-fund" -Wait -PassThru -WindowStyle Hidden
                Pop-Location
                if ($npmProc.ExitCode -eq 0) {
                    $bundleOk = $true
                    Log-Line "[OK] Зависимости сервера готовы (личные данные в server\data сохранены)."
                } else {
                    Log-Line "[!] npm завершился с кодом $($npmProc.ExitCode)."
                }
            } else {
                Log-Line "[!] npm не найден в PATH — настрою прямое подключение к $ServerUrl."
            }
        } catch {
            Log-Line "[!] Ошибка скачивания архива: $($_.Exception.Message)"
        }

        # Step 5: Open Windows Firewall TCP 3001 so phones, TVs and other PCs can connect to this node
        Set-Step "Настройка брандмауэра Windows (порт 3001)..." 84
        $fwRuleExists = $false
        try {
            $existingFw = Get-NetFirewallRule -DisplayName "SeedWave P2P Server (TCP 3001)" -ErrorAction SilentlyContinue
            if ($existingFw) { $fwRuleExists = $true }
        } catch {}
        if (-not $fwRuleExists) {
            Log-Line "Открываю порт 3001 в брандмауэре Windows (нажми «Да» в окне UAC, если появится)..."
            try {
                Start-Process -FilePath "netsh.exe" `
                    -ArgumentList 'advfirewall firewall add rule name="SeedWave P2P Server (TCP 3001)" dir=in action=allow protocol=TCP localport=3001 profile=any' `
                    -Verb RunAs -Wait -WindowStyle Hidden
                Log-Line "[OK] Порт 3001 открыт в брандмауэре Windows (Wi-Fi + Tailscale)!"
            } catch {
                Log-Line "[!] Не удалось открыть порт 3001 автоматически (возможно, отменён запрос прав)."
            }
        } else {
            Log-Line "[OK] Порт 3001 уже открыт в брандмауэре Windows."
        }

        # Step 6: Launcher + self-copy for future updates
        Set-Step "Создание запускателя и ярлыков..." 92
        $launcherPath = Join-Path $InstallDir "Launch-SeedWave.cmd"
        if ($bundleOk) {
            $launcherContent = @"
@echo off
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "NODE_DIR=$NodeDir"
curl.exe -s -m 2 --noproxy "*" -o nul http://127.0.0.1:3001/api/network >nul 2>&1
if errorlevel 1 (
  start "SeedWave Node" /min cmd /k "cd /d `"%NODE_DIR%`" && node server\index.js"
  for /l %%i in (1,1,45) do (
    curl.exe -s -m 2 --noproxy "*" -o nul http://127.0.0.1:3001/api/network >nul 2>&1 && goto sw_ready
    timeout /t 1 /nobreak >nul
  )
)
:sw_ready
set "URL=http://localhost:3001"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "CHROME86=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE64=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "PROFILE=%LOCALAPPDATA%\SeedWaveDesktopProfile"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%CHROME86%" ( start "" "%CHROME86%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%EDGE64%" ( start "" "%EDGE64%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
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
set "PROFILE=%LOCALAPPDATA%\SeedWaveDesktopProfile"
if exist "%CHROME%" ( start "" "%CHROME%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%CHROME86%" ( start "" "%CHROME86%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%EDGE%" ( start "" "%EDGE%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
if exist "%EDGE64%" ( start "" "%EDGE64%" --app=%URL% --user-data-dir="%PROFILE%" --window-size=1120,700 --window-position=220,120 & exit /b )
start "" "%URL%"
"@
        }
        [System.IO.File]::WriteAllText($launcherPath, ($launcherContent -replace "`r?`n", "`r`n"), [System.Text.Encoding]::ASCII)

        # Save installer copy into InstallDir so user can update anytime from Start Menu
        if ($env:BAT_FILE -and (Test-Path $env:BAT_FILE)) {
            $savedSetup = Join-Path $InstallDir "SeedWave-Setup.bat"
            if ($env:BAT_FILE -ne $savedSetup) {
                Copy-Item -LiteralPath $env:BAT_FILE -Destination $savedSetup -Force -ErrorAction SilentlyContinue
            }
        }

        # Save settings in Registry
        New-Item -Path $RegPath -Force | Out-Null
        Set-ItemProperty -Path $RegPath -Name "InstallDir" -Value $InstallDir
        Set-ItemProperty -Path $RegPath -Name "ServerUrl" -Value $ServerUrl

        # Shortcuts
        $ws = New-Object -ComObject WScript.Shell
        $startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
        $targets = @($startMenu)
        if ($chkDesktop.Checked) { $targets += [Environment]::GetFolderPath("Desktop") }
        $iconPath = Join-Path $InstallDir "installer\seedwave.ico"
        foreach ($d in $targets) {
            $sc = $ws.CreateShortcut((Join-Path $d "SeedWave.lnk"))
            $sc.TargetPath = $launcherPath
            $sc.WorkingDirectory = $InstallDir
            $sc.Description = "SeedWave P2P Music"
            $sc.WindowStyle = 7
            if (Test-Path $iconPath) { $sc.IconLocation = "$iconPath,0" }
            $sc.Save()
        }
        # Updater shortcut in Start Menu
        $savedSetupPath = Join-Path $InstallDir "SeedWave-Setup.bat"
        if (Test-Path $savedSetupPath) {
            $scUp = $ws.CreateShortcut((Join-Path $startMenu "Обновить SeedWave.lnk"))
            $scUp.TargetPath = $savedSetupPath
            $scUp.WorkingDirectory = $InstallDir
            $scUp.Description = "Обновить или удалить SeedWave"
            $scUp.WindowStyle = 7
            $scUp.Save()
        }

        Set-Step "Готово!" 100
        $lblBadge.Text = "Установлен в $InstallDir"
        $lblBadge.ForeColor = $cGreen
        Log-Line "[OK] Готово! Ярлык «SeedWave» создан, а в меню «Пуск» добавлен «Обновить SeedWave»."

        if ($chkLaunch.Checked) {
            Log-Line "Запускаю SeedWave..."
            Start-Process -FilePath $launcherPath -WindowStyle Minimized
        }
        [System.Windows.Forms.MessageBox]::Show(
            $(if ($isUpdateMode) { "SeedWave успешно обновлён! Все твои треки и аккаунты сохранены." } else { "SeedWave успешно установлен в:`n$InstallDir" }),
            "SeedWave",
            "OK",
            "Information"
        ) | Out-Null
    } catch {
        Log-Line "[ОШИБКА] $($_.Exception.Message)"
        Set-Step "Произошла ошибка — смотри лог ниже." 0
        [System.Windows.Forms.MessageBox]::Show("Ошибка: $($_.Exception.Message)", "SeedWave", "OK", "Error") | Out-Null
    } finally {
        Set-UiBusy $false
    }
}

$btnInstall.Add_Click({ Run-InstallOrUpdate $false })
$btnUpdate.Add_Click({ Run-InstallOrUpdate $true })
$btnUninstall.Add_Click({
    $InstallDir = $txtDir.Text.Trim().TrimEnd('\')
    $ans = [System.Windows.Forms.MessageBox]::Show(
        "Удалить SeedWave из папки:`n$InstallDir?`n(Tailscale и Node.js удаляться не будут)",
        "Удаление SeedWave",
        "YesNo",
        "Question"
    )
    if ($ans -ne [System.Windows.Forms.DialogResult]::Yes) { return }
    Set-UiBusy $true
    $txtLog.Clear()
    Set-Step "Удаление SeedWave..." 40
    Stop-LocalSeedWaveNode
    $desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "SeedWave.lnk"
    $startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
    Remove-Item $desktopLnk, (Join-Path $startMenu "SeedWave.lnk"), (Join-Path $startMenu "Обновить SeedWave.lnk") -Force -ErrorAction SilentlyContinue
    if (Test-Path $InstallDir) {
        Remove-Item -LiteralPath $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Remove-Item -Path $RegPath -Recurse -Force -ErrorAction SilentlyContinue
    Set-Step "SeedWave удалён." 100
    Log-Line "[OK] SeedWave и ярлыки успешно удалены."
    $lblBadge.Text = "Не установлен"
    $lblBadge.ForeColor = $cAccent
    Set-UiBusy $false
})

$form.Add_Shown({
    $form.TopMost = $true
    $form.Activate()
    $form.TopMost = $false
})
[void]$form.ShowDialog()
