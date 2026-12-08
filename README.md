<!-- Computer Use 外掛 GitHub 專案主說明書：提供完整安裝、自動部署、Chrome 設定、日常使用與更新排錯教學 -->
# Antigravity Computer Use Plugin

讓 **Google Antigravity** 在 Windows 上擁有像 OpenAI Codex Desktop 一樣的 **「不搶實體滑鼠、不搶前景焦點、背景操作指定 Chrome 分頁與桌面 App、同色圓角螢光外框 + 聊天框 `@` 與側邊欄分頁選擇器」** 完整電腦操控能力。

---

## 核心特色

- **Windows 背景操作**透過 `cua-driver` 操作支援的視窗和控制項，保留實體滑鼠與前景焦點。
- **已登入 Chrome 分頁感知（Tab-Aware）背景操作與截圖**：透過 `existing-profile` 與 `--autoConnect` 直接操作你平常已登入的 Chrome（保留所有登入狀態、Cookie、擴充功能），即使你切換去看別的分頁或將其他視窗蓋在 Chrome 上方，AI 仍可在背景點擊、填表並透過 CDP 直接擷取該分頁畫面。
- **高 DPI 雙向圓角霓虹光暈 ＋ 60 FPS 跨分頁防漏守衛**：代理層 (`bin/cua_window_glow_proxy.py` 與 `bin/cua_devtools_glow_proxy.py`) 自動依螢幕 DPI（支援 2.8K / 4K 200% 縮放與最大化視窗）渲染同色圓角內外光暈（`agy-cursor` → `#4CCCE0`），嚴格釘在目標視窗正上方一層 Z-Order；並以 **60 FPS（`<16ms`）** 即時監控分頁標題，切走或開新分頁瞬間隱藏外框與虛擬游標、切回才浮現（若背景執行時視窗被蓋住，切回目標分頁才開始計算顯示秒數）。
- **Chrome 遠端桌面（`<canvas>`）與多視窗自動 CDP 救援**：內建零依賴本機 CDP WebSocket 救援通道 (`bin/cua_cdp_rescue.py`)，當多視窗觸發 `heuristic` 唯讀限制或操作 Chrome 遠端桌面等純 `<canvas>` 畫面時，自動無縫切換為背景像素座標點擊／拖曳／滾輪／鍵盤輸入與 `Page.captureScreenshot` 截圖。
- **原生 `@` 選單**可選取已連線的 Chrome 分頁或 Windows 桌面視窗，並將目標參照附加到對話。清單會顯示網站及視窗圖示，並標記目前瀏覽中的分頁。啟用相容選項時，Antigravity 原生整合不可用可回退至舊版 Chrome 分頁規則。
- **Computer Use 控制台**提供中央設定頁和右側擴充面板，可調整外觀、執行環境健檢、更新外掛以及檢視即時目標。
- **檔案下載／上傳無痛處理**：支援透過 `browser_download` / `browser_set_input_files` 繞過檔案總管彈窗直接存取檔案，也支援直接背景操作 Windows 檔案總管與「另存新檔」對話框。
- **Git 驅動持續更新**：外掛本體就是 Git Repository，支援背景無感自動更新，任何電腦一條指令（或一句話請 Antigravity）即可同步最新功能。

---

## 安裝

需要 Windows 10 或 11，以及已安裝的 Google Antigravity。安裝腳本使用 `winget` 補裝缺少的 Git、Python 3.12（含 `py`）和 Node.js LTS，並安裝 `cua-driver`。使用既有 Node.js 安裝時，建議採用 22.15 以上的 LTS 版本。Windows 桌面功能可單獨使用。若要讀取平常使用的 Chrome 分頁，需使用 Chrome 144 或更新版本。

### 讓 Antigravity 協助安裝

在 Antigravity 貼上下列指令。安裝代理會執行腳本並驗證，最後由你確認外掛啟用與 Chrome 授權。[代理安裝手冊](./INSTALL_FOR_AGENT.md)

