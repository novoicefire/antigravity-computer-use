<!-- Computer Use 外掛版本異動紀錄：追蹤每次功能新增、修正與相容性改善 -->
# Changelog

All notable changes to **antigravity-computer-use** will be documented in this file.

## [2.6.0] - 2026-12-29

### 新增

- **多 AI 工作階段（Per-Session）並行操控架構**（`bin/cua_multi_session_overlay.py`）：
  - 以單一 60 FPS Win32 UI 執行緒管理最多 8 組獨立的 `SessionOverlaySlot` 光暈池（閒置 60 秒自動回收，攔截 `end_session` 立即釋放 GDI/HWND 與鎖）。
  - 依 `Cua.AgentCursorOverlay.<session>` 與 `Cua.ProxyCursorOverlay.<session>` 視窗標題精準隔離各 session 的 Z-Order 鎖定與分頁防漏守衛，不同視窗與同 Chrome 內不同分頁互不搶框、互不誤藏；明確排除 `agy-chrome-allow`。
  - 同一視窗發生重疊時由最後活躍的 session 持有光暈與 Win11 DWM 邊框避免閃爍；同步加入 `TargetConcurrencyGate`，對同一桌面視窗（`hwnd`）或同一 Chrome 分頁（`tab_id`）的寫入工具自動 FIFO 排隊（預設 10 秒逾時推進），不同視窗與不同分頁保持 100% 並行。
  - 游標名稱標籤策略：多 AI 命名工作階段（如 `agy-a`、`agy-b`）自動顯示工作階段標籤方便辨識，預設單 AI `agy-cursor` 維持簡潔無標籤。
  - 升級 `ProxyVirtualCursorOverlay` 支援每 session 獨立代理游標視窗，並更新 `rules/AGENTS.md` 多代理規範。

### 適配與修正（cua-driver 0.88+）

- **自動適配 `cua-driver 0.88.0+` 啟動參數**：`cua_window_glow_proxy.py` 啟動時自動探測 `cua-driver mcp --help`，於支援時補上 `--legacy-mcp`（保留完整 37 工具與多 session 支援，避免退回單一 session 的 3 工具精簡外觀）與 `--idle-hide-ms 1500`，同時維持舊版 `cua-driver` 完全向下相容。
- **統一游標控制工具 `set_agent_cursor`**：代理層與 `chrome-allow.mjs` 全面支援新版 `set_agent_cursor({ session, enabled, badge })`，並於舊版驅動程式自動回退至 `set_agent_cursor_enabled` / `motion` / `badge`。
- **支援新版瀏覽器與滑鼠工具**：將 `browser_cdp`、`hover`、`get_desktop_state`、`start_session`、`end_session` 納入 session 追蹤與併發閘道；更新 `rules/AGENTS.md` 以對應新版 `browser_cdp`、`click(count/button)` 與 `press_key(modifiers)`。
- **修復 Windows 桌面預覽縮圖（`target-actions.mjs`）**：於 `cua-driver 0.88+` 自動加上 `--legacy-mcp --no-overlay`，修復預覽擷取因找不到 `get_window_state` 失敗的問題並避免預覽時閃出虛擬游標。

### Added

- **Multi-AI per-session concurrent control architecture** (`bin/cua_multi_session_overlay.py`):
  - Single 60 FPS Win32 UI thread managing up to 8 independent `SessionOverlaySlot` glow borders with 60 s idle eviction and immediate `end_session` cleanup.
  - Strict cursor isolation by window title (`Cua.AgentCursorOverlay.<session>` / `Cua.ProxyCursorOverlay.<session>`) so Z-order pinning and tab-aware hiding never interfere across sessions or touch `agy-chrome-allow`.
  - DWM/glow border ownership arbitration when multiple sessions target the same HWND, paired with `TargetConcurrencyGate` for non-blocking FIFO write serialization on the same HWND or `tab_id` (10 s timeout recovery) while keeping different windows and different Chrome tabs 100% parallel.
  - Automatic session label badge for named multi-AI sessions (`agy-a`, `agy-b`, etc.) while keeping the default `agy-cursor` clean without a label.
  - Upgraded `ProxyVirtualCursorOverlay` to per-session windows and documented multi-agent session conventions in `rules/AGENTS.md`.

### Compatibility & Fixes (`cua-driver 0.88+`)

- **Automatic `cua-driver 0.88.0+` MCP flag probing**: `cua_window_glow_proxy.py` inspects `cua-driver mcp --help` at startup and automatically adds `--legacy-mcp` (preserving the full 37-tool multi-session registry) and `--idle-hide-ms 1500` when supported, remaining backward-compatible with older releases.
- **Unified `set_agent_cursor` support**: Updated `cua_window_glow_proxy.py` and `chrome-allow.mjs` to use `set_agent_cursor({ session, enabled, badge })` with automatic fallback to legacy `set_agent_cursor_enabled` / `motion` / `badge`.
- **New `0.88+` tools**: Added `browser_cdp`, `hover`, `get_desktop_state`, `start_session`, and `end_session` to session tracking and concurrency gating, and refreshed `rules/AGENTS.md` tool guidance.
- **Windows preview capture fix (`target-actions.mjs`)**: Automatically passes `--legacy-mcp --no-overlay` on `cua-driver 0.88+` so hover thumbnails work reliably without flashing a cursor overlay.

## [2.5.1] - 2026-12-20

### 修正

- 修正從右側 **Computer Use** 面板點擊目標（含批次多選）時，因 Antigravity `2.42.0` 閉包移除 `attachFile` / `insertNodes` / `ContextScopeItemSchema` 符號而退回複製 `@[Chrome: ... | ...]` 純文字的問題。
  - `materializeTargetFile()` 與 `materializeBatch()` 新增結構化 `dynamicContext` 中繼資料（含 `providerLabel`、`itemValue`、`itemLabel`、`uri`、`description` 與經 32 KB 上限防護的 `iconUri`）。
  - `attachMaterializedTarget()` 改為優先透過 Antigravity 內建的 `application/x-lexical-editor` 剪貼簿貼上機制，將原生 `contextScopeItemMention` 膠囊節點直接插入 Lexical 輸入框（不再依賴混淆符號），並將 `text/plain` 留空以免誤退回純文字。
  - 補齊 `attachMaterializedTarget` 與 `dynamicContext` 產生邏輯的單元測試。

