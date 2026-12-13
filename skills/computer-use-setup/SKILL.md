---
name: computer-use-setup
description: Set up and troubleshoot Computer Use in Antigravity, including the v2 control panel, Windows background controls, Chrome connection approval, and plugin updates.
---
<!-- Computer Use 環境設定與診斷技能：指導 Agent 如何檢查與修復 cua-driver、視窗同色螢光外框代理及 Chrome --autoConnect -->

# Computer Use Setup & Diagnostics

Use this skill when the user asks to check, set up, repair, customize, or test background Computer Use capabilities on Windows (both native desktop applications and the user's logged-in Chrome browser).

## 1. Architecture Overview

The plugin's Windows and Chrome tools support background operation. Its Sidecar provides the settings and target picker.

1. **Background Windows GUI Control + High-DPI Tab-Aware Glow Proxy (`cua-driver` + `bin/cua_window_glow_proxy.py` + `bin/cua_cdp_rescue.py`)**:
   - Uses Windows UI Automation (`IUIAutomationInvokePattern` / `ValuePattern`) and background window messages (`PostMessage`) with `delivery_mode: "background"`.
   - `cua_window_glow_proxy.py` wraps `cua-driver.exe mcp --grant existing-profile` in a Win32 Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) to prevent orphaned processes.
   - Renders a DPI-adaptive inward + outward rounded neon aura (clearly visible even on maximized 2.8K / 4K 200%-DPI screens) matching the exact RGB color of `cua-driver`'s virtual cursor (`#4CCCE0` for `session: "agy-cursor"`, `#5EC0E8` for `session: "default"`).
   - Pins both the glowing window border and cursor overlays (`Cua.AgentCursorOverlay`, `Cua.ProxyCursorOverlay`) immediately above the target `window_id` in the Win32 Z-order (`SetWindowPos`) and runs a **60 FPS (`16ms`) cross-tab cursor guard** so switching tabs or opening a New Tab hides both immediately without cross-tab leakage.
   - Automatically heals stale/restarted `target_id`/`tab_id` bindings (`tab_bindings_cache.json`), retries `browser_ref_stale` snapshots seamlessly, and falls back to `cua_cdp_rescue.py` (pure-stdlib localhost CDP WebSocket) for multi-window `heuristic` cases and `<canvas>` apps like Chrome Remote Desktop.
2. **Logged-in Chrome DevTools Control (`chrome-devtools` MCP with `--devtools-proxy` & `--autoConnect`)**:
   - Connects directly to the user's active Chrome profile via Chrome DevTools Protocol (CDP), retaining all cookies, logins, and extensions, while `bin/cua_devtools_glow_proxy.py` provides the same Tab-Aware rounded neon border and virtual cursor feedback.

3. **Computer Use Sidecar**
   - Open Computer Use from the left sidebar or from **+ → Computer Use** on the right. Its **Appearance & Behavior** (right pane: **Style**), **Live Targets**, and **System & Updates** (right pane: **System**) views cover settings, bilingual UI (`Auto` / `繁體中文` / `English`), target picking, diagnostics, and updates.
   - The Antigravity shortcut's local debugging connection enables native `@` integration. Chrome's remote debugging setting and its approval prompt govern access to Chrome tabs.

## 2. Diagnostic Checklist

For a fresh install, follow the repository's [installation guide](../../INSTALL_FOR_AGENT.md).

### A. Verify `cua-driver` Installation & Health

1. Call `cua-driver` MCP `health_report`.
2. Or run in PowerShell:
   ```powershell
   cua-driver doctor
   ```
3. If the binary is missing, install it with:
   ```powershell
   $env:CUA_DRIVER_NO_CONNECT='1'; irm https://raw.githubusercontent.com/trycua/cua/main/libs/cua-driver/scripts/install.ps1 | iex
   ```
4. If the user needs to control elevated (Administrator / High-IL) windows, instruct them to run once in an elevated PowerShell:
   ```powershell
   cua-driver autostart enable
   cua-driver autostart kick
   ```

### B. Preview or Customize the Window Glow Border

To test the rounded window glow border standalone on any `window_id` (`HWND`) from an interactive PowerShell:

```powershell
py -3 "$env:USERPROFILE\.gemini\config\plugins\computer-use\bin\cua_window_glow_proxy.py" --test-hwnd <window_id> agy-cursor
```

Use **Computer Use → Appearance & Behavior** (right pane: **Style**) to customize and preview the glow. MCP processes can also use these fallback values in `mcp_config.json` when a setting has no saved value.
- `"CUA_GLOW_COLOR"`: `"auto"` (default, automatically matches `cua-driver`'s virtual cursor color for the active session) or any 6-digit hex color such as `"#A855F7"`.
- `"CUA_GLOW_HOLD_SEC"`: `"3.5"` (seconds to keep the glow border visible on desktop apps; browser tabs hold for at least `9.0`s with foreground-reveal timing).
- `"CUA_EXCLUDE_FROM_CAPTURE"`: `"false"` (default, allows screenshots and recordings to capture the glow border and proxy cursor; set to `"true"` to enable `WDA_EXCLUDEFROMCAPTURE`).

### C. Verify Logged-in Chrome (`--autoConnect`)

1. In Chrome 144 or later, have the user enable remote debugging at `chrome://inspect/#remote-debugging`.
2. Open **Computer Use → Live Targets → Connect Chrome**. The plugin clicks Chrome's **允許** / **Allow** on the remote-debugging dialog with background computer use. If that dialog is still visible, the user can click it once.
3. Verify the tab list in Live Targets or call the `chrome-devtools` MCP `list_pages` tool. If the port file is missing, check the Chrome setting. A hung DevTools call is the same dialog: the plugin clicks it while that call is waiting. `CUA_AUTO_ALLOW_DEBUGGING=0` leaves the click to the user.

### D. Run Full Environment Doctor & Auto-Update from GitHub

1. **One-command environment diagnostics** (checks Git, `py -3`, `npx`, `cua-driver`, proxy syntax, Git tracking, and Chrome `DevToolsActivePort`):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\doctor.ps1"
   ```
2. **Update plugin or `cua-driver` from GitHub** (`https://github.com/novoicefire/antigravity-computer-use`):
   - **Computer Use → Appearance & Behavior → Advanced Settings** controls background updates and the minimum time between checks (defaults to enabled with a 6-hour minimum interval on a clean `main` checkout; `0` skips launch cooldown while keeping the 6-hour periodic check).
   - For manual updates, use **Computer Use → System & Updates → Check Updates**, or run the PowerShell updater:
     ```powershell
     # Update plugin only (-Mode driver upgrades cua-driver only; -Mode all updates both)
     powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode plugin
     ```
   - Legacy `-UpgradeDriver` is also supported (equivalent to `-Mode all`).
   - After an update, have the user fully quit Antigravity and launch it from the patched shortcut to load the updated Sidecar and MCP processes.
