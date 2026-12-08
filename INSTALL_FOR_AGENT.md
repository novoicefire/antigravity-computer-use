<!-- Computer Use 在 Antigravity 的安裝、啟用與驗證手冊 -->
# Automated Installation Guide for Antigravity Agents

If a user asked you to install, set up, or update the **`computer-use`** plugin from `https://github.com/novoicefire/antigravity-computer-use`, use the following v2 installation and verification steps.

## Prerequisites & Safety Rules
- Target OS: **Windows 10 or 11** with Google Antigravity installed. The installer uses `winget` for missing dependencies. Node.js 22.15+ LTS is recommended. Chrome 144 or later is required for the Chrome tab integration.
- Do **NOT** create an NTFS junction or symlink for `~/.gemini/config/plugins/computer-use` — Antigravity's plugin loader skips junctions. Clone directly into the real directory `%USERPROFILE%\.gemini\config\plugins\computer-use`.
- Do **NOT** hand-edit `~/.gemini/config/config.json` to enable plugins; direct the user to `[computer-use](customization://computer-use)` if toggling is needed.
- Always run `cua-driver` installer with `CUA_DRIVER_NO_CONNECT=1` so it does not prompt interactively.

## Step 1 — Run the installer
Run the following PowerShell command via `run_command`:

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

What this script automatically performs:
1. Checks and installs **Git**, **Python 3.12 (`py -3`)**, and **Node.js LTS (`npx`)** via `winget` if missing.
2. Checks and installs **`cua-driver`** (`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`) with `CUA_DRIVER_NO_CONNECT=1`.
3. Clones the repository into `%USERPROFILE%\.gemini\config\plugins\computer-use`. An existing Git install is eligible for a fast-forward update when its working tree is clean. The script renames an existing non-Git folder as a backup.
4. Patches available Antigravity shortcuts to enable the app's local DevTools connection, then runs `scripts/doctor.ps1`. Review its reported dependencies and any shortcut warnings. The Chrome port-file check alone cannot verify that Chrome approved the connection.

After installation succeeds, check the installer output for `First-install tutorial command: /computer-use-guide`. If present, include a brief invitation in your first reply to the user. Ask whether they would like the Computer Use tutorial and tell them to send `/computer-use-guide` in Antigravity if they do. If Antigravity still needs to be relaunched to load the plugin, give that step before the command. Keep the tutorial for the conversation in which the user requests it. For example, in Traditional Chinese:

> Computer Use 已安裝。想看看使用教學嗎？重開 Antigravity 後，在對話框輸入 `/computer-use-guide` 並送出即可。

If `py -3` still fails, install the launcher with `winget install --id Python.Python.3.12 -e` and verify `py -3 --version` in a new PowerShell session.

## Step 2 — Activate and verify in Antigravity

1. Ask the user to fully quit Antigravity and launch it from the patched shortcut. They can check [computer-use](customization://computer-use) on the Plugins page and enable it if necessary.
2. Open Computer Use from the left sidebar or add it with **+ → Computer Use** on the right. Use **Environment Check** (環境健檢) to verify the Antigravity connection. If needed, use **Repair Debugging Shortcuts** (修補除錯埠捷徑) in the right panel and relaunch from the patched shortcut.
3. When the `cua-driver` MCP is available, run `health_report` and `list_windows` with session `agy-cursor` to verify Windows support.

## Step 3 — Connect to Chrome when needed

1. In the Chrome profile the user normally uses, open `chrome://inspect/#remote-debugging` and enable remote debugging.
2. Open **Computer Use → Live Targets → Connect Chrome** (即時目標 → 連線 Chrome). The plugin clicks **允許** / **Allow** on Chrome's remote-debugging dialog. If the dialog is still there, ask the user to click it once.
3. Verify that Chrome tabs appear in Live Targets or in the chat field's `@cu:` picker. If verifying the MCP connection, call `chrome-devtools` `list_pages`. That call can raise the same dialog; the plugin clicks **允許** while the call is waiting. Do not click any other Chrome permission prompt.

## Future updates

Use **Computer Use → Environment Check → Update Plugin** (環境健檢 → 立即更新外掛), or run the updater in PowerShell.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1"
```

Pass `-UpgradeDriver` to upgrade `cua-driver` as part of the same operation. If the install has local changes, review them before retrying. After fetching an update, fully quit Antigravity and launch it from the patched shortcut to load the new Sidecar and MCP processes.