### Fixed

- Fixed clicking a target (or batch selection) from the right-hand **Computer Use** panel falling back to plain `@[Chrome: ... | ...]` text on Antigravity `2.42.0` when obfuscated `attachFile` / `insertNodes` / `ContextScopeItemSchema` bindings are unavailable.
  - Added structured `dynamicContext` metadata (`providerLabel`, `itemValue`, `itemLabel`, `uri`, `description`, and size-capped `iconUri`) to `materializeTargetFile()` and `materializeBatch()`.
  - Updated `attachMaterializedTarget()` to insert a native `contextScopeItemMention` pill directly via Lexical's built-in `application/x-lexical-editor` paste path (leaving `text/plain` empty to prevent plain-text fallback), keeping legacy bindings as fallback.
  - Added unit tests covering `dynamicContext` metadata generation and native Lexical mention paste payloads.

## [2.5.0] - 2026-12-14

### 即時目標

- 左右面板共用多選清單。跨 Chrome 分頁與 Windows 視窗依序選取，附加前重新核對，合併為單一參照。
- 可選擇開啟縮圖預覽。滑鼠停留或鍵盤聚焦 400 毫秒後擷取指定目標，縮圖只在記憶體快取 10 秒。
- 背景 Chrome 分頁預覽逾時時，在同一工作階段最多重試兩次。重試前重新核對分頁與網址，不切換使用者正在瀏覽的分頁。
- 新增網站與程式收藏、可編輯別名，以及多關鍵字、模糊比對和 ★、active、recent 搜尋。
- 原生 @ 選單先篩選再建立目標參照，避免替不相符的目標寫入檔案。
- 修正 Edge 同名視窗干擾 Chrome 識別及最小化視窗顯示「瀏覽中」的問題。
- 修正 Windows 小算盤等共用 ApplicationFrameHost 的應用程式未列入目標的問題。只在能唯一識別提供內容的應用程式時列出。

## [2.4.0] - 2026-12-13

### 介面與標誌

新版 512 × 512 透明圖示以螢幕和橘色游標呈現電腦操控功能。中英文 README 使用獨立的「AI // COMPUTER-USE for Antigravity」16:9 寬版橫幅封面（顯示寬度 760 px）。

### 16 項修正與改進

1. 優先以識別碼比對 Chrome 分頁。遇到同名、同網址或焦點不明時，停止附加，避免選錯目標。
2. 依內容為目標檔案命名並按閒置時間清理，避免第 41 個目標讓先前的引用失效。
3. 清理和解除安裝時，僅移除產生清單與 SHA-256 均吻合的規則，保留使用者修改的檔案。
4. 等待原生面板確認就緒，若掛載失敗則保留原因並重試。
5. 讓 Python 與 Node.js 共用分頁綁定資料，區分歷史記錄與目前開啟的分頁。
6. 可單獨更新外掛或 cua-driver，也能一起更新。更新外掛前會核對目錄與 Git 分支。
7. 自動更新會重新讀取間隔設定，並正確套用環境變數與使用者設定。
8. 加入 `@tab:` 和 `@win:` 篩選入口，保留 `@cu:` 及其他外掛已註冊的選單。
9. 修正更新按鈕顯示條件，隱藏的按鈕不再接收操作。
10. 合併重複的版本查詢，修正回應延遲時面板出錯或按鈕無法恢復的問題。
11. 分別顯示外掛與驅動的查詢錯誤，避免把查詢失敗誤報為已是最新版。
12. 左右面板都能追蹤另一側啟動的更新進度。
13. 背景查詢視窗清單，減少重複刷新，並在清單改變時保留鍵盤焦點。
14. 持續整合會在命令失敗時停止。發布前核對標籤、提交及版本，並保留既有發行版。
15. 重載前核對外掛路徑、心跳、實例與程序識別碼，讓指定的 Sidecar 自行退出。
16. 統一從 `plugin.json` 讀取版本。安裝與健檢會檢查 Python 3.10+、Node.js 22.15+ 和 WebSocket 支援。

### Branding

The new 512 × 512 transparent plugin icon pairs a monitor with an orange pointer. Both READMEs use a dedicated 16:9 “AI // COMPUTER-USE for Antigravity” hero banner (displayed at 760 px wide).

### 16 fixes and improvements

1. Match Chrome tabs by ID first and stop attachment when duplicate tabs or ambiguous focus prevent a reliable match.
2. Name target files by content and expire idle files so selecting a 41st target keeps earlier references valid.
3. Preserve custom and edited rules during cleanup and uninstall by checking the generated file list and SHA-256 hashes.
4. Wait for the native panel to report readiness, retain mount errors and retry failed mounts.
5. Share tab bindings between Python and Node.js while keeping historical records separate from live tabs.
6. Update the plugin, cua-driver or both. Check the plugin directory and Git branch before updating the plugin.
7. Reload the automatic update interval and honor environment defaults and explicit settings.
8. Add `@tab:` and `@win:` filters alongside `@cu:` and preserve other plugins’ menu entries.
9. Show only applicable update actions and disable hidden controls.
10. Share pending version checks and restore controls when responses arrive late.
11. Report plugin and driver lookup failures separately so failed checks no longer appear up to date.
12. Track updates from either panel, including jobs started in the other panel.
13. Query windows asynchronously, skip redundant refreshes and preserve keyboard focus when targets change.
14. Stop CI on command failures, verify the release tag against the commit and version, and prevent overwriting releases.
15. Check the plugin path, heartbeat, instance ID and PID before asking the selected Sidecar to exit on reload.
16. Read the version from `plugin.json` and check for Python 3.10+, Node.js 22.15+ and WebSocket support during installation and diagnostics.

## [2.3.2] - 2026-12-13

### 新增與改進

- **全新 2D 美漫貼紙風格外掛圖示 (`assets/logo.png`)**：
  - 以高辨識度的 2D 粗線條普普漫畫貼紙風格 `512×512` 透明 PNG（`assets/logo.png`）取代舊版 `assets/logo.svg`，呈現穿出分層視窗點擊閃電目標的手繪手套動態視覺，並保留潔淨白色刀模邊框以兼顧深淺背景對比。
  - 同步更新 `plugin.json`、[README.md](./README.md) 與 [README_ZH-TW.md](./README_ZH-TW.md) 的標誌引用，並將專案首頁圖示尺寸調整為 `96×96`。

