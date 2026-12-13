# Computer Use 外掛安全卸載腳本：還原 Antigravity 捷徑除錯參數（若未與 agy-powertools 共存）並清理按需目標暫存檔與舊版規則檔。
param(
    [string]$PluginDir = (Join-Path $env:USERPROFILE ".gemini\config\plugins\computer-use"),
    [switch]$KeepSettings
)

$ErrorActionPreference = "Continue"

Write-Host ""
Write-Host "=== Antigravity Computer Use Uninstaller ===" -ForegroundColor Cyan

# 1. 安全還原 Antigravity 捷徑參數（若偵測到 agy-powertools 則自動跳過以免影響共存外掛）
$launcherMjs = Join-Path $PluginDir "sidecars\control-panel\lib\launcher.mjs"
if ((Get-Command node -ErrorAction SilentlyContinue) -and (Test-Path $launcherMjs)) {
    Write-Host "Checking Antigravity shortcut restoration..." -ForegroundColor Yellow
    $js = "import { pathToFileURL } from 'node:url'; const { restoreAntigravityShortcuts } = await import(pathToFileURL(process.argv[1]).href); console.log(JSON.stringify(restoreAntigravityShortcuts()));"
    $out = & node --input-type=module -e $js -- $launcherMjs 2>&1
    Write-Host "Shortcut restore result: $out" -ForegroundColor Gray
}

# 2. 清理舊版自動產生的 chrome-tab-*.md 規則檔
$proxy = Join-Path $PluginDir "bin\cua_window_glow_proxy.py"
$dataDir = Join-Path $env:USERPROFILE ".gemini\antigravity\plugin_data\computer-use"
$ledger = Join-Path $dataDir "owned-rules.json"
if (Test-Path -LiteralPath $ledger) {
    if (-not (Test-Path -LiteralPath $proxy)) { throw "Cleanup helper not found. Keeping plugin data." }
    $cleaned = $false
    if (Get-Command py -ErrorAction SilentlyContinue) {
        & py -3 -B $proxy --cleanup-owned-rules
        $cleaned = ($LASTEXITCODE -eq 0)
    }
    if (-not $cleaned -and (Get-Command python -ErrorAction SilentlyContinue)) {
        & python -B $proxy --cleanup-owned-rules
        $cleaned = ($LASTEXITCODE -eq 0)
    }
    if (-not $cleaned) { throw "Rule cleanup failed. Keeping plugin data." }
}

# 3. 清理 plugin_data/computer-use（若指定 -KeepSettings 則保留 settings.json）
if (Test-Path $dataDir) {
    if ($KeepSettings) {
        Get-ChildItem -Path $dataDir -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "settings.json" } | ForEach-Object {
            Remove-Item -Path $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
        }
        Write-Host "Cleaned temporary data while keeping settings.json." -ForegroundColor Green
    } else {
        Remove-Item -Path $dataDir -Recurse -Force -ErrorAction SilentlyContinue
        Write-Host "Cleaned plugin_data/computer-use." -ForegroundColor Green
    }
}

Write-Host "Done. You may remove '$PluginDir' if you wish to completely uninstall the plugin files." -ForegroundColor Green
