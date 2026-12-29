<!-- Computer Use 外掛 GitHub 專案主說明書（繁體中文）：提供完整功能介紹、安裝部署、Chrome 授權、使用教學、更新維護與設定參考 -->
<div align="center">
  <img src="assets/cover.jpg" width="760" alt="AI // COMPUTER-USE for Antigravity（電腦操控外掛）" />
  <h1>Antigravity Computer Use</h1>
  <p><strong>Google Antigravity 背景桌面與已登入 Chrome 操控增強外掛</strong></p>
  <p>不搶實體滑鼠與前景焦點、原生 <code>@cu:</code> 分頁與視窗選擇器、統一控制台面板、高 DPI 雙向霓虹光暈、60 FPS 跨分頁防漏守衛與背景自動授權</p>
  <p>
    <a href="https://github.com/novoicefire/antigravity-computer-use/releases"><img src="https://img.shields.io/github/v/release/novoicefire/antigravity-computer-use?label=Release&color=2563eb" height="20" alt="Release" /></a>
    <a href="https://github.com/novoicefire/antigravity-computer-use/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/novoicefire/antigravity-computer-use/test.yml?label=CI" height="20" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/novoicefire/antigravity-computer-use?label=License&color=16a34a" height="20" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0f172a" height="20" alt="Windows 10 | 11" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.15-339933" height="20" alt="Node.js >= 22.15" />
    <img src="https://img.shields.io/badge/Python-%3E%3D3.10-3776ab" height="20" alt="Python >= 3.10" />
    <img src="https://img.shields.io/badge/Chrome-144%2B-4285f4" height="20" alt="Chrome 144+" />
  </p>
  <p><strong>繁體中文</strong> | <a href="README.md">English</a></p>
  <p>
    <a href="#核心特色">核心特色</a> |
    <a href="#安裝與啟用">安裝與啟用</a> |
    <a href="#使用教學">使用教學</a> |
    <a href="#持續更新與環境診斷">持續更新與診斷</a> |
    <a href="#客製化設定-mcp_configjson">客製化設定</a> |
    <a href="#專案結構">專案結構</a> |
    <a href="#更新紀錄">更新紀錄</a> |
    <a href="#常見問題排錯faq">常見問題</a>
  </p>
</div>

> 透過本機 `cua-driver` 與 `chrome-devtools` 雙代理層搭配官方 Sidecar 控制台運作，不改寫 Antigravity 主程式檔案，並支援與 **Agy Powertools** 安全共存。

---

## 核心特色