### Added & Improved

- **New 2D Comic-Sticker Plugin Logo (`assets/logo.png`)**:
  - Replaced legacy `assets/logo.svg` with a crisp `512×512` transparent-background 2D pop-art comic sticker PNG (`assets/logo.png`) featuring a dynamic gloved pointer bursting through layered browser panels with a clean white die-cut edge for high contrast on both dark and light themes.
  - Updated `plugin.json`, [README.md](./README.md), and [README_ZH-TW.md](./README_ZH-TW.md) to reference `assets/logo.png` (displayed at `96×96` in README headers).

## [2.3.1] - 2026-12-13

### 新增與改進

- **面板內建專案與支援連結（中英雙語）**：
  - 於左側 `/computer-use` 與右側 Sidecar `panel.html` 的「系統與更新（System & Updates）」分頁最下方新增精簡「關於與支援（About & Links）」卡片，提供一鍵前往 **GitHub 專案**、**版本紀錄（Releases）** 與 **回報問題（Issues）** 的安全外部連結（`target="_blank" rel="noopener noreferrer"`）。
  - 將頂部標題列的版本膠囊 `v2.3.1` 設為可直接點擊開啟 GitHub Releases 發行紀錄頁。

### Added & Improved

- **In-Panel Project & Support Links (Bilingual)**:
  - Added a compact **About & Links** card at the bottom of **System & Updates** in both the left `/computer-use` page and right Sidecar `panel.html`, linking safely (`target="_blank" rel="noopener noreferrer"`) to the **GitHub** repository, **Releases**, and **Report Issue** tracker.
  - Turned the header version badge (`v2.3.1`) into a direct link to the GitHub Releases page.

## [2.3.0] - 2026-12-12

### 新增與改進

- **全介面中英雙語（繁體中文／English）**：
  - 新增零依賴共用詞典 [i18n.mjs](./sidecars/control-panel/lib/i18n.mjs) 與設定項 `uiLanguage: 'auto' | 'zh-TW' | 'en'`（預設 `auto`，依系統／Antigravity 語系自動切換，非中文系統一打開即為英文且不閃爍中文）。
  - 左側 `/computer-use` 原生頁面、右側 Sidecar `panel.html`（含 Header 快速切換膠囊 `EN / 繁中` 與外觀頁三段切換器）、`@cu:` 原生選單與 `doctor.mjs` 健檢／非同步更新進度條皆已雙語化並支援即時連動切換。
  - `plugin.json` 的 `suggestedPrompts` 與 `targets.mjs` 產出的按需目標 `.md` 參照檔全面調整為英文；GitHub 專案首頁切換為英文版 [README.md](./README.md)，繁體中文說明文件保留於 [README_ZH-TW.md](./README_ZH-TW.md)。
- **`cua-driver` 上游版本自動檢查與狀態驅動更新按鈕**：
  - `doctor.mjs` 的 `checkPluginUpdate` 透過 `cua-driver --version` 與 GitHub 上游 `cua-driver-rs-v*` 發行清單比對版本（附 1 小時快取與手動 `force` 重整）。
  - 當外掛與 `cua-driver` 皆為最新版本時隱藏多餘升級按鈕（僅保留「檢查更新」），並依更新狀態精確顯示「全部更新」、「僅更新外掛」、「更新至 vX.Y.Z」或「升級 cua-driver 至 vX.Y.Z」。

### Added & Improved

- **Full Bilingual UI (English / Traditional Chinese)**:
  - Added a zero-dependency shared dictionary ([i18n.mjs](./sidecars/control-panel/lib/i18n.mjs)) and `uiLanguage: 'auto' | 'zh-TW' | 'en'` setting (default `auto`: automatically renders English on non-Chinese systems on first open with zero Chinese flash, or Traditional Chinese on `zh*` locales).
  - Localized the left `/computer-use` native page, right Sidecar `panel.html` (with a header quick-toggle pill and 3-way selector in Appearance settings synced in real time), `@cu:` mention menu, and `doctor.mjs` health checks & async update progress.
  - Switched `plugin.json` `suggestedPrompts` and `targets.mjs` generated target `.md` files to English, and promoted the English documentation to the primary [README.md](./README.md) with Traditional Chinese at [README_ZH-TW.md](./README_ZH-TW.md).
- **Upstream `cua-driver` Version Detection & State-Driven Update Actions**:
  - Extended `checkPluginUpdate` in `doctor.mjs` to compare local `cua-driver --version` against upstream `cua-driver-rs-v*` releases (1-hour cache, bypassable on manual checks).
  - Hid redundant update/upgrade buttons when both plugin and `cua-driver` are up to date, dynamically surfacing `Update All`, `Plugin Only`, `Update to vX.Y.Z`, or `Upgrade Driver to vX.Y.Z` only when updates exist.

## [2.2.0] - 2026-12-12

### 新增與改進

- **Antigravity 2.40 原生 NUX 介面全面重構**（左側 `/computer-use` 中央頁面與右側 `panel.html` Sidecar 面板同步升級）：
  - 所有按鈕、分段分頁器、搜尋框、數字輸入框、狀態徽章與正圓色票改為 `9999px` 全圓角膠囊語彙；卡片統一 `16px`、預覽與日誌框 `12px`，直接採用 `--card`、`--card-border`、`--secondary`、`--success` / `--warning` / `--error` 與 `--nux-focus-ring` 等原生語意變數。
  - 補齊 `:focus-visible` 焦點環、分頁 `role="tablist"` / `role="tab"` 鍵盤方向鍵切換、可鍵盤操作之 `<button>` 目標列、`@media (hover: hover)`、`@media (prefers-reduced-motion: no-preference)` 與 `overscroll-behavior: contain`。
- **依使用情境重新設計功能與資訊架構**：
  - 右側 Sidecar 預設進入「**即時目標**」、左側寬頁預設進入「**外觀與行為**」；頂部常駐 **Antigravity / Chrome / 版本** 三狀態膠囊列。
  - 新增 **Windows 11 風格即時預覽舞台**（右上角 `─ □ ✕` 與即時光暈／游標配色呈現），並把低頻進階選項收合進 `<details>` 折疊區；「還原預設值」新增 6 秒 Toast **復原（Undo）** 功能。
  - 「即時目標」新增 `全部 / Chrome / 視窗` 篩選膠囊、搜尋清除按鈕、Chrome 偵錯網址一鍵複製與連線進度條，以及桌面視窗獨立 **「閃一下」（`hwnd` 定位）** 按鈕。
  - `doctor.mjs` 新增 `checkPluginUpdate` 與非同步 `createUpdateManager`（`spawn` 串流輸出為階段進度條、步驟清單與可複製日誌）；更新按鈕依版本狀態顯示，健檢項目依問題優先排序並提供就地修復按鈕（含待授權時直接「連線 Chrome」）。