```text
請閱讀 https://github.com/novoicefire/antigravity-computer-use 的 INSTALL_FOR_AGENT.md，依照手冊在這台電腦安裝並驗證 Computer Use 外掛。
```

### 使用 PowerShell 安裝

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

腳本會把外掛安裝到 `%USERPROFILE%\.gemini\config\plugins\computer-use`，修補可找到的 Antigravity 捷徑並執行健檢。若外掛已透過 Git 安裝，只有工作目錄乾淨時才嘗試快轉更新。舊的非 Git 安裝目錄會先改名備份。

### 啟用 Computer Use

1. 完整結束 Antigravity，再用已修補的 Antigravity 捷徑開啟。該捷徑會啟用原生 `@` 選單和左側入口所需的本機除錯連線。
2. 在 Antigravity 的「外掛」頁確認 Computer Use 已啟用。
3. 開啟左側「Computer Use」，或從右側面板按「+」加入 Computer Use，然後用「環境健檢」確認狀態。如果原生整合尚未連線，可從右側面板修補捷徑，再用該捷徑重開 Antigravity。

### 連線至你已開啟的 Chrome

1. 在平常使用的 Chrome 造訪 `chrome://inspect/#remote-debugging`，勾選「允許遠端偵錯」並保留 Chrome 執行。
2. 在 Computer Use 開啟「即時目標」，按「連線 Chrome」。
3. 外掛會用電腦操作點擊 Chrome 裡的「允許」。若提示還在，再手動按一次，回到 Computer Use 確認分頁已顯示。

Antigravity 的除錯連線負責外掛介面整合。Chrome 的遠端偵錯則供外掛列出與操作 Chrome 分頁。Chrome 重新啟動或連線中斷後，視提示從「即時目標」重新連線並核准。

---

## 使用教學

首次請 Antigravity 協助安裝時，它會在安裝成功後詢問是否想看教學。直接使用 PowerShell 安裝時，終端機會顯示教學指令。要查看教學，在 Antigravity 對話框輸入 `/computer-use-guide` 並送出。[教學技能](./skills/computer-use-guide/SKILL.md)

### 1. 用 `@` 即時指定 Chrome 分頁或 Windows 桌面視窗
- 在聊天框輸入 **`@`** 並選擇 **Computer Use**，或直接輸入 **`@cu:`**，即可選取已連線的 Chrome 分頁和 Windows 桌面視窗。清單會顯示網站圖示、應用程式圖示，以及目前瀏覽中的分頁。
- 選取目標後，Antigravity 會在輸入框加入原生 `@` 標籤。接著在同一則訊息描述要執行的工作。
  - 「幫我整理這個分頁的重點並填寫表單，不要搶我滑鼠」
  - 「在背景幫我把這個頁面的 PDF 下載到 `D:\Downloads`」

### 2. 用側邊欄「Computer Use」設定與控制台面板
- 點擊左側導覽欄的 **Computer Use** 以開啟中央設定頁，或在右側面板按 **+ → Computer Use**，讓控制台與對話並排。
  - **設定**可即時調整邊框顏色和停留時間、預覽光暈、切換截圖排除與原生入口，並設定自動更新。
  - **環境健檢**可檢視 Antigravity 本機連線、Chrome 授權狀態與安裝相依項目，並修補 Antigravity 捷徑、更新外掛或升級 `cua-driver`。
  - **即時目標**可搜尋已連線的 Chrome 分頁與 Windows 視窗。右側面板可直接附加目標到目前對話。沒有可用的輸入框時，可複製目標參照，再貼到對話。

### 3. 背景操控 Windows 桌面軟體（含拖曳與檔案總管）
直接對 Antigravity 下指令即可，例如：
- 「在背景幫我打開小算盤算 `789 * 321`，不要切換我的前景視窗」
- 「幫我把 Chrome 的 YouTube 分頁從最左邊拖曳到最右邊」
- 「幫我在背景打開檔案總管查看 `D:\Projects` 裡的最新檔案」