| 模組 | 功能亮點 |
| :--- | :--- |
| **背景桌面操控** | 透過 `cua-driver`（Windows UI Automation + Background `PostMessage` + Synthetic-Pen Injection）操作桌面軟體與視窗，保留實體滑鼠與前景視窗焦點。 |
| **已登入 Chrome 分頁感知** | 透過 `existing-profile` 與 `--autoConnect` 直接操作平常已登入的 Chrome（保留登入狀態、Cookie 與擴充功能），即使被蓋在下方或使用者切換至其他分頁仍可背景操作與截圖。 |
| **原生 `@` 與 `@cu:` 目標選擇器** | 在聊天框輸入 `@` 選擇 **Computer Use**（或直接輸入 `@cu:`），即時顯示帶真實網站 / 程式圖示與 `● 瀏覽中` 標記的 Chrome 分頁與 Windows 桌面視窗。Chrome 還沒連上時，同一清單會出現「連線 Chrome」，點下去就連線，不會把文字插進對話框。選取目標後以原生 `@` 標籤插入，不汙染 `rules/`。 |
| **統一設定與控制台面板（中英雙語）** | 同時提供左側導覽欄「**Computer Use**」中央全頁控制台與右側 Sidecar 輔助面板，支援繁體中文／English 雙語（預設依系統自動偵測、右上角提供 `EN / 繁中` 一鍵切換），包含光暈／游標即時熱載入、預覽、環境健檢、即時目標與依版本狀態顯示的一鍵更新。 |
| **高 DPI 光暈 ＋ 60 FPS 防漏守衛** | 依螢幕 DPI 自適應渲染雙向圓角霓虹外框（`agy-cursor` → `#4CCCE0`）並釘在目標視窗 Z-Order 正上方；60 FPS（`<16ms`）監控分頁標題，切走或開新分頁瞬間隱藏外框與游標。 |
| **Chrome 遠端偵錯自動授權** | 點擊「連線 Chrome」或 `chrome-devtools` 等待授權時，外掛會透過 `cua-driver` 在背景自動點擊 Chrome「允許遠端偵錯嗎？」的「**允許**」（不影響網站權限彈窗，設 `CUA_AUTO_ALLOW_DEBUGGING=0` 可改回手動）。 |
| **CDP 救援通道 (`<canvas>`)** | 內建零依賴本機 CDP WebSocket 救援通道（`bin/cua_cdp_rescue.py`），在多視窗 `heuristic` 限制或 Chrome 遠端桌面等 `<canvas>` 畫面自動切換背景座標操控與截圖。 |
| **檔案存取與 Git 自動更新** | 支援透過 `browser_download` / `browser_set_input_files` 無痛上傳下載，並內建安全護欄的背景 `git pull --ff-only` 自動更新。 |

---

## 安裝與啟用

> **系統需求**：Windows 10 / 11、Google Antigravity、Google Chrome（建議 144+，僅用桌面功能可不開 Chrome）。缺少 Git、Python 3.10+（自動安裝 3.12 含 `py`）、Node.js LTS（至少 22.15）或 `cua-driver` 時，安裝腳本會自動補齊。

### 方式一：讓 Antigravity 代理全自動安裝（推薦）

在 Antigravity 貼上下列提示詞，代理會閱讀 [INSTALL_FOR_AGENT.md](./INSTALL_FOR_AGENT.md) 並完成安裝與環境健檢：

```text
請閱讀 https://github.com/novoicefire/antigravity-computer-use 的 INSTALL_FOR_AGENT.md，依照手冊在這台電腦安裝並驗證 Computer Use 外掛。
```

### 方式二：PowerShell 一行指令安裝

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

腳本會將外掛安裝至 `%USERPROFILE%\.gemini\config\plugins\computer-use`、為 Antigravity 捷徑補上 `--remote-debugging-port=0` 並執行 `scripts/doctor.ps1`。若原本已是乾淨的 Git 安裝，會自動以 `git pull --ff-only` 更新；舊的非 Git 目錄會先改名備份。

