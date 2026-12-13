# Computer Use 外掛一鍵更新腳本：透過 git pull 拉取最新版本並可選配升級 cua-driver
param(
    [string]$PluginDir = (Join-Path $env:USERPROFILE ".gemini\config\plugins\computer-use"),
    [string]$Branch = "main",
    [ValidateSet("plugin","driver","all")]
    [string]$Mode = "plugin",
    [switch]$UpgradeDriver,
    [switch]$SkipDoctor
)

$ErrorActionPreference = "Stop"

if ($UpgradeDriver -or (-not $PSBoundParameters.ContainsKey("Mode") -and $env:CUA_UPGRADE_DRIVER -eq "1")) { $Mode = "all" }

Write-Host "=== Antigravity Computer Use Updater ===" -ForegroundColor Cyan

if ($Mode -ne "driver") {
    if (-not (Test-Path (Join-Path $PluginDir ".git"))) {
        throw "Plugin directory '$PluginDir' is not a git repository. Run scripts/install.ps1 to convert it to a git-managed install."
    }

    $currentBranch = (& git -C $PluginDir branch --show-current)
    if ($LASTEXITCODE -ne 0 -or $currentBranch -cne $Branch) { throw "Expected branch '$Branch', found '$currentBranch'. No changes made." }
    $dirty = (& git -C $PluginDir status --porcelain)
    if ($LASTEXITCODE -ne 0) { throw "Unable to check the plugin working tree." }
    if ($dirty) {
        Write-Host "Local uncommitted changes detected in ${PluginDir}:" -ForegroundColor Yellow
        $dirty | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
        throw "Aborting update to protect your local changes. Please commit or 'git stash' them first."
    }

    $beforeRev = (& git -C $PluginDir rev-parse --short HEAD)
    if ($LASTEXITCODE -ne 0) { throw "Unable to identify the installed revision." }
    Write-Host "Current revision: $beforeRev"
    Write-Host "Fetching latest updates from origin/$Branch..." -ForegroundColor Cyan
    & git -C $PluginDir fetch --tags origin
    if ($LASTEXITCODE -ne 0) { throw "Unable to fetch updates from origin." }

    $behindCount = (& git -C $PluginDir rev-list --count "HEAD..origin/$Branch")
    if ($LASTEXITCODE -ne 0) { throw "Unable to compare HEAD with origin/$Branch." }
    if ([int]$behindCount -gt 0) {
        Write-Host "Incoming commits ($behindCount):" -ForegroundColor Green
        & git -C $PluginDir log --oneline "HEAD..origin/$Branch"
        & git -C $PluginDir pull --ff-only origin $Branch
        if ($LASTEXITCODE -ne 0) { throw "Could not fast-forward to origin/$Branch. Review the local branch before retrying." }
        $afterRev = (& git -C $PluginDir rev-parse --short HEAD)
        if ($LASTEXITCODE -ne 0) { throw "Unable to verify the revision after updating." }
        Write-Host "Updated successfully: $beforeRev -> $afterRev" -ForegroundColor Green
    } else {
        Write-Host "No incoming commits from origin/$Branch (installed revision $beforeRev)." -ForegroundColor Green
    }
}

if ($Mode -ne "plugin") {
    Write-Host ""
    Write-Host "Upgrading cua-driver binary..." -ForegroundColor Cyan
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
}

if (-not $SkipDoctor) {
    $doctorScript = Join-Path $PluginDir "scripts\doctor.ps1"
    if (Test-Path $doctorScript) {
        & $doctorScript -PluginDir $PluginDir
        if ($LASTEXITCODE -ne 0) { throw "Update finished, but the environment check reported a failure." }
    }
}

Write-Host ""
Write-Host "To load the updated Sidecar and MCP processes, quit Antigravity and reopen it from its debug-enabled shortcut." -ForegroundColor DarkGray