### 4. 背景分頁截圖與 Chrome 遠端桌面最佳實務
- **切換分頁或視窗被蓋住都能截圖**：使用瀏覽器分頁工具（`get_browser_state(include_screenshot=true)`）時，影像直接取自 Chrome 內部 CDP 渲染管線，即使你正在看 YouTube 或全螢幕使用 Antigravity 把 Chrome 蓋在底下，AI 都能拍出清晰完整的目標分頁畫面。
- **「蓋在底下」優於「按 `—` 最小化」**：當需要頻繁擷取網頁畫面或透過 **Chrome 遠端桌面（`remotedesktop.google.com`）** 操控另一台電腦時，建議直接讓其他視窗蓋在 Chrome 上方即可，避免按右上角 `—` 縮進工作列（Windows 與 Chromium 對最小化視窗會啟動省電凍結，可能暫停 `<canvas>` 視訊流與新畫面繪製）。

---

## 持續更新與環境診斷

### 背景無感自動更新（預設啟用）
- 外掛啟動後會安排背景更新檢查。預設兩次檢查至少相隔 6 小時。只有 Git 安裝位在乾淨的 `main` 分支時才會從 `origin/main` 快轉更新。
- 有本機修改或無法連線到 GitHub 時，背景更新會略過。
- 可在 Computer Use 的「設定」關閉自動更新，或調整檢查的最短間隔。填入 `0` 會取消兩次檢查間的最短時間限制。

### 立即手動更新（或順便升級 `cua-driver`）
在 Computer Use 的「環境健檢」選擇「立即更新外掛」，或直接對 Antigravity 說
> 「幫我更新 `computer-use` 外掛」

或在 PowerShell 執行：
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1"
```

如果也要順便把底層的 `cua-driver` 一起升級到官方最新版，加上 `-UpgradeDriver`：
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -UpgradeDriver
```

手動更新會在有未提交修改或無法將分支快轉到遠端版本時停止。下載新版本後，完整結束 Antigravity 並從已修補的捷徑重新開啟，以載入新版 Sidecar 和 MCP。從 v1.x 升級後，可從右側面板按「+」加入新版 Computer Use。若原生入口尚未出現，先在「環境健檢」修補捷徑，再用該捷徑重開。

### 隨時執行環境健檢
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\doctor.ps1"
```

### 執行自動化測試

在專案目錄執行。Sidecar 測試使用 Node.js 22.15 以上的 LTS 版本。
```powershell
py -3 -m unittest discover -s tests -v
node --test tests/test_sidecar.mjs
```

---

## 客製化設定 (`mcp_config.json`)

優先從 Computer Use 的「設定」調整。下列 `mcp_config.json` 環境變數供 MCP 啟動時作為備用設定。

| 環境變數 | 預設值 | 說明 |
| :--- | :--- | :--- |
| `CUA_GLOW_COLOR` | `"auto"` | 自動與 `cua-driver` 虛擬游標同色（`agy-cursor` → `#4CCCE0`），也可指定任意 `#RRGGBB` 色碼（如 `"#A855F7"`） |
| `CUA_GLOW_HOLD_SEC` | `"3.5"` | 桌面視窗最後一次操作後維持發光外框的秒數（Chrome 分頁模式會至少維持 `9.0` 秒，且支援背景遮擋「切回才開始倒數」） |
| `CUA_EXCLUDE_FROM_CAPTURE` | `"false"` | 預設允許螢幕截圖／錄影拍到圓角螢光外框與代理游標以便驗證；設為 `"true"` 則啟用 `WDA_EXCLUDEFROMCAPTURE` 於截圖中自動隱形 |
| `CUA_AUTO_UPDATE` | `"true"` | 啟動時背景自動 `git pull --ff-only` 更新外掛（設為 `"false"` 可關閉） |
| `CUA_AUTO_UPDATE_INTERVAL_HOURS` | `"6"` | 背景自動檢查更新的最小間隔小時數 |
| `CUA_AUTO_ALLOW_DEBUGGING` | `"true"` | 連線 Chrome 時，用電腦操作點擊「允許遠端偵錯嗎？」的「允許」。設為 `"0"` 則改由使用者自己按 |

