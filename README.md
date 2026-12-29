<!-- Computer Use Plugin Documentation (English): Installation, Chrome remote debugging, usage guide, updates, and configuration reference -->
<div align="center">
  <img src="assets/cover.jpg" width="760" alt="AI // COMPUTER-USE for Antigravity" />
  <h1>Antigravity Computer Use</h1>
  <p><strong>Background Windows desktop &amp; logged-in Chrome automation plugin for Google Antigravity</strong></p>
  <p>Preserves your physical mouse and window focus, native <code>@cu:</code> tab &amp; window picker, unified control panel, high-DPI neon window glow, 60 FPS tab-aware guard, and background remote-debugging approval</p>
  <p>
    <a href="https://github.com/novoicefire/antigravity-computer-use/releases"><img src="https://img.shields.io/github/v/release/novoicefire/antigravity-computer-use?label=Release&color=2563eb" height="20" alt="Release" /></a>
    <a href="https://github.com/novoicefire/antigravity-computer-use/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/novoicefire/antigravity-computer-use/test.yml?label=CI" height="20" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/novoicefire/antigravity-computer-use?label=License&color=16a34a" height="20" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0f172a" height="20" alt="Windows 10 | 11" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.15-339933" height="20" alt="Node.js >= 22.15" />
    <img src="https://img.shields.io/badge/Python-%3E%3D3.10-3776ab" height="20" alt="Python >= 3.10" />
    <img src="https://img.shields.io/badge/Chrome-144%2B-4285f4" height="20" alt="Chrome 144+" />
  </p>
  <p><a href="README_ZH-TW.md">繁體中文</a> | <strong>English</strong></p>
  <p>
    <a href="#features">Features</a> |
    <a href="#installation--setup">Installation</a> |
    <a href="#usage-guide">Usage Guide</a> |
    <a href="#updates--diagnostics">Updates &amp; Diagnostics</a> |
    <a href="#configuration-mcp_configjson">Configuration</a> |
    <a href="#project-structure">Structure</a> |
    <a href="#changelog">Changelog</a> |
    <a href="#faq">FAQ</a>
  </p>
</div>

> Runs through dual local MCP glow proxies (`cua-driver` and `chrome-devtools`) paired with an official Antigravity Sidecar control panel. Does not patch Antigravity installation binaries and coexists safely with **Agy Powertools**.

---

## Features

| Component | Highlights |
| :--- | :--- |
| **Background Desktop Control** | Operates supported Windows apps and controls via `cua-driver` (Windows UI Automation + background `PostMessage` + synthetic-pen injection) without stealing your physical cursor or foreground window focus. |
| **Logged-in Chrome Tab Awareness** | Uses `existing-profile` and `--autoConnect` against your everyday Chrome session (preserving logins, cookies, and extensions), allowing background actions and CDP screenshots even when other windows cover Chrome or you switch tabs. |
| **Native `@` &amp; `@cu:` Target Picker** | Type `@` and select **Computer Use** (or type `@cu:`) to pick open Chrome tabs and Windows desktop windows. When Chrome is not connected, the same list shows **Connect Chrome**; choosing it starts the connection instead of inserting text. |
| **Unified Control Panel (Bilingual)** | Provides both a left-sidebar **Computer Use** page and a right-hand Sidecar auxiliary pane in English & Traditional Chinese (`Auto` by default based on OS/UI locale, with a 1-click header toggle), featuring hot-reloaded glow/cursor settings, live glow preview, environment health checks, live targets, and state-driven updates. |
| **High-DPI Glow &amp; 60 FPS Tab Guard** | Renders DPI-scaled inner/outer rounded neon borders (`agy-cursor` → `#4CCCE0`) pinned strictly above the target window's Z-order; monitors Chrome's active tab title at 60 FPS (`<16ms`) and hides overlays immediately when switching away. |
| **Background Chrome Debug Approval** | When connecting to Chrome or while `chrome-devtools` waits for authorization, the plugin clicks **Allow** / **允許** on Chrome's *"Allow remote debugging?"* dialog in the background without moving your mouse (never clicks Deny or web page permission prompts; set `CUA_AUTO_ALLOW_DEBUGGING=0` to disable). |
| **CDP Rescue Channel (`<canvas>`)** | Zero-dependency local CDP WebSocket rescue (`bin/cua_cdp_rescue.py`) seamlessly takes over background coordinate input and `Page.captureScreenshot` when multi-window `heuristic` limits or `<canvas>` apps (like Chrome Remote Desktop) occur. |
| **File Transfers &amp; Git Auto-Update** | Supports seamless `browser_download` / `browser_set_input_files` transfers and guarded background `git pull --ff-only` updates. |