> 若想手動下載離線封存包，亦可至 [GitHub Releases](https://github.com/novoicefire/antigravity-computer-use/releases) 下載對應版本的 `computer-use-v<version>.zip` 與 `.sha256` 校驗檔（建議仍透過 Git 追蹤安裝以保留背景自動更新能力）。

### 首次啟用步驟

1. **完整結束 Antigravity**，再用安裝程式修補過的 Antigravity 捷徑重新開啟（以載入原生 `@` 選單與左側欄入口所需的本機除錯介面）。
2. 在 Antigravity 的「外掛」頁面確認 **Computer Use** 已啟用。
3. 點擊左側導覽欄的 **Computer Use**（或右側面板的 **+ → Computer Use**），進入「**系統與更新**」（右側面板為「**系統**」）確認連線狀態。若原生整合尚未連線，可點選「**修補除錯埠捷徑**」並用該捷徑重開 Antigravity。

### 連線至已開啟的 Chrome（Chrome 144+）

1. 在平常使用的 Chrome 前往 `chrome://inspect/#remote-debugging`，勾選「**允許遠端偵錯**」並保持 Chrome 開啟。
2. 在 Computer Use 控制台切換到「**即時目標**」並點擊「**連線 Chrome**」。
3. 外掛會在背景使用電腦操作點擊 Chrome「允許遠端偵錯嗎？」裡的「**允許**」（不移動實體滑鼠）。若授權提示仍停留，手動點擊一次後回到控制台確認分頁清單已列出即可。

---

## 使用教學

安裝完成後，可隨時在 Antigravity 對話框輸入 `/computer-use-guide` 查看互動快速入門（對應技能檔：[skills/computer-use-guide/SKILL.md](./skills/computer-use-guide/SKILL.md)）。

### 1. 用 `@` / `@cu:` 即時指定 Chrome 分頁或 Windows 視窗
- 在聊天框輸入 **`@`** 並選擇 **Computer Use**，或直接輸入 **`@cu:`**（亦可輸入 `@tab:` / `@win:` 篩選），即可從清單點選開啟中的 Chrome 分頁或桌面視窗。
- 選中後會以原生 `@` 標籤附加至輸入框，接著在同一則訊息描述工作即可：
  - 「整理這個分頁的重點並填寫表單，不要搶我滑鼠」
  - 「在背景幫我讀取這個記事本視窗的內容」

### 2. 使用「Computer Use」設定與控制台面板
- **外觀與行為**（右側面板為「**外觀**」）：即時熱調整介面語言（`自動 / 繁體中文 / English`，頂部亦附 `EN / 繁中` 一鍵切換）、螢光邊框開關、游標與邊框色碼（`auto`／預設色票／自訂色盤）、停留秒數、截圖排除（`WDA_EXCLUDEFROMCAPTURE`）、光暈閃爍預覽、`@` 選單與桌面視窗顯示開關、左側欄入口與自動更新間隔（修改立即生效，免重啟 MCP）。
- **即時目標**：搜尋與篩選（`全部 / Chrome / 視窗`）、桌面視窗「閃一下」定位，並點選附加分頁或視窗至目前對話（無聚焦輸入框時自動複製目標參照至剪貼簿）。
- **系統與更新**（右側面板為「**系統**」）：視覺化檢視 OS、Antigravity CDP、Chrome 遠端偵錯、`cua-driver`、Python / Node / Git 狀態，提供一鍵「修補除錯埠捷徑」、「檢查更新」（偵測到新版時自動顯示對應的更新／升級按鈕與即時進度紀錄）以及 GitHub／版本紀錄／問題回報快速入口。

### v2.5.0 目標選取技巧

- **多選**　開啟「即時目標 → 多選」，勾選不同分頁和視窗，再按「附加至對話」。搜尋、切換分類或重新整理時會保留選取順序。若目標關閉或分頁換了網址，請清除後重新選取。沒有可用的對話輸入框時，請貼上已複製的參照。
- **我的最愛**　按 ☆ 收藏網站或桌面程式，再按 ★ 取消。收藏會排在同類搜尋結果前面。「我的最愛」只列出目前開啟的目標，同一網站的不同分頁仍可分開選取。
- **搜尋與別名**　按 ✎ 設定別名，例如將 GitHub 設成 `gh`，清空並儲存即可移除。同一網站來源或同一執行檔共用收藏與別名。面板搜尋支援多個關鍵字及模糊比對。試試 `gh issue`、`★`、`active` 或 `recent`。在對話框可輸入 `@tab:gh issue`、`@cu:★`、`@cu:active`、`@cu:recent`。最近使用只記錄這次 Sidecar 啟動後從面板附加或複製的目標。
- **預覽縮圖**　預設關閉。開啟後以滑鼠停留或用 Tab 鍵聚焦目標約 400 毫秒，即可預覽已連線的 Chrome 分頁或桌面視窗。按 Esc 隱藏。縮圖最大寬度 320px，只在記憶體快取 10 秒。無法擷取時請確認 Chrome 已連線或視窗未最小化。

### 3. 背景分頁截圖與 Chrome 遠端桌面最佳實務
- 使用 `get_browser_state(include_screenshot=true)` 時直接透過 CDP 擷取渲染畫面，即使 Chrome 被 Antigravity 蓋在後方或正在看其他分頁也能正常截圖。
- **「蓋在底下」優於「按 `—` 最小化」**：操作頻繁更新的畫面或 **Chrome 遠端桌面（`remotedesktop.google.com`）** `<canvas>` 時，請保持視窗未被最小化，避免 Chromium 進入省電凍結而暫停繪製。

---

## 持續更新與環境診斷

### 背景無感自動更新（預設啟用）
- 啟動後將於背景安排檢查，預設每 6 小時從 `origin/main` 執行一次安全的 `git pull --ff-only`（僅在乾淨的 `main` 分支時執行；有本機修改或離線時自動靜默略過）。
- 可在控制台「**外觀與行為 → 進階設定與自動化維護**」關閉自動更新或調整間隔（設為 `0` 可取消啟動冷卻限制，常駐時仍維持 6 小時週期檢查）。

### 立即手動更新或升級 `cua-driver`
可在控制台「**系統與更新 → 檢查更新**」檢視並觸發可用更新，或於 PowerShell 執行：

```powershell
# 僅更新外掛
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode plugin

# 僅升級底層 cua-driver（不執行 Git 拉取）
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode driver

# 更新外掛並一併升級 cua-driver（亦相容舊參數 -UpgradeDriver）
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode all
```

> 更新完成後，請完整結束 Antigravity 並從已修補的捷徑重新開啟，以載入新版 Sidecar 與 MCP 程序。

### 環境健檢、自動化測試與安全卸載

```powershell
# 環境健檢
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\doctor.ps1"

# 自動化測試（Python + Node.js Sidecar + 發行包驗證）
py -3 -m pytest -v tests
py -3 -m unittest discover -s tests -v
node --test tests/*.mjs
node scripts/build-release.mjs dist

# 安全卸載（還原未被其他外掛共用的捷徑參數並清理暫存；加上 -KeepSettings 可保留個人設定）
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\uninstall.ps1"
```

---

## 客製化設定 (`mcp_config.json`)

推薦直接從 Computer Use 的「**外觀與行為**」分頁調整（即時寫入 `settings.json` 熱載入）。下列環境變數可於 `mcp_config.json` 作為 MCP 啟動預設與覆寫開關：

| 環境變數 | 預設值 | 說明 |
| :--- | :--- | :--- |
| `CUA_GLOW_COLOR` | `"auto"` | 與 `cua-driver` 虛擬游標同色（`agy-cursor` → `#4CCCE0`），或指定 `#RRGGBB` 色碼（如 `"#A855F7"`） |
| `CUA_GLOW_HOLD_SEC` | `"3.5"` | 視窗最後操作後維持光暈外框的秒數（Chrome 分頁至少維持 `9.0` 秒並支援前景揭曉倒數） |
| `CUA_EXCLUDE_FROM_CAPTURE` | `"false"` | 設為 `"true"` 時啟用 `WDA_EXCLUDEFROMCAPTURE`，使光暈與代理游標在截圖與錄影中隱形 |
| `CUA_AUTO_UPDATE` | `"true"` | 啟動時背景自動執行 `git pull --ff-only`（設為 `"false"` 關閉） |
| `CUA_AUTO_UPDATE_INTERVAL_HOURS` | `"6"` | 背景檢查更新的最小間隔小時數 |
| `CUA_AUTO_ALLOW_DEBUGGING` | `"true"` | 連線 Chrome 或 `chrome-devtools` 等待授權時，於背景點擊「允許遠端偵錯嗎？」的「允許」（設為 `"0"` 改回手動） |

### 更新行為與目標選取

- `scripts/update.ps1` 支援 `-Mode plugin`、`-Mode driver`、`-Mode all`（舊參數 `-UpgradeDriver` 仍會一併更新兩者）。只升級驅動時不拉取外掛；更新外掛需位於指定分支，且工作區沒有未提交變更。
- `CUA_AUTO_UPDATE=false` 強制停用背景更新，`CUA_EXCLUDE_FROM_CAPTURE=true` 強制隱藏擷取畫面中的覆蓋層；其他情況依面板設定，且面板明確設定的間隔優先於環境預設值。
- 目標不明確時請重新選取。無法確認對話框時改複製參照。選單引用檔閒置 24 小時後可清理。舊版規則若無產生紀錄或曾被手動修改，將保留原檔。
- 可單獨運作。若已安裝 Agy Powertools，解除安裝會保留共用的除錯捷徑參數。

---

## 專案結構

```text
antigravity-computer-use/
├── plugin.json                         # Antigravity 外掛清單與版本 (v2.6.0)
├── assets/                             # 外掛圖示與 README 封面
├── mcp_config.json                     # cua-driver 與 chrome-devtools 雙通道視覺代理設定
├── bin/
│   ├── cua_window_glow_proxy.py        # 高 DPI 圓角霓虹外框、60 FPS 防漏守衛、設定熱載入與 ID 自癒代理
│   ├── cua_cdp_rescue.py               # 本機 CDP WebSocket 救援通道 (<canvas>/遠端桌面座標操控)
│   └── cua_devtools_glow_proxy.py      # chrome-devtools MCP 分頁感知光暈代理與授權協調
├── sidecars/control-panel/             # 官方 Sidecar 控制台與原生 @cu: / 左側欄 / 中央設定頁整合
│   ├── sidecar.json                    # Sidecar 註冊定義
│   ├── main.mjs                        # Sidecar HTTP API 與 CDP 宿主啟動器
│   ├── ui/panel.html                   # Antigravity 原生膠囊與卡片風格右側輔助面板 UI
│   └── lib/                            # i18n / settings / targets / chrome-discovery / chrome-allow / native-*
├── rules/AGENTS.md                     # 背景優先、Z-Order 鎖定、Qt/LINE 與外部動作安全規則
├── skills/
│   ├── computer-use-guide/SKILL.md     # /computer-use-guide 互動教學技能
│   ├── computer-use-setup/SKILL.md     # 環境診斷、修復與版本更新技能
│   └── cua-driver/                     # cua-driver 完整操作參考手冊
├── scripts/
│   ├── install.ps1                     # 一鍵全自動安裝與捷徑修補腳本
│   ├── update.ps1                      # 手動更新外掛與升級 cua-driver 腳本
│   ├── doctor.ps1                      # 完整環境健檢腳本
│   ├── uninstall.ps1                   # 安全卸載與捷徑還原腳本
│   └── build-release.mjs               # Release ZIP 與 SHA-256 打包腳本
├── tests/                              # Python (unittest/pytest) 與 Node.js (node:test) 隔離測試套件
├── docs/INSTALL_AGENT_EN.md            # 英文版 Agent 自動安裝手冊
├── INSTALL_FOR_AGENT.md                # 繁體中文版 Agent 自動安裝手冊
├── README.md                           # English README (專案主頁英文說明書)
└── CHANGELOG.md                        # 完整版本異動紀錄
```

---

## 更新紀錄

完整歷次變更請參閱 [CHANGELOG.md](./CHANGELOG.md)。

- **v2.6.0**：新增多 AI 工作階段並行操控架構（`cua_multi_session_overlay.py`：獨立彩色游標與名稱標籤、per-session 光暈池與 Z-Order／分頁隔離、同視窗／同分頁寫入自動 FIFO 排隊），並全面適配 `cua-driver 0.88+`（自動探測 `--legacy-mcp --idle-hide-ms 1500`、統一 `set_agent_cursor`、`browser_cdp`／`hover` 與無游標 `--no-overlay` 桌面預覽）。
- **v2.5.1**：修正從右側面板點擊目標（含批次多選）時，因 Antigravity `2.42.0` 找不到舊閉包符號而退回 `@[Chrome: ...]` 純文字的問題；現改用 Lexical 內建 `application/x-lexical-editor` 貼上機制直接插入原生 `contextScopeItemMention`（`dynamicContext`）膠囊。
- **v2.5.0** 新增跨分頁與視窗多選、選用式縮圖預覽、我的最愛、別名與多關鍵字搜尋。
- **v2.4.0**：新增 `@tab:`、`@win:` 篩選入口，可分開更新外掛與驅動（`-Mode plugin | driver | all`），並改善分頁辨識、面板重試及與其他外掛的相容性。同步換上新版外掛圖示和 16:9 README 寬版封面。
- **v2.3.2**：以全新設計的 2D 美漫貼紙風格 `512×512` 透明 PNG（`assets/logo.png`）取代舊版 `assets/logo.svg`，並同步更新 `plugin.json` 與中英雙語說明書頁首視覺。
- **v2.3.1**：於雙側面板「系統與更新」底部新增中英雙語「關於與支援」卡片（GitHub 專案／版本紀錄／回報問題），並讓頂部版本膠囊可直接點擊開啟 Releases 頁面。
- **v2.3.0**：新增完整中英雙語介面（`自動 / 繁體中文 / English`，預設 `auto` 自動偵測使非中文環境一打開即為英文，Header 附 `EN / 繁中` 一鍵切換膠囊且雙側面板、`@cu:` 選單與健檢／更新進度即時同步）、英文版升格為主說明書 [README.md](./README.md)（繁中為 [README_ZH-TW.md](./README_ZH-TW.md)）、`plugin.json` 與目標檔英文預設化，並新增 `cua-driver` 上游版本比對以隱藏無新版時的多餘升級按鈕。
- **v2.2.0**：左右面板全面重構為 Antigravity 2.40 原生膠囊與卡片設計系統（右側預設「即時目標」、左側預設「外觀與行為」），新增 Windows 11 預覽舞台、桌面視窗「閃一下」定位、非同步更新檢查與階段進度條、設定復原（Undo）及完整鍵盤無障礙支援；並修復視窗四角光暈實心方塊問題（`_corner_d_from_outer` SDF）。
- **v2.1.4**：相容 Antigravity v2.40.0 本機 `http://127.0.0.1:<port>` 介面（`isLoopbackHubUrl` / `readLocalMainBundle`），補上 `attachTarget` 宿主頁面檢查以免誤注入本機開發伺服器，並於無可用視窗時回報明確 `lastError`。
- **v2.1.3**：相容 Antigravity v2.39.0 的 `@` Browse 清單註冊（`__agyScopeOriginals` / `dynamicContextCategories`），並徹底修復背景點「允許」時虛擬游標浮回最頂層的問題（覆蓋內嵌對話框、過濾最小化 Chrome 回退視窗、`WS_EX_TOPMOST` 插入防護、將 `idle_hide_ms` 縮為 `350 ms` 並於點擊後停用該工作階段游標）。
- **v2.1.2**：背景點「允許」改對 Chromium 官方的完整標題與按鈕文字，不再看螢幕尺寸或座標；其他螢幕上的對話框也會點，不認識的語言不點。git 安裝且工作區乾淨時，更新到執行檔會在閒置後只重啟 sidecar 與 MCP。設定新增「游標顏色」，自動跟 Antigravity 強調色，邊框的自動跟著游標。
- **v2.1.1**：`@` / `@cu:` 依連線狀態顯示「連線 Chrome」、「重新連線 Chrome」或尚未開啟偵錯的提示；點下去不必先開 AI 對話，會在背景只按「允許遠端偵錯嗎？」的允許。選單還開著時，連上後改列出分頁，且不改輸入框文字。這次的虛擬游標若浮到前景程式上，會被壓回對話框那一層。
- **v2.1.0**：連線 Chrome 遠端偵錯（含 `chrome-devtools` 等待授權時）支援透過 `cua-driver` 在背景自動點擊「允許遠端偵錯嗎？」裡的「允許」（`CUA_AUTO_ALLOW_DEBUGGING=0` 可改回手動）。
- **v2.0.1**：新增 `/computer-use-guide` 互動教學技能與首次安裝提示；Chrome 分頁查詢逾時後保留已核准的偵錯 WebSocket 供重新整理沿用。
- **v2.0.0**：推出官方 **Computer Use Sidecar** 統一控制台（中央設定頁＋右側面板＋熱載入）、原生 `@` / `@cu:` 分頁與 Windows 桌面視窗選取器、網站／應用程式圖示、中文視窗標題修正，並與 Agy Powertools 安全共存。

<details>
<summary>查看 v1.x 歷史版本摘要（v1.0.0 - v1.4.1）</summary>

- **v1.4.1**：補齊虛擬 MCP 工具標準 `annotations`、新增隔離 Python 自動化測試套件與 GitHub Actions Windows CI。
- **v1.4.0**：新增多視窗 `heuristic` 與 Chrome 遠端桌面 `<canvas>` 本機 CDP 救援通道（`cua_cdp_rescue.py`）、`chrome-devtools` 視覺代理（`cua_devtools_glow_proxy.py`）、DPI 自適應雙向霓虹光暈與 60 FPS 跨分頁防漏守衛。
- **v1.3.1**：新增跨刷新持久 `stable_id` 與過期 `tab_id` / `target_id` 自動重映射，解決分頁重整後綁定失效問題。
- **v1.3.0**：新增 `● 瀏覽中` 即時分頁標記、`@chrome-tab-current` 與 Geist 側邊欄分頁選擇器即時刷新切換。
- **v1.2.0**：新增安全護欄驅動的背景無感 `git pull --ff-only` 自動更新。
- **v1.1.0**：Geist 黑白灰介面重構、Favicon Data-URI 記憶體快取解析與多視窗分組。
- **v1.0.0**：首版發佈 Windows 背景視窗操控、`existing-profile` Chrome 分頁感知與 Z-Order 霓虹外框。

</details>

---

## 常見問題排錯（FAQ）

1. **`chrome-devtools` 顯示 `Could not find DevToolsActivePort`**
   - 保持 Chrome 開啟，於 `chrome://inspect/#remote-debugging` 勾選「允許遠端偵錯」，再於 Computer Use 的「即時目標」點擊「連線 Chrome」。外掛會在背景協助點擊「允許」，若對話框仍存在請手動點一次。
2. **需要操控「以系統管理員身分執行」的視窗**
   - 以「系統管理員身分」開啟 PowerShell 執行一次：
     ```powershell
     cua-driver autostart enable
     cua-driver autostart kick
     ```
3. **左側「Computer Use」或原生 `@` 選單沒有出現**
   - 至右側面板「Computer Use → 系統」（或左側「系統與更新」）檢查 Antigravity 除錯埠狀態；點擊「修補除錯埠捷徑」後完整結束 Antigravity，再用已修補的捷徑重開，並確認「外觀與行為」內的對應開關已開啟。
4. **`scripts/doctor.ps1` 提示找不到 `py -3`**
   - 執行 `winget install --id Python.Python.3.12 -e` 安裝官方 Python 與 Launcher，重開終端機確認 `py -3 --version` 可正常執行。
5. **如何回報問題或參與貢獻？**
   - 歡迎透過 [GitHub Issues](https://github.com/novoicefire/antigravity-computer-use/issues) 使用表單回報（建議附上 `scripts/doctor.ps1` 輸出與環境版本），或於本機修改測試通過後提交 Pull Request！

---

## 授權協議

本專案採用 [MIT License](./LICENSE) 開源授權。