> 單獨測試某個視窗 HWND 的圓角螢光外框效果：
> ```powershell
> py -3 "$env:USERPROFILE\.gemini\config\plugins\computer-use\bin\cua_window_glow_proxy.py" --test-hwnd <window_id> agy-cursor
> ```

---

## 專案結構

```text
antigravity-computer-use/
├── plugin.json                      # Antigravity 外掛清單與版本
├── mcp_config.json                  # cua-driver 與 chrome-devtools (雙通道螢光代理) MCP 設定
├── bin/
│   ├── cua_window_glow_proxy.py     # 高 DPI 圓角內外光暈、60 FPS 跨分頁防漏守衛、@ 分頁同步與自癒代理層
│   ├── cua_cdp_rescue.py            # 純標準庫 CDP WebSocket 救援通道 (<canvas>/遠端桌面座標操控與虛擬游標)
│   └── cua_devtools_glow_proxy.py   # chrome-devtools MCP 分頁感知圓角光暈與虛擬游標包裝代理
├── sidecars/control-panel/          # 設定、健檢、即時目標與原生 @ 選單
├── rules/
│   └── AGENTS.md                    # 背景優先、Z-Order 鎖定、Qt/LINE 鍵盤與外部動作安全規則
├── skills/
│   ├── computer-use-setup/SKILL.md  # 環境診斷、修復、版本更新技能
│   └── cua-driver/                  # cua-driver 完整桌面與瀏覽器操控手冊
├── scripts/
│   ├── install.ps1                  # 一鍵自動安裝腳本
│   ├── update.ps1                   # 一鍵持續更新腳本
│   ├── doctor.ps1                   # 環境健檢與 Python 模組語法/載入驗證腳本
│   └── uninstall.ps1                # 捷徑還原與外掛資料清理
├── INSTALL_FOR_AGENT.md             # 專給其他電腦 Antigravity 執行的自動部署手冊
├── CHANGELOG.md                     # 版本異動紀錄
└── assets/logo.svg                  # 外掛圖示
```

---

## 常見問題排錯（FAQ）

1. **`chrome-devtools` 顯示 `Could not find DevToolsActivePort`**
   - 保持 Chrome 開啟，在 `chrome://inspect/#remote-debugging` 勾選「允許遠端偵錯」，再從 Computer Use → 即時目標按「連線 Chrome」。外掛會點擊「允許遠端偵錯嗎？」的「允許」；若沒有自動完成，再手動按一次。
2. **需要操控「以系統管理員身分執行」的視窗**
   - 請以「系統管理員身分」開一次 PowerShell 執行：
     ```powershell
     cua-driver autostart enable
     cua-driver autostart kick
     ```
3. **左側 Computer Use 或原生 `@` 選單沒有出現**
   - 在右側 Computer Use 的「環境健檢」檢查 Antigravity 除錯埠。按「修補除錯埠捷徑」，完整結束 Antigravity 並用已修補的捷徑重開。在「設定」確認原生選單與左側入口都已啟用。
4. **`scripts/doctor.ps1` 提示找不到 `py -3`**
   - 執行 `winget install --id Python.Python.3.12 -e` 安裝官方 Python 與 Launcher。重新開啟 PowerShell，確認 `py -3 --version` 可以執行。
5. **如何貢獻或二次開發？**
   - 直接在 `%USERPROFILE%\.gemini\config\plugins\computer-use` 修改並即時測試，確認無誤後即可 `git commit` / `git push` 或發起 Pull Request！

## License

[MIT](./LICENSE)