### 修正

- 徹底修復視窗圓角霓虹光暈在四個角落產生實心藍色方塊的問題：於 `cua_window_glow_proxy.py` 新增精確圓角矩形有符號距離函式 `WindowGlowOverlay._corner_d_from_outer`，確保內角超出羽化半徑區域完全透明，並於 `tests/test_cua_window_glow_proxy.py` 補齊單元測試。

### Added & Improved

- **Full Antigravity 2.40 Native NUX Redesign** across both the left `/computer-use` page and right Sidecar `panel.html`:
  - Adopted Antigravity's `9999px` pill geometry for buttons, segmented tabs, inputs, badges, and circular color swatches, paired with `16px` cards, `12px` preview/log containers, and native CSS tokens (`--card`, `--card-border`, `--secondary`, `--success`/`--warning`/`--error`, `--nux-focus-ring`).
  - Added full WCAG 2.2 accessibility: `:focus-visible` outlines, keyboard `ArrowLeft`/`ArrowRight`/`Home`/`End` tab switching, native `<button>` target rows, `@media (hover: hover)`, `@media (prefers-reduced-motion: no-preference)`, and `overscroll-behavior: contain`.
- **Scenario-Driven UX & Features**:
  - Right Sidecar defaults to **Live Targets**; left full page defaults to **Appearance & Behavior**; persistent 3-pill status strip across all tabs.
  - Added a Windows 11-style live glow & cursor preview card, collapsible advanced settings `<details>`, and 6-second **Undo** toast on settings reset.
  - Added target category filters, search clear button, Chrome remote-debugging URL copy & connecting progress bar, and per-window **Flash (`hwnd`)** locate buttons.
  - Added `checkPluginUpdate` and non-blocking async `createUpdateManager` in `doctor.mjs` (streaming stdout/stderr into step progress bars & collapsible copyable logs), state-driven update actions, and problem-first diagnostics with inline quick fixes.

### Fixed

- Fixed solid square artifacts appearing in the four corners of the window glow overlay by replacing clamped corner distances with an exact rounded-rectangle SDF (`WindowGlowOverlay._corner_d_from_outer`) in `cua_window_glow_proxy.py`, covered by new unit tests in `tests/test_cua_window_glow_proxy.py`.

## [2.1.4] - 2026-12-12

### 修正

- 修正於 Antigravity v2.40.0（本機介面改由 `http://127.0.0.1:<port>` 提供服務）環境下，Sidecar 無法掛載視窗、導致左側欄入口與 `@cu:` 選單不顯示的問題（Fixes #1）。
  - `cdp-host.mjs` 新增並匯出 `isLoopbackHubUrl`，同時支援 `https:` 與帶明確埠號的本機 `http:` 位址（排除帶帳密或無埠號位址）。
  - 匯出 `readLocalMainBundle`，僅於 `https:` 時傳入 `rejectUnauthorized: false`，於 `http:` 時改用 `node:http` 的 `get`，並對不合法來源安全拒絕。
  - `attachTarget` 探測新增宿主頁面識別（`globalThis.createFileRoute || globalThis.electronNative || globalThis.sshRemote`），避免誤注入內建瀏覽器開啟的其他本機開發伺服器網頁。
  - `poll()` 於找不到可連線視窗時明確寫入 `lastError`，不再靜默無錯誤訊息。
- `tests/test_sidecar.mjs` 補齊 `isLoopbackHubUrl` 與 HTTP/ETag `readLocalMainBundle` 單元測試，並與 `agy-powertools` v2.20.4 完成實機並存驗證。

### Fixed