---

## Installation & Setup

> **Requirements**: Windows 10 or 11, Google Antigravity, and Google Chrome (144+ recommended for Chrome tab integration; Windows desktop features work standalone). Missing Git, Python 3.10+ (installs 3.12 with `py -3` if missing), Node.js LTS (22.15+ required), or `cua-driver` are installed automatically.

### Option 1: Let Antigravity Install It (Recommended)

Paste the prompt below into Antigravity. The agent will follow [docs/INSTALL_AGENT_EN.md](./docs/INSTALL_AGENT_EN.md) to install and verify the plugin:

```text
Please read https://github.com/novoicefire/antigravity-computer-use/blob/main/docs/INSTALL_AGENT_EN.md and follow it to install, configure, and verify the computer-use plugin on this machine.
```

### Option 2: PowerShell One-Liner

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

The installer clones the repository to `%USERPROFILE%\.gemini\config\plugins\computer-use`, patches available Antigravity shortcuts with `--remote-debugging-port=0`, and runs `scripts/doctor.ps1`. Existing clean Git installs fast-forward via `git pull --ff-only`; non-Git folders are backed up first.

> For manual/offline archiving, pre-packaged `computer-use-v<version>.zip` and `.sha256` files are also attached to [GitHub Releases](https://github.com/novoicefire/antigravity-computer-use/releases) (Git tracking is recommended to keep automatic updates working).

### First-Time Activation

1. **Fully quit Antigravity**, then reopen it using the patched shortcut so the local debugging port enables the native `@` picker and left-sidebar entry.
2. Verify **Computer Use** is enabled under Antigravity **Plugins**.
3. Open **Computer Use** from the left sidebar (or **+ → Computer Use** on the right pane) and check **System & Updates** (right pane: **System**). If the native integration is not connected yet, click **Repair Shortcuts** and relaunch via the patched shortcut.

### Connecting to Your Open Chrome (Chrome 144+)

1. Open `chrome://inspect/#remote-debugging` in your everyday Chrome, check **Enable remote debugging**, and keep Chrome running.
2. Open **Computer Use → Live Targets** and click **Connect Chrome**.
3. The plugin clicks **Allow** / **允許** on Chrome's *"Allow remote debugging?"* dialog in the background. If the prompt remains visible, click **Allow** once manually and confirm your tabs appear.

---

## Usage Guide

After installation, send `/computer-use-guide` in Antigravity chat anytime for an interactive walkthrough (backed by [skills/computer-use-guide/SKILL.md](./skills/computer-use-guide/SKILL.md)).

### 1. Pick Chrome Tabs or Windows Apps with `@` / `@cu:`
- Type **`@`** and pick **Computer Use**, or type **`@cu:`** (`@tab:` / `@win:` to filter) in the chat input to choose open Chrome tabs or Windows desktop windows with site/app icons and active-tab indicators.
- Selecting an item inserts a native `@` context pill; describe your task in the same message:
  - *"Summarize this tab and fill out the form in the background without stealing my mouse."*
  - *"Read the text from this Notepad window in the background."*

### 2. Using the Computer Use Control Panel
- **Appearance & Behavior** (right pane: **Style**): Hot-reload interface language (`Auto` / `繁體中文` / `English`, plus a 1-click header toggle), glow toggle, cursor & border colors (`auto` / presets / custom hex), hold duration, `WDA_EXCLUDEFROMCAPTURE` screenshot exclusion, live glow preview, `@` menu & desktop window toggles, sidebar entry toggle, and auto-update interval (changes apply immediately without restarting MCP).
- **Live Targets** (right pane: **Targets**): Search, filter (`All` / `Chrome` / `Windows`), flash-locate desktop windows, and attach live Chrome tabs or Windows windows directly into the active composer (copies a reference to clipboard if no focused composer is open).
- **System & Updates** (right pane: **System**): Visual health status for OS, Antigravity CDP, Chrome remote debugging, `cua-driver`, Python/Node/Git, plus **Repair Shortcuts**, **Check Updates**, state-driven plugin/driver update buttons with live progress logs, and quick GitHub/Releases/Issues links.

### Selecting targets in v2.5.0

- **Select multiple** in Live Targets, check tabs and windows across filters, then choose **Attach to chat**. One reference preserves selection order across searches and refreshes. If a target closes or a tab changes URL, clear the selection and pick again. Paste the copied references if no composer is available.
- **Favorites**. Click ☆ to pin an HTTP(S) site or desktop app and ★ to unpin it. Equal matches prefer favorites. The Favorites filter only shows open targets, with each tab listed separately.
- **Search and aliases**. Use ✎ to set an alias such as `gh` for GitHub. Save a blank alias to remove it. Favorites and aliases apply to the same website origin or application executable. Try `gh issue`, `★`, `active` or `recent` in the panel, or `@tab:gh issue`, `@cu:★`, `@cu:active` and `@cu:recent` in chat. Search supports fuzzy matches and multiple terms. Recent targets include successful panel attachments and copies during this Sidecar session only.
- **Thumbnails** are off by default. Enable them, then hover or focus a row with Tab for 400 ms. Press Esc to hide the preview. Thumbnails are at most 320 px wide and cached in memory for 10 seconds. If unavailable, connect Chrome or restore the minimized window.

### 3. Background Screenshots & Chrome Remote Desktop Tips
- `get_browser_state(include_screenshot=true)` captures directly from Chrome's CDP pipeline, working even when Chrome is covered by Antigravity or viewing another tab.
- **Keep Windows Covered Rather Than Minimized**: When automating live `<canvas>` sessions such as Chrome Remote Desktop (`remotedesktop.google.com`), leave Chrome unminimized behind other windows so Windows/Chromium power throttling does not freeze frame rendering.

---

## Updates & Diagnostics

### Silent Background Auto-Update (Enabled by Default)
- Schedules a background `git pull --ff-only` check from `origin/main` (every 6 hours by default) only when the repository is on a clean `main` branch. Local edits or offline states are safely skipped.
- Configurable in **Computer Use → Appearance & Behavior → Advanced Settings** (`0` skips the launch cooldown while retaining the 6-hour periodic check).

### Manual Update & `cua-driver` Upgrade
Use **Computer Use → System & Updates → Check Updates** (update/upgrade buttons appear automatically when a newer plugin or `cua-driver` release is detected), or run in PowerShell:

```powershell
# Update plugin only
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode plugin

# Upgrade cua-driver binary only (skips Git pull)
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode driver

# Update plugin and upgrade cua-driver together (or pass legacy -UpgradeDriver)
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode all
```

> Fully quit Antigravity and reopen from the patched shortcut after updating to load new Sidecar/MCP binaries.

### Diagnostics, Automated Tests & Safe Uninstall

```powershell
# Run health check
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\doctor.ps1"

# Run test suites & release build check
py -3 -m pytest -v tests
py -3 -m unittest discover -s tests -v
node --test tests/*.mjs
node scripts/build-release.mjs dist

# Safe uninstall (restores unshared shortcut flags & cleans temporary files; add -KeepSettings to preserve settings.json)
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\uninstall.ps1"
```

---

## Configuration (`mcp_config.json`)

Prefer adjusting options in **Computer Use → Appearance & Behavior** (hot-reloaded via `settings.json`). The `mcp_config.json` environment variables below act as startup defaults and overrides:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `CUA_GLOW_COLOR` | `"auto"` | Syncs with `cua-driver` cursor palette (`agy-cursor` → `#4CCCE0`), or specify `#RRGGBB` (e.g. `"#A855F7"`) |
| `CUA_GLOW_HOLD_SEC` | `"3.5"` | Seconds to hold window glow after the last action (Chrome tabs hold at least `9.0`s with foreground-reveal timing) |
| `CUA_EXCLUDE_FROM_CAPTURE` | `"false"` | Set `"true"` to enable `WDA_EXCLUDEFROMCAPTURE` so glow and proxy cursor overlays stay hidden in screenshots/recordings |
| `CUA_AUTO_UPDATE` | `"true"` | Enables background `git pull --ff-only` checks (`"false"` to disable) |
| `CUA_AUTO_UPDATE_INTERVAL_HOURS` | `"6"` | Minimum hours between background update checks |
| `CUA_AUTO_ALLOW_DEBUGGING` | `"true"` | Automatically clicks **Allow** / **允許** on Chrome's *"Allow remote debugging?"* dialog when connecting or when `chrome-devtools` waits for approval (`"0"` for manual) |

### Update behavior and target selection

- `scripts/update.ps1` supports `-Mode plugin`, `-Mode driver`, and `-Mode all` (`-UpgradeDriver` retains combined behavior). Driver-only mode skips Git updates; plugin updates require a clean checkout on the target branch.
- Set `CUA_AUTO_UPDATE=false` to veto background updates or `CUA_EXCLUDE_FROM_CAPTURE=true` to force capture exclusion; otherwise panel settings control these options, and explicit panel intervals override environment defaults.
- A missing or ambiguous tab requires a fresh selection. An uncertain composer uses clipboard fallback. Picker files expire after 24 hours of inactivity. Cleanup preserves unknown and manually changed legacy rules.
- Computer Use runs independently. The shared debugging shortcut is preserved if Agy Powertools is installed.

---

## Project Structure

```text
antigravity-computer-use/
├── plugin.json                         # Plugin manifest & version (v2.6.0)
├── assets/                             # Plugin icon and README cover
├── mcp_config.json                     # Dual-channel MCP glow proxy config (cua-driver & chrome-devtools)
├── bin/
│   ├── cua_window_glow_proxy.py        # High-DPI glow border, 60 FPS tab guard, hot-reload settings & ID self-healing
│   ├── cua_cdp_rescue.py               # Stdlib CDP WebSocket rescue (<canvas>/Remote Desktop)
│   └── cua_devtools_glow_proxy.py      # Tab-aware glow & approval coordination for chrome-devtools MCP
├── sidecars/control-panel/             # Official Sidecar panel & native @cu: / sidebar / main-page integration (with bilingual i18n)
├── rules/AGENTS.md                     # Background-first, Z-order locking, Qt/LINE & safety guardrails
├── skills/                             # /computer-use-guide, computer-use-setup & cua-driver skills
├── scripts/                            # install.ps1, update.ps1, doctor.ps1, uninstall.ps1, build-release.mjs
├── tests/                              # Isolated Python (unittest/pytest) & Node.js (node:test) test suites
├── docs/INSTALL_AGENT_EN.md            # English Agent installation guide
├── INSTALL_FOR_AGENT.md                # Traditional Chinese Agent installation guide
├── README_ZH-TW.md                     # Traditional Chinese README (繁體中文說明文件)
└── CHANGELOG.md                        # Full changelog
```

---

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for the complete version history.

- **v2.6.0**: Adds multi-AI per-session concurrent control (independent colored cursors with session badges, per-session window glow pool & Z-order/tab isolation, and FIFO write serialization on shared targets via `cua_multi_session_overlay.py`) plus full `cua-driver 0.88+` compatibility (`--legacy-mcp --idle-hide-ms 1500` auto-probing, unified `set_agent_cursor`, `browser_cdp`/`hover` support, and cursor-free `--no-overlay` window previews).
- **v2.5.1**: Fixed right-panel target clicks (and batch selections) falling back to plain `@[Chrome: ...]` text on Antigravity `2.42.0` by inserting native `contextScopeItemMention` (`dynamicContext`) pills directly via Lexical's `application/x-lexical-editor` paste path.
- **v2.5.0** Adds mixed tab and window selection, opt-in thumbnails, favorites, aliases and multi-term search.
- **v2.4.0**: Adds `@tab:` and `@win:` filters, separates plugin and driver updates (`-Mode plugin | driver | all`), and improves tab matching, panel recovery, and coexistence with other plugins. Includes a new icon and 16:9 README hero banner.
- **v2.3.2**: Replaced legacy `assets/logo.svg` with a custom 2D pop-art comic-sticker `512×512` transparent PNG (`assets/logo.png`) across `plugin.json` and the bilingual READMEs.
- **v2.3.1**: Added a bilingual **About & Links** card (GitHub repo, Releases, Report Issue) at the bottom of System & Updates and made the header version pill clickable to open Releases.
- **v2.3.0**: Added full English / Traditional Chinese bilingual UI (`Auto` / `繁體中文` / `English`, defaulting to `Auto` with zero Chinese flash on non-Chinese systems and a header quick-toggle pill synced across left & right panels, `@cu:`, and diagnostics), promoted English `README.md` (`README_ZH-TW.md` for Traditional Chinese) with English `plugin.json` prompts & target files, and added upstream `cua-driver-rs-v*` version detection so upgrade buttons only appear when updates exist.
- **v2.2.0**: Redesigned both the left `/computer-use` page and right Sidecar panel to match Antigravity 2.40's native pill & card UI (Live Targets default on the right, Appearance default on the left), adding a Windows 11 live preview card, per-window flash locate, async update check & progress bar, Undo on reset, and full WCAG 2.2 keyboard/ARIA support; also fixed the 4-corner solid square glow artifact via exact rounded-rectangle SDF (`_corner_d_from_outer`).
- **v2.1.4**: Compatible with Antigravity v2.40.0 serving its local UI over `http://127.0.0.1:<port>` (`isLoopbackHubUrl` / `readLocalMainBundle`), added a host-app probe guard in `attachTarget` so unrelated local dev servers are skipped, and set an explicit `lastError` when no window matches.
- **v2.1.3**: Restored `@` Browse menu registration for Antigravity v2.39.0 (`__agyScopeOriginals` / `dynamicContextCategories`) and prevented the `agy-chrome-allow` virtual cursor from leaking to the topmost layer (watches embedded Chrome dialogs before inspection, rejects minimized fallback HWNDs, guards `WS_EX_TOPMOST` Z-order inserts, lowers `idle_hide_ms` to `350 ms`, and disables the session cursor right after Allow clicks).
- **v2.1.2**: The background Allow click matches Chromium's official dialog title and button text, so it no longer depends on screen size or coordinates. Dialogs on other screens are included; an unknown language is left alone. A clean git install restarts only the sidecar and MCP after runtime files update. Settings add a cursor color that follows the Antigravity accent, and an automatic border color that follows the cursor.
- **v2.1.1**: The `@` / `@cu:` picker shows Connect Chrome, Reconnect Chrome, or a disabled hint when remote debugging is off. Choosing it does not start an AI turn and does not insert text; the plugin clicks only Allow on "Allow remote debugging?". An open menu reloads into the live tab list without changing the typed `@cu:`. A virtual cursor that floats above the foreground app is moved back to that dialog's layer; cursors already behind the foreground stay put.
- **v2.1.0**: Automatically clicks **Allow** / **允許** on Chrome's *"Allow remote debugging?"* dialog in the background via `cua-driver` when connecting or waiting on `chrome-devtools` (`CUA_AUTO_ALLOW_DEBUGGING=0` to revert to manual).
- **v2.0.1**: Added `/computer-use-guide` interactive tutorial skill and first-install prompt; preserved approved Chrome debugging WebSocket across query timeouts.
- **v2.0.0**: Unified **Computer Use Sidecar** control panel (central settings page + right pane + hot-reload), native `@` / `@cu:` picker for Chrome tabs and Windows windows, cached site/app icons, UTF-8 Chinese window title support, and safe coexistence with Agy Powertools.

<details>
<summary>View v1.x history summary (v1.0.0 - v1.4.1)</summary>

- **v1.4.1**: Added MCP `annotations`, isolated Python test suite, and GitHub Actions Windows CI.
- **v1.4.0**: Added multi-window `heuristic` & `<canvas>` CDP rescue (`cua_cdp_rescue.py`), `chrome-devtools` glow proxy, DPI-adaptive bidirectional neon border, and 60 FPS tab guard.
- **v1.3.1**: Added persistent `stable_id` and stale `tab_id`/`target_id` auto-remapping across page refreshes.
- **v1.3.0**: Added `● 瀏覽中` live viewing markers, `@chrome-tab-current`, and auto-refresh controls.
- **v1.2.0**: Added guarded background `git pull --ff-only` silent auto-updates.
- **v1.1.0**: Geist monochrome UI, parallel in-memory favicon Data-URI cache, and multi-window grouping.
- **v1.0.0**: Initial release with background Windows control, `existing-profile` Chrome tab awareness, and Z-order neon border.

</details>

---

## FAQ

1. **`chrome-devtools` reports `Could not find DevToolsActivePort`**
   - Keep Chrome open with `chrome://inspect/#remote-debugging` enabled, then click **Connect Chrome** in **Computer Use → Live Targets**. The plugin attempts to click **Allow** in the background; if the dialog remains visible, click **Allow** once manually.
2. **Operating Elevated ("Run as Administrator") Windows**
   - Run once in an elevated PowerShell window:
     ```powershell
     cua-driver autostart enable
     cua-driver autostart kick
     ```
3. **Left-sidebar `Computer Use` or native `@` category does not appear**
   - Check Antigravity's debug port status under **Computer Use → System & Updates**, click **Repair Shortcuts**, fully quit Antigravity, and relaunch via the patched shortcut.
4. **Reporting Bugs or Contributing**
   - Open a [GitHub Issue](https://github.com/novoicefire/antigravity-computer-use/issues) using the templates (attach `scripts/doctor.ps1` output when possible), or submit a Pull Request!

---

## License

Licensed under the [MIT License](./LICENSE).
