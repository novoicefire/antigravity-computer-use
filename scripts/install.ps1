# Computer Use 外掛一鍵自動安裝腳本：自動檢查並補齊相依環境、Clone/更新外掛至 Antigravity 並執行健檢
& {
    param(
        [string]$RepoUrl = "https://github.com/novoicefire/antigravity-computer-use.git",
        [string]$Branch = "main",
        [string]$PluginDir = (Join-Path $env:USERPROFILE ".gemini\config\plugins\computer-use"),
        [switch]$SkipWinget,
        [switch]$SkipDoctor
    )

    $ErrorActionPreference = "Stop"

    if ($env:CUA_REPO_URL) { $RepoUrl = $env:CUA_REPO_URL }
    if ($env:CUA_BRANCH) { $Branch = $env:CUA_BRANCH }
    if ($env:CUA_PLUGIN_DIR) { $PluginDir = $env:CUA_PLUGIN_DIR }
    if ($env:CUA_SKIP_WINGET -eq "1") { $SkipWinget = $true }
    if ($env:CUA_SKIP_DOCTOR -eq "1") { $SkipDoctor = $true }

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machinePath;$userPath"
}

function Install-WingetPackage {
    param([string]$Id, [string]$DisplayName)
    if ($SkipWinget) {
        Write-Warning "$DisplayName is missing and SkipWinget is enabled. Please install '$Id' manually."
        return $false
    }
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if (-not $winget) {
        Write-Warning "winget is not available. Please install $DisplayName manually."
        return $false
    }
    Write-Host "Installing $DisplayName via winget ($Id)..." -ForegroundColor Yellow
    & winget install --id $Id -e --source winget --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) { throw "winget failed for $Id ($LASTEXITCODE)" }
    Refresh-SessionPath
    return $true
}

function Find-CuaDriver {
    $candidates = @(
        $env:CUA_DRIVER_BIN,
        (Join-Path $env:LOCALAPPDATA "Programs\Cua\cua-driver\bin\cua-driver.exe"),
        (Join-Path $env:USERPROFILE "scoop\apps\cua-driver\current\cua-driver.exe")
    )
    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }
    $cmd = Get-Command cua-driver -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host " Antigravity Computer Use Plugin - Automated Setup" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

if ($env:OS -ne "Windows_NT") {
    throw "This installer currently supports Windows 10/11 only."
}

# Step 1: Ensure Git
Write-Step "1/5 Checking Git..."
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Install-WingetPackage -Id "Git.Git" -DisplayName "Git" | Out-Null
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git is required to install and update this plugin. Please install Git and re-run."
}
Write-Host ("Git ready: " + ((& git --version) -join " ")) -ForegroundColor Green

# Step 2: Ensure Python 3 (with py launcher)
Write-Step "2/5 Checking Python 3 (py -3)..."
$hasPy3 = $false
if (Get-Command py -ErrorAction SilentlyContinue) {
    $null = & py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" 2>&1
    if ($LASTEXITCODE -eq 0) { $hasPy3 = $true }
}
if (-not $hasPy3) {
    Install-WingetPackage -Id "Python.Python.3.12" -DisplayName "Python 3.12" | Out-Null
    if (Get-Command py -ErrorAction SilentlyContinue) {
        $null = & py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" 2>&1
        if ($LASTEXITCODE -eq 0) { $hasPy3 = $true }
    }
}
if ($hasPy3) {
    Write-Host ("Python ready: " + ((& py -3 --version) -join " ")) -ForegroundColor Green
} else {
    throw "Python 3.10+ with py -3 is required. Reopen the terminal after installation."
}

