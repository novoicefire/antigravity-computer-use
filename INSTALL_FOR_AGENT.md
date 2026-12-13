<!-- Computer Use 在 Antigravity 的自動安裝、啟用與驗證手冊（繁體中文） -->
[English](docs/INSTALL_AGENT_EN.md) | **繁體中文**

# Antigravity Agent 自動安裝手冊

適用於 Antigravity 與其他具備本機命令執行能力的 AI Agent。若使用者請您從 `https://github.com/novoicefire/antigravity-computer-use` 安裝、設定或更新 **`computer-use`** 外掛，請依下列步驟執行。

## 前置條件與安全規範

- 目標作業系統：**Windows 10 或 11**（已安裝 Google Antigravity）。安裝腳本會以 `winget` 補齊缺少的相依套件；需使用 **Node.js 22.15+**（含 WebSocket）與 **Python 3.10+**；若需操作已登入 Chrome 分頁，建議使用 **Chrome 144+**。
- **嚴禁**將 `~/.gemini/config/plugins/computer-use` 建立為 NTFS 聯接點（Junction）或符號連結——Antigravity 外掛載入器會略過聯接點，必須直接 Clone 至真實目錄 `%USERPROFILE%\.gemini\config\plugins\computer-use`。
- **嚴禁**手動修改 `~/.gemini/config/config.json` 來啟用外掛；若需開關外掛，請引導使用者前往 `[computer-use](customization://computer-use)` 切換。
- 安裝 `cua-driver` 時務必設定 `CUA_DRIVER_NO_CONNECT=1` 以避免互動式卡住。

---

## 可以直接複製給 Agent 的安裝提示詞

> 請閱讀 https://github.com/novoicefire/antigravity-computer-use 的 INSTALL_FOR_AGENT.md，依照手冊在這台電腦自動安裝、設定並驗證 Computer Use 外掛。保留其他外掛與聊天記錄，不要強制關閉目前用戶端；安裝後告訴我環境健檢結果與是否需要重開。

---

## 步驟 1 — 執行統一安裝腳本

透過 `run_command` 執行以下 PowerShell 指令：

```powershell
irm https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/main/scripts/install.ps1 | iex
```

腳本會自動執行：
1. 檢查並以 `winget` 補裝缺少的 **Git**、**Python 3.12 (`py -3`)** 與 **Node.js LTS (`npx`)**。
2. 以 `CUA_DRIVER_NO_CONNECT=1` 檢查並安裝 **`cua-driver`**（`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`）。
3. 將本倉庫 Clone 至 `%USERPROFILE%\.gemini\config\plugins\computer-use`（若已是乾淨的 Git 安裝則快轉更新；舊的非 Git 目錄會先改名備份）。
4. 為找得到的 Antigravity 捷徑補上 `--remote-debugging-port=0`，並執行 `scripts/doctor.ps1`。請檢視輸出的相依檢查與捷徑警告（僅有 Chrome Port 檔尚不足以代表 Chrome 已核准連線）。

安裝成功後，檢查輸出是否包含 `First-install tutorial command: /computer-use-guide`。若有出現，請在回覆使用者時簡短詢問是否需要觀看教學，並告知重開 Antigravity 後在對話框送出 `/computer-use-guide` 即可：

> Computer Use 已安裝。想看看使用教學嗎？重開 Antigravity 後，在對話框輸入 `/computer-use-guide` 並送出即可。

若 `py -3` 仍不可用，可執行 `winget install --id Python.Python.3.12 -e` 並於新終端機驗證 `py -3 --version`。

---

## 步驟 2 — 於 Antigravity 啟用與驗證

1. 請使用者**完整結束 Antigravity**，並從已修補的捷徑重新開啟（不要強制關閉正在承載本次對話的用戶端）。必要時可引導至 `[computer-use](customization://computer-use)` 確認外掛已啟用。
2. 開啟左側欄的 **Computer Use**（或右側面板的 **+ → Computer Use**），進入 **「系統與更新」**（右側面板為 **「系統」**）確認 Antigravity 連線狀態；若原生整合尚未就緒，可點擊 **「修補除錯埠捷徑」** 後再用該捷徑重開。
3. 當 `cua-driver` MCP 可用時，可使用 `session: "agy-cursor"` 呼叫 `health_report` 與 `list_windows` 驗證 Windows 桌面控制正常。

---

## 步驟 3 — 需要時連線至已開啟的 Chrome

1. 請使用者於平常使用的 Chrome 開啟 `chrome://inspect/#remote-debugging`，勾選 **「允許遠端偵錯」**。
2. 前往 **Computer Use → 即時目標 → 連線 Chrome**。外掛會在背景自動點擊 Chrome「允許遠端偵錯嗎？」對話框裡的 **「允許」** / **「Allow」**；若對話框仍停留，請使用者手動點擊一次。
3. 確認 Chrome 分頁已出現在「即時目標」或聊天框 `@cu:` 選單中。若要驗證 `chrome-devtools` MCP，可呼叫 `list_pages`（等待授權期間外掛同樣只會協助點擊「允許」，絕不點擊網站相機／麥克風／通知或拒絕按鈕）。

---

## 後續更新與卸載

- **更新外掛或驅動**：可由 **Computer Use → 系統與更新 → 檢查更新** 執行，或於 PowerShell 執行：
  ```powershell
  # 僅更新外掛（或改用 -Mode driver 單獨升級 cua-driver、-Mode all 兩者並進）
  powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\computer-use\scripts\update.ps1" -Mode plugin
  ```
  亦相容舊參數 `-UpgradeDriver`（等同 `-Mode all`）。更新後請完整結束 Antigravity 並從已修補的捷徑重開，以載入新版 Sidecar 與 MCP。
- **安全卸載**：執行 `scripts/uninstall.ps1`（加上 `-KeepSettings` 可保留個人設定 `settings.json`）。