- Fixed Sidecar failing to attach on Antigravity v2.40.0 where the local UI switched from `https://127.0.0.1` to `http://127.0.0.1:<port>`, causing missing sidebar and `@cu:` entries (Fixes #1).
  - Added and exported `isLoopbackHubUrl` in `cdp-host.mjs` to accept both `https:` and explicit-port `http:` loopback origins (rejecting credentials or missing/zero ports).
  - Exported `readLocalMainBundle` with safe invalid-URL rejection, using `node:http` for `http:` and passing `rejectUnauthorized: false` only for `https:`.
  - Added a host-app probe guard (`globalThis.createFileRoute || globalThis.electronNative || globalThis.sshRemote`) in `attachTarget` to avoid injecting into unrelated local dev server pages opened in the built-in browser.
  - Set an explicit `lastError` in `poll()` when no attachable Antigravity window is found.
- Added unit tests for `isLoopbackHubUrl` and HTTP/ETag `readLocalMainBundle` in `tests/test_sidecar.mjs`, and verified live coexistence with `agy-powertools` v2.20.4.

## [2.1.3] - 2026-12-09

### 修正

- 修正於 Antigravity v2.39.0 環境下，輸入 `@` 時 Browse 清單未顯示 `Computer Use` 分類的問題。
  - `native-bindings.js` 新增掃描 `__agyScopeOriginals` 與 `__agyScopeExports`，相容新版打包模組探索。
  - `native-injector.js` 改以 React Context `dynamicContextCategories`（搭配保活監聽與舊版回退）將 `Computer Use` 註冊回 `@` Browse 選單。
- 徹底修復背景自動點擊 Chrome「允許遠端偵錯嗎？」時，`cua-driver` 虛擬游標浮到最頂層（覆蓋 Antigravity 或其他前景程式）的現象。
  - 檢視與點擊所有候選 Chrome 視窗前均無條件啟動 Z-Order 鎖定（包含內嵌於一般 Chrome 分頁標題下的提示視窗）。
  - `pin_allow_cursor.py` 新增目標與前一視窗置頂狀態一致性防護（避免緊鄰 `WS_EX_TOPMOST` 時被 Win32 拉回最頂層），並於前景落在置頂視窗（如工作列）時改取首個非置頂視窗層級比對。
  - 排除最小化與離屏 Chrome 回退視窗（如 `(-31989, -32000)`），並透過 `agy-chrome-allow` 標題識別專屬游標，避免被納入 `preexisting` 而跳過隱藏或降層。
  - 將 `agy-chrome-allow` 的 `idle_hide_ms` 由預設 `15000 ms` 縮短為 `350 ms`、補上 4 秒非阻塞 `settle` 收尾緩衝，並在點擊結束後自動呼叫 `set_agent_cursor_enabled(..., enabled: false)` 立即停用該工作階段的游標顯示。

### Fixed

- Fixed `Computer Use` not appearing in the `@` Browse menu on Antigravity v2.39.0.
  - Updated `native-bindings.js` to also scan `__agyScopeOriginals` and `__agyScopeExports` for bundled UI module discovery.
  - Updated `native-injector.js` to register `Computer Use` via React Context `dynamicContextCategories` (with keep-alive re-sync and legacy fallback).
- Fixed the `cua-driver` virtual cursor (`agy-chrome-allow`) leaking onto the topmost layer over foreground windows while auto-clicking Chrome's *"Allow remote debugging?"* button.
  - Unconditionally watch every candidate Chrome window HWND before `get_window_state` and `click` (including dialogs embedded in normal tabbed Chrome windows).
  - Added a `target_topmost == prev_topmost` check before `SetWindowPos` insert-after in `pin_allow_cursor.py`, skipped `WS_EX_TOPMOST` foreground windows when computing the non-topmost floor, and filtered out minimized/offscreen Chrome fallback windows (e.g. `(-31989, -32000)`).
  - Identified `agy-chrome-allow` overlays by window title so stale overlays from earlier runs are never shielded by `preexisting` and remain pinned or hidden even after the modal closes.
  - Lowered `agy-chrome-allow` `idle_hide_ms` from `15000 ms` to `350 ms`, added a non-blocking `settle` window (`4.0 s`), and disabled `set_agent_cursor_enabled` right after Allow clicks complete.

## [2.1.2] - 2026-12-09

### 新增

- 背景點「允許遠端偵錯嗎？」不再依螢幕尺寸、座標或這台電腦以前看過的畫面。每次都在當下找出對話框。
  - 標題必須包含 Chromium 官方翻譯裡的完整句子。只出現「remote debugging」不會點。
  - 按鈕文字必須和官方的「允許」完全一致。內建 82 個語系，來源是 Chromium 的 `generated_resources`。不認識的語言不點。
  - 同一視窗裡有兩顆允許時，兩顆都不點。兩個都符合的對話框視窗，會各點一次。
  - 其他螢幕、被別的視窗擋住的對話框也會點。最小化的略過。只掃 `chrome.exe`，不點 Edge。
  - 點擊仍只帶程序編號和按鈕代碼，不猜座標。釘虛擬游標若失敗，點擊仍會進行。
- 用安裝腳本取得、且在 `main`、沒有本機修改時，背景 `git pull` 若更新到 sidecar、`bin/` 或 `mcp_config.json`，會等沒有進行中的操作、也沒有正在點允許，再只重啟 sidecar 與 MCP。Antigravity 本身不重開。只改 README 或 CHANGELOG 不重啟。設定仍是改完立刻生效。
- 設定新增「游標顏色」，預設「自動（跟 Antigravity 強調色）」。讀的是客戶端的 `--primary`，讀不到時用 `#4CCCE0`。取樣到的色碼不會寫回設定。
  - 「邊框顏色」的自動改成「自動（跟著游標）」。自己選的色票或自訂顏色直接使用。
  - 設定頁的開關、主要按鈕和選取的色票也用同一個強調色。左側設定頁與右側面板用同一組色票和台灣用語。
  - 邊框光暈和點擊時的脈衝會用這個顏色。`cua-driver` 沒有顏色欄位，站著的虛擬箭頭仍是驅動程式自己的色票。點允許用的 `agy-chrome-allow` 游標不跟這個設定變色。

### Added

- The background click on "Allow remote debugging?" no longer depends on screen size, coordinates, or a picture of this computer. The dialog is found live each time.
  - The title must contain a full phrase from Chromium's official translations. Bare "remote debugging" is not clicked.
  - The button label must match the official Allow text exactly. Eighty-two locales are bundled from Chromium `generated_resources`. An unknown language is left alone.
  - Two Allow buttons in one window means neither is clicked. Two matching dialog windows are each clicked once.
  - Dialogs on other screens, including ones covered by another window, are included. Minimized windows are skipped. Only `chrome.exe` is scanned; Edge is not clicked.
  - The click still sends only the process id and the button token. If pinning the virtual cursor fails, the click still runs.
- On a script install that is on a clean `main`, a background `git pull` that changes the sidecar, `bin/`, or `mcp_config.json` waits until nothing is in progress and no Allow click is active, then restarts only the sidecar and MCP. Antigravity itself stays open. README or CHANGELOG-only updates do not restart anything. Settings still apply as soon as they are saved.
- Settings add **游標顏色** (cursor color), defaulting to automatic, which follows the Antigravity `--primary` accent and falls back to `#4CCCE0`. The sampled hex is not written back into settings.
  - Automatic **邊框顏色** (border color) follows the cursor. A chosen swatch or custom color is used as entered.
  - Settings switches, primary buttons, and the selected swatch use the same accent. The left settings page and the right panel share the same swatches and Taiwan wording.
  - The glow border and the click pulse use this color. `cua-driver` has no color field, so the standing virtual arrow keeps the driver's own palette. The `agy-chrome-allow` cursor used for the Allow click does not follow this setting.

## [2.1.1] - 2026-12-09

### 新增

- 聊天框的 Computer Use 清單會依 Chrome 連線狀態多一列，不必先開一段 AI 對話。
  - 遠端偵錯已開啟、正在等「允許」時，顯示可點的「連線 Chrome」。說明是「點一下，會在背景按下允許」。
  - 偵錯埠暫時讀不到時，顯示可點的「重新連線 Chrome」。
  - 還沒到 `chrome://inspect/#remote-debugging` 勾選時，同一區改成不能點的提示，請使用者自己去勾選。
  - 已經連上時不再多這一列，直接列出分頁。
  - 這一列是動作，不會把一段文字插進對話框。`@` 選 Computer Use，或直接輸入 `@cu:`、`@chrome:`、`@tab:`，都會看到它。
- 點「連線 Chrome」之後，外掛自己在背景按 Chrome「允許遠端偵錯嗎？」的「允許」／「Allow」／「允许」。
  - 只點這個對話框上的允許。不點「拒絕」／「Deny」、不點「前往設定關閉」／「Turn off in settings」，也不點網頁裡的允許，或相機、麥克風、位置、通知那類網站權限。
  - `chrome-devtools` 正在等同一顆授權時也會點。設 `CUA_AUTO_ALLOW_DEBUGGING=0` 就改回完全手動。
- `@cu:` 選單如果還開著，連線完成會再向 sidecar 要一次目標。
  - 「連線 Chrome」從列表消失，改列出目前的 Chrome 分頁。
  - 輸入框裡的 `@cu:` 不會被清掉，選單也不會被關掉再打開。選單本來就沒開時，不會主動把它打開。
  - 側欄「即時目標」本來就會在連上後自己重整，這次沒有改那條路徑。

### 修正

- 背景點「允許」只帶 Chrome 的程序編號和按鈕代碼，並用背景投遞。多帶視窗目標時，`cua-driver` 會直接拒絕這個對話框，按鈕就停在畫面上。
- 這次點擊用獨立的 `agy-chrome-allow` 游標，不跟 AI 平常操作視窗用的 `agy-cursor` 共用同一隻。
  - 虛擬游標的視窗通常鋪滿整片螢幕。它若被拉到前景程式上面，會被壓回「允許遠端偵錯嗎？」對話框的上一層，所以不會留在 Antigravity 或其他程式上。
  - 已經在前景視窗底下的游標不會被搬走，也不會被隱藏。
  - 對話框關掉之後，只隱藏這次新出現的那層。點擊前就已經顯示的游標留在原處。

### Added

- The Computer Use row in the chat `@` menu follows Chrome's connection state, without starting an AI turn.
  - While remote debugging is on and waiting for approval, it shows a clickable **Connect Chrome** row ("click once and Allow is pressed in the background").
  - When the debugging port cannot be read, it shows a clickable **Reconnect Chrome** row.
  - When remote debugging has not been enabled at `chrome://inspect/#remote-debugging`, the same row becomes a disabled hint.
  - Once Chrome is connected, the extra row is omitted and open tabs are listed.
  - The row is an action. It does not insert text. It appears for `@` → Computer Use, and for `@cu:`, `@chrome:`, and `@tab:`.
- After **Connect Chrome**, the plugin itself clicks **Allow** / **允許** / **允许** on Chrome's "Allow remote debugging?" dialog in the background.
  - Only that dialog's Allow button is clicked. Deny, Turn off in settings, an Allow button inside a web page, and site permission prompts (camera, microphone, location, notifications) are left alone.
  - The same click runs while `chrome-devtools` is waiting on that approval. Set `CUA_AUTO_ALLOW_DEBUGGING=0` to leave the dialog manual.
- If the `@cu:` menu is still open when the connection finishes, the list is loaded again.
  - **Connect Chrome** disappears and the current Chrome tabs are shown.
  - The typed `@cu:` is left in the composer, and the menu is not closed or reopened. If the menu was not open, it is not opened.
  - The sidebar Live Targets view already reloads itself after connect; that path is unchanged.

### Fixed

- The background Allow click sends only the Chrome process id and the button token, with background delivery. Including a window target makes `cua-driver` reject this dialog, so the button stays on screen.
- This click uses its own `agy-chrome-allow` cursor instead of the `agy-cursor` session used when the AI operates other windows.
  - The virtual cursor window usually covers the whole screen. If it is raised above the foreground app, it is moved back to the layer just above the "Allow remote debugging?" dialog, so it does not stay on top of Antigravity or any other app.
  - A cursor that is already behind the foreground window is not moved or hidden.
  - After the dialog closes, only an overlay that appeared for this click is hidden. Overlays that were already visible stay where they are.

## [2.1.0] - 2026-12-08

### 新增

- 連上 Chrome 遠端偵錯時，外掛會用 `cua-driver` 在背景點擊「允許遠端偵錯嗎？」的「允許」。只點這個對話框，不點網頁裡的允許，也不點拒絕或「前往設定關閉」。`chrome-devtools` 正在等待授權時也會點。設 `CUA_AUTO_ALLOW_DEBUGGING=0` 可改回手動。

## [2.0.1] - 2026-12-07

### 新增

- 在 Antigravity 對話送出 `/computer-use-guide` 即可查看 Computer Use 教學，涵蓋首次設定、目標選取、Chrome 連線與外掛更新。
- 首次安裝成功後會提示教學指令。由 Antigravity 協助安裝時，安裝代理會先詢問使用者是否想看教學。

### 修正

- 一次 Chrome 分頁查詢逾時後，Computer Use 會保留仍開啟的偵錯連線，重新整理時可沿用已核准的連線。Chrome 建立新連線時仍需要核准。

## [2.0.0] - 2026-12-07

### 新增

- Computer Use 設定與控制台整合原生中央設定頁、右側擴充面板、環境健檢與即時目標。光暈與游標相關設定可即時套用。
- 聊天框的 `@` 新增 Computer Use 分類。透過 `@cu:` 可選取 Chrome 分頁或 Windows 桌面視窗。Antigravity 未啟用除錯埠時可回退至舊版 Chrome 分頁規則。
- 在「即時目標」可向 Chrome 申請連線。使用者於 Chrome 核准後，外掛即可列出目前打開的分頁。
- 中央即時目標、右側面板與 `@cu:` 選單顯示 Chrome 本機快取的網站圖示，以及 Windows 視窗或應用程式的圖示。

### 修正

- 改善左側入口的啟動與切頁速度，避免 Computer Use 和 Powertools 反覆移動側欄項目，造成滑鼠懸停閃爍和單擊失效。
- 隔離 Computer Use 的元件探測函式，避免干擾 Powertools 的初始化與中文化。修正右側面板在淺色主題下的文字對比。
- 支援中文視窗標題與 Chrome 需要核准的遠端偵錯模式，健檢可區分偵錯尚未啟用、等待授權及已連線。
- 即時目標沒有可用的對話輸入框時，可將目標參照複製到剪貼簿。複製或更新失敗時，控制台會顯示對應的狀態。
- 安裝與更新腳本會回報 Git 失敗。README 和代理安裝手冊補齊捷徑重開、Chrome 授權、v1.x 遷移與更新方式。

### 移除

- 舊版 Chrome Tabs MCP 面板及其工具註冊由 Computer Use Sidecar 接替。

## [1.4.1] - 2026-12-05

### Added
- **MCP 工具行為標註 (`annotations`)**：於 `bin/cua_window_glow_proxy.py` 為全部 4 個虛擬 MCP 工具（`open_chrome_tabs_picker`、`refresh_chrome_tabs_app`、`poll_chrome_tabs_app`、`set_chrome_tabs_prefs_app`）補齊完整四項標準布林標註（`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`），完全對應各工具之真實行為（不更動既有 Favicon 抓取與冷啟動邏輯）。
- **隔離自動化測試與 Windows CI (`tests/test_cua_window_glow_proxy.py`、`.github/workflows/test.yml`)**：新增同時相容 `pytest` 與內建 `unittest` 的測試套件（全程使用暫存目錄與 Mock 隔離，不觸碰真實 Chrome 或使用者設定檔），並配置 `windows-latest` GitHub Actions CI。

## [1.4.0] - 2026-11-26

### Added
- **多視窗 `heuristic` 與 Chrome 遠端桌面 `<canvas>` 自動 CDP 救援通道 (`bin/cua_cdp_rescue.py`)**：
  - 當同時開啟多個最大化 Chrome 視窗、高 DPI 縮放或遠端桌面服務導致上游 `cua-driver.exe` 落入 `heuristic (title-only)` 唯讀限制時，代理層自動無縫切換至本機 `DevToolsActivePort` WebSocket 執行背景截圖 (`Page.captureScreenshot`)、`<canvas>` 像素座標滑鼠點擊／雙擊／右鍵／拖曳／滾輪 (`Input.dispatchMouseEvent`) 與鍵盤輸入 (`Input.dispatchKeyEvent`)，並同步驅動同色圓角螢光外框與 `Cua.ProxyCursorOverlay` 分頁感知虛擬游標，全程不搶本機實體滑鼠。
- **`chrome-devtools` MCP 視覺外框與虛擬游標代理 (`bin/cua_devtools_glow_proxy.py`、`mcp_config.json`)**：
  - 為 `chrome-devtools-mcp --autoConnect` 掛載 `--devtools-proxy`（含 Win32 Job Object 防孤兒行程），自動追蹤 `pageId` 與 `[selected]` 分頁標題，使 DevTools 操作同樣具備 Tab-Aware 同色圓角螢光外框 (`#4CCCE0`) 與虛擬游標回饋。

### Fixed
- **修正高解析度（2.8K / 4K 200% DPI）最大化視窗光暈過細與螢幕截圖不可見問題 (`bin/cua_window_glow_proxy.py`、`bin/cua_cdp_rescue.py`)**：
  - 根因：最大化視窗貼齊螢幕邊緣時，純外側光暈會被螢幕邊界與工作列裁切，在 `2880×1620`（200% DPI）螢幕上僅剩極細實心線；且先前預設啟用 `WDA_EXCLUDEFROMCAPTURE` 導致 `get_desktop_state` 截圖無法拍到外框。
  - 修正：改為 **DPI 自適應雙向圓角霓虹光暈**（200% DPI 下具備 `8px` 高亮白芯青色邊框 + 向內平滑漸層 `60px` 霓虹內光暈 + 向外 `28px` 外光暈），最大化視窗亦能完整呈現飽滿柔和光暈且點擊完全穿透；並將 `CUA_EXCLUDE_FROM_CAPTURE` 預設改為 `false` 以便截圖／錄影直接驗證。
  - 新增「前景揭曉計時（Foreground-Reveal Hold）」：當 Chrome 在背景被 Antigravity 蓋住時暫緩倒數，待使用者切回目標分頁才開始計算完整 9 秒呼吸光暈。
- **徹底阻絕跨分頁／開新分頁（`Ctrl+T`「新分頁」）虛擬游標與外框殘留 Bug (`bin/cua_window_glow_proxy.py`、`bin/cua_cdp_rescue.py`)**：
  - 新增 **60 FPS（`16ms`）全時段跨分頁游標防漏守衛（`_guard_browser_hwnd`）**，即使外框已淡出或 `cua-driver` 游標仍在停留時間內，只要使用者切分頁或開啟「新分頁」，`<16ms` 內立即強制隱藏 `Cua.AgentCursorOverlay` 與 `Cua.ProxyCursorOverlay`。
  - 嚴格禁止瀏覽器操作在缺少分頁標題時退化為全視窗顯示（`is_browser=True` 強制要求三層快取核對 `expected_tab_title`），並移除盲目讀取視窗標題的寬限期，改為僅接受該 `tab_id` 回傳的真實標題更新。
- **修正離螢幕輔助視窗干擾、跨 MCP 重啟綁定失效與 `browser_ref_stale` 自動重試 (`bin/cua_window_glow_proxy.py`)**：
  - 過濾不可見／離螢幕背景輔助視窗（如 `Chrome 遠端桌面 [off-screen]`），避免洗掉主視窗 `target_id`，同時完整保留可見的遠端桌面 PWA 視窗與 `remotedesktop.google.com` 分頁。
  - 新增 `tab_bindings_cache.json` 跨重啟持久化快取、漏傳 `session` 自動補齊 `"agy-cursor"`、背景重綁閒置門檻拉長至 `90s`，以及遇到 `browser_ref_stale` 時在 `0.2s` 內自動重抓快照依 `(role, name)` 無縫重試。

## [1.3.1] - 2026-11-25

### Fixed
- **修正刷新分頁後網站綁定失效的問題 (`bin/cua_window_glow_proxy.py`、`ui/chrome_tabs_picker.html`)**：
  - 根因：`cua-driver` 每次呼叫 `get_browser_state(pid, window_id)` 重新掃描分頁時都會重新配發新的 `target_id` 與 `tab_id` UUID，導致側邊欄誤判已綁定分頁已關閉而清除勾選與對話框 Context Pill，同時也讓先前貼入對話框的舊 `target_id`/`tab_id` 過期。
  - 修正 1（跨刷新持久 `stable_id`）：代理層為每個分頁配發跨刷新不變的 `stable_id`（支援分頁拖曳排序、未讀數字變動與同分頁導覽追蹤），前端改以 `stable_id` 維護勾選狀態並自動無縫同步最新底層 ID 至對話框 Context Pill，無論手動刷新或自動刷新多少次都不再掉綁定。
  - 修正 2（舊版 `target_id`/`tab_id` 透明自動映射）：代理層攔截 `get_browser_state` 與 `browser_*` 呼叫時，若偵測到傳入刷新前的舊 `tab_id`/`target_id`，自動透明替換為最新有效綁定 ID，徹底消除 `is not a live binding in this session` 錯誤，並在 AI 執行瀏覽器操作期間自動暫緩背景重綁 20 秒。

## [1.3.0] - 2026-11-25

### Added
- **「`● 瀏覽中`」即時分頁標記與 `@chrome-tab-current` 同步**：
  - 後端代理層 (`bin/cua_window_glow_proxy.py`) 以 Win32 `EnumWindows`（依 Z-Order）與 `GetWindowTextW` 直接讀取各 Chrome 視窗的即時標題（相容多設定檔後綴、音訊與高記憶體提示），在 `< 0.2ms` 內精準標記目前瀏覽器正在查看的分頁 (`viewing: true`) 與多視窗停留分頁 (`window_active: true`)。
  - 自動同步固定規則 `@chrome-tab-current`（`🟢 目前瀏覽中：<標題>`），在對話框直接輸入 `@current` 即可鎖定當下正在看的網頁。
- **零閃爍即時刷新（預設開啟）＋ 可記憶開關 ＋ 保留手動刷新 (`ui/chrome_tabs_picker.html`)**：
  - 新增雙層快取輪詢工具 `poll_chrome_tabs_app`（Win32 `< 1ms` 切換偵測 + 非阻塞背景 CDP 同步）與設定持久化工具 `set_chrome_tabs_prefs_app`（儲存於 `%LOCALAPPDATA%\antigravity-computer-use\ui_prefs.json`，不影響 Git 乾淨狀態）。
  - 側邊欄頂端同時提供 **`[● 即時]` 自動刷新切換鈕（預設開啟、跨重開記憶）** 與 **手動刷新旋轉按鈕**；前端採用狀態指紋差異比對（Fingerprint Diff），無變動時零 DOM 重繪、懸停與點擊絕不閃爍。

## [1.2.0] - 2026-11-25

### Added
- **背景無感自動更新（Silent Auto-Update）**：
  - 每次 Antigravity 啟動 `computer-use` MCP 時，代理層 (`bin/cua_window_glow_proxy.py`) 會延遲 4 秒於背景自動檢查 `origin/main` 並執行安全的 `git pull --ff-only`（預設每 6 小時檢查一次，不阻塞啟動、不彈黑窗）。
  - 內建多重保護護欄：僅在 `main` 分支且工作目錄無未提交修改時才會拉取更新；離線或有本機修改時靜默略過、絕不覆寫使用者修改。
  - 支援於 `mcp_config.json` 透過 `CUA_AUTO_UPDATE`（預設 `"true"`）與 `CUA_AUTO_UPDATE_INTERVAL_HOURS`（預設 `"6"`）客製開關與頻率。
  - 若背景自動拉取了新版程式，側邊欄 `Chrome Tabs` 底部狀態列會低調提示更新版本。

## [1.1.0] - 2026-11-25

### Changed
- **側邊欄「Chrome Tabs」介面全面重新設計 (`ui/chrome_tabs_picker.html`)**：
  - 採用 **Geist 極簡黑白灰（Monochrome）** 設計系統（深色／淺色自適應、切換主題時零閃爍動畫抑制），移除所有舊版霓虹青色膠囊標籤與重複邊框卡片。
  - **顯示真實網站 Logo 圖示 (`favicon`)**：代理層 (`bin/cua_window_glow_proxy.py`) 新增並行記憶體快取的 Favicon Data-URI 解析器，不受 iframe CSP 限制且對純黑透明背景 Logo 自動做深色模式反白對比保護；系統頁與 `localhost` 則搭配 `1.5px` 精準幾何向量圖示。
  - **單擊綁定 + 多選分頁 + 全鍵盤操控**：點擊整列即可一鍵切換綁定，點擊右側勾選圓圈（或 `Ctrl/Cmd + Click`）可同時綁定多個分頁至對話；支援 `/`（或 `Ctrl+K`）聚焦搜尋、`↑`/`↓`/`Enter`/`Esc` 鍵盤導覽與 Hover 複製 `@chrome-tab` 標籤。
  - 多個 Chrome 視窗開啟時自動顯示極簡視窗分組標題，並淨化離線狀態提示文字。

## [1.0.0] - 2026-11-22

### Added
- **背景桌面與 Chrome 操控整合 (`mcp_config.json`)**：整合 `cua-driver`（含 `--grant existing-profile`）與 `chrome-devtools-mcp`（`--autoConnect`），全程不搶實體滑鼠與前景視窗焦點。
- **分頁感知（Tab-Aware）同色圓角螢光外框代理 (`bin/cua_window_glow_proxy.py`)**：
  - 自動同步 `cua-driver` 虛擬游標顏色（如 `agy-cursor` → `#4CCCE0`），並與 `Cua.AgentCursorOverlay` 一併鎖定於目標視窗正上方一層 Z-Order。
  - 30 FPS 追蹤 Chrome 作用中分頁，切到目標分頁才顯示外框與虛擬游標、切走立即隱藏。
  - 內建 Windows Job Object 防孤兒行程機制。
- **聊天框 `@` 分頁即時同步**：自動將開啟中的 Chrome 分頁同步為 `~/.gemini/config/rules/chrome-tab-*.md`（`trigger: manual`，未選取時 0 Token），可於聊天框直接輸入 `@chrome-tab` 或關鍵字指定操作網頁。
- **Antigravity MCP App 側邊分頁選擇面板 (`ui/chrome_tabs_picker.html`)**：支援搜尋、重整與一鍵 `+ 加入對話框`（`updateModelContext()`）。
- **自動化部署與維護腳本 (`scripts/install.ps1`、`scripts/update.ps1`、`scripts/doctor.ps1`)** 與 Agent 專用自動安裝指南 (`INSTALL_FOR_AGENT.md`)。
- **內建安全規則與診斷技能 (`rules/AGENTS.md`、`skills/computer-use-setup/`、`skills/cua-driver/`)**。
