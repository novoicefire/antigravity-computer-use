<!-- Computer Use Automated Installation Guide for Antigravity Agents (English) -->
**English** | [繁體中文](../INSTALL_FOR_AGENT.md)

# Automated Installation Guide for Antigravity Agents

If a user asked you to install, set up, or update the **`computer-use`** plugin from `https://github.com/novoicefire/antigravity-computer-use`, follow these steps.

## Prerequisites & Safety Rules
- Target OS: **Windows 10 or 11** with Google Antigravity installed. The installer uses `winget` for missing dependencies. Node.js 22.15+ with WebSocket support and Python 3.10+ are required. Chrome 144 or later is required for Chrome tab integration.
- Do **NOT** create an NTFS junction or symlink for `~/.gemini/config/plugins/computer-use` — Antigravity's plugin loader skips junctions. Clone directly into `%USERPROFILE%\.gemini\config\plugins\computer-use`.
- Do **NOT** hand-edit `~/.gemini/config/config.json` to enable plugins; direct the user to `[computer-use](customization://computer-use)` if toggling is needed.
- Always run the `cua-driver` installer with `CUA_DRIVER_NO_CONNECT=1` so it does not prompt interactively.

## Copyable Prompt for Antigravity

> Please read https://github.com/novoicefire/antigravity-computer-use/blob/main/docs/INSTALL_AGENT_EN.md and follow it to install, configure, and verify the computer-use plugin on this machine. Keep my other plugins and chat history intact, and do not force-quit the active client; report the health check results and let me know if a restart is needed.

## Step 1 — Run the installer
Run the following PowerShell command via `run_command`:

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

What this script automatically performs:
1. Checks and installs **Git**, **Python 3.12 (`py -3`)**, and **Node.js LTS (`npx`)** via `winget` if missing.
2. Checks and installs **`cua-driver`** (`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`) with `CUA_DRIVER_NO_CONNECT=1`.
3. Clones the repository into `%USERPROFILE%\.gemini\config\plugins\computer-use`. An existing clean Git install is updated via `git pull --ff-only`; non-Git folders are backed up first.
4. Patches available Antigravity shortcuts with `--remote-debugging-port=0`, then runs `scripts/doctor.ps1`. Review its output and any shortcut warnings.

After installation succeeds, check the output for `First-install tutorial command: /computer-use-guide`. If present, invite the user to send `/computer-use-guide` after restarting Antigravity if they would like a walkthrough.

If `py -3` still fails, install the launcher with `winget install --id Python.Python.3.12 -e` and verify `py -3 --version` in a new PowerShell session.

## Step 2 — Activate and verify in Antigravity

1. Ask the user to fully quit Antigravity and launch it from the patched shortcut (never force-quit the client hosting the active session). They can check `[computer-use](customization://computer-use)` on the Plugins page if needed.
2. Open **Computer Use** from the left sidebar or add it with **+ → Computer Use** on the right. Use **System & Updates** (right pane: **System**) to verify the Antigravity connection. If needed, click **Repair Shortcuts** and relaunch from the patched shortcut.
3. When the `cua-driver` MCP is available, run `health_report` and `list_windows` with `session: "agy-cursor"` to verify Windows support.

## Step 3 — Connect to Chrome when needed

1. In the Chrome profile the user normally uses, open `chrome://inspect/#remote-debugging` and enable remote debugging.
2. Open **Computer Use → Live Targets → Connect Chrome**. The plugin clicks **Allow** / **允許** on Chrome's remote-debugging dialog in the background. If the dialog remains visible, ask the user to click it once.
3. Verify that Chrome tabs appear in Live Targets or in the chat field's `@cu:` picker. When verifying `chrome-devtools` `list_pages`, the plugin similarly clicks **Allow** on the remote-debugging dialog while waiting (and never clicks any other Chrome permission prompt).

## Future updates & uninstall

Use **Computer Use → System & Updates → Check Updates**, or run in PowerShell:

```powershell
# Update plugin only (or pass -Mode driver for cua-driver only, -Mode all for both)
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode plugin
```

Legacy `-UpgradeDriver` is also supported (equivalent to `-Mode all`). After updating, fully quit Antigravity and launch from the patched shortcut to load the new Sidecar and MCP processes. Run `scripts/uninstall.ps1` (optionally with `-KeepSettings`) to cleanly restore unshared shortcuts and remove temporary data.