# Step 3: Ensure Node.js / npx (for chrome-devtools-mcp)
Write-Step "3/5 Checking Node.js / npx..."
function Test-NodeRuntime {
    if (-not (Get-Command npx -ErrorAction SilentlyContinue) -or -not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    & node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exitCode=Number(major<22 || (major===22 && minor<15) || typeof WebSocket!=='function')"
    return $LASTEXITCODE -eq 0
}
if (-not (Test-NodeRuntime)) {
    Install-WingetPackage -Id "OpenJS.NodeJS.LTS" -DisplayName "Node.js LTS" | Out-Null
}
if (Test-NodeRuntime) {
    Write-Host ("Node.js ready: " + ((& node --version) -join " ")) -ForegroundColor Green
} else {
    throw "Node.js 22.15+ with WebSocket and npx is required."
}

# Step 4: Ensure cua-driver
Write-Step "4/5 Checking cua-driver..."
$cuaBin = Find-CuaDriver
if (-not $cuaBin) {
    Write-Host "Installing cua-driver via official installer (CUA_DRIVER_NO_CONNECT=1)..." -ForegroundColor Yellow
    $prevNoConnect = $env:CUA_DRIVER_NO_CONNECT
    $env:CUA_DRIVER_NO_CONNECT = "1"
    try {
        Invoke-RestMethod "https://raw.githubusercontent.com/trycua/cua/main/libs/cua-driver/scripts/install.ps1" | Invoke-Expression
    } finally {
        if ($null -eq $prevNoConnect) {
            Remove-Item Env:\CUA_DRIVER_NO_CONNECT -ErrorAction SilentlyContinue
        } else {
            $env:CUA_DRIVER_NO_CONNECT = $prevNoConnect
        }
    }
    Refresh-SessionPath
    $cuaBin = Find-CuaDriver
}
if ($cuaBin) {
    Write-Host ("cua-driver ready: " + ((& $cuaBin --version 2>&1) -join " ") + " ($cuaBin)") -ForegroundColor Green
} else {
    Write-Warning "cua-driver installation could not be verified automatically. Check your network and retry."
}

# Step 5: Clone or update the plugin directly into Antigravity's plugin folder
Write-Step "5/5 Installing plugin into $PluginDir..."
$isFirstInstall = -not (Test-Path -LiteralPath (Join-Path $PluginDir "plugin.json") -PathType Leaf)
$pluginsRoot = Split-Path -Parent $PluginDir
if (-not (Test-Path $pluginsRoot)) {
    New-Item -ItemType Directory -Path $pluginsRoot -Force | Out-Null
}

if (Test-Path (Join-Path $PluginDir ".git")) {
    Write-Host "Existing git-tracked plugin detected. Updating with git pull --ff-only..." -ForegroundColor Yellow
    $currentBranch = (& git -C $PluginDir branch --show-current)
    if ($LASTEXITCODE -ne 0 -or $currentBranch -cne $Branch) { throw "Expected branch '$Branch', found '$currentBranch'. No changes made." }
    $dirty = (& git -C $PluginDir status --porcelain)
    if ($LASTEXITCODE -ne 0) { throw "Unable to check the existing plugin working tree." }
    if ($dirty) {
        Write-Warning "Local uncommitted changes detected in $PluginDir. Skipping git pull to protect your edits."
    } else {
        & git -C $PluginDir fetch --tags origin
        if ($LASTEXITCODE -ne 0) { throw "Unable to fetch updates from origin." }
        & git -C $PluginDir pull --ff-only origin $Branch
        if ($LASTEXITCODE -ne 0) { throw "Could not fast-forward the existing plugin to origin/$Branch." }
    }
} elseif (Test-Path $PluginDir) {
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $backupDir = "$PluginDir.backup-$stamp"
    Write-Host "Existing non-git folder detected. Backing up to $backupDir..." -ForegroundColor Yellow
    Move-Item -Path $PluginDir -Destination $backupDir
    & git clone --branch $Branch $RepoUrl $PluginDir
    if ($LASTEXITCODE -ne 0) { throw "Unable to clone Computer Use. The previous folder is at '$backupDir'." }
} else {
    & git clone --branch $Branch $RepoUrl $PluginDir
    if ($LASTEXITCODE -ne 0) { throw "Unable to clone Computer Use." }
}

# Patch Antigravity shortcuts with --remote-debugging-port=0 for live @ mention & Sidecar integration
$launcherMjs = Join-Path $PluginDir "sidecars\control-panel\lib\launcher.mjs"
if ((Get-Command node -ErrorAction SilentlyContinue) -and (Test-Path $launcherMjs)) {
    Write-Host "Ensuring Antigravity shortcuts include --remote-debugging-port=0..." -ForegroundColor Yellow
    $js = "import { pathToFileURL } from 'node:url'; const { patchAntigravityShortcuts } = await import(pathToFileURL(process.argv[1]).href); console.log(JSON.stringify(await patchAntigravityShortcuts()));"
    $patchOut = (& node --input-type=module -e $js -- $launcherMjs 2>&1) -join " "
    Write-Host "Shortcut patch: $patchOut" -ForegroundColor Gray
}

# Run doctor
if (-not $SkipDoctor) {
    $doctorScript = Join-Path $PluginDir "scripts\doctor.ps1"
    if (Test-Path $doctorScript) {
        & $doctorScript -PluginDir $PluginDir
        if ($LASTEXITCODE -ne 0) { throw "Plugin files are in place, but the environment check reported a failure." }
    }
}

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Green
Write-Host " Setup Complete!" -ForegroundColor Green
Write-Host "=====================================================" -ForegroundColor Green
Write-Host "Finish setup in Antigravity"
Write-Host "  1. Fully quit Antigravity, reopen it from the debug-enabled shortcut, then check that Computer Use is enabled in Plugins."
Write-Host "  2. Open Computer Use -> Environment Check to verify native integration."
Write-Host "  3. To use Chrome tabs, enable remote debugging in Chrome 144+ at chrome://inspect/#remote-debugging."
Write-Host "     Open Computer Use -> Live Targets -> Connect Chrome. The plugin clicks Allow on the remote-debugging dialog."

    $tutorialSkill = Join-Path $PluginDir "skills\computer-use-guide\SKILL.md"
    if ($isFirstInstall -and (Test-Path -LiteralPath $tutorialSkill -PathType Leaf)) {
        Write-Host ""
        Write-Host "First-install tutorial command: /computer-use-guide"
    }
    Write-Host ""
} @args
