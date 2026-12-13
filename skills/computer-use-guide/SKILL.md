---
name: computer-use-guide
description: Generate a tutorial in Antigravity chat when the user invokes /computer-use-guide or asks how to get started with Computer Use, select a target, connect Chrome, or update the plugin.
---

# Computer Use v2 使用教學

當使用者送出 `/computer-use-guide` 或要求完整教學時，直接在目前對話產生快速入門。若使用者只問其中一步，就回答相關段落。使用使用者的語言，保留實際的按鈕名稱和指令。將教學與操作分開，只有在使用者另外要求時才安裝、改設定、連線或操作應用程式。

## 第一次使用

1. 完整結束 Antigravity，再用安裝程式修補過的捷徑開啟。在「外掛」確認 Computer Use 已啟用。
2. 從左側「Computer Use」或右側面板的「+ → Computer Use」開啟控制台。在「系統與更新」（右側面板為「系統」）確認 Antigravity 的本機連線。如果左側入口或原生 `@` 選單未出現，可用「修補除錯埠捷徑」後再用該捷徑重開。

## 指定 Chrome 分頁或 Windows 視窗

1. 在對話輸入 `@`，選擇「Computer Use」。也可以直接輸入 `@cu:`，或使用 `@tab:`（僅 Chrome 分頁）／`@win:`（僅 Windows 桌面視窗）快速篩選。
2. 選擇目標，再在同一則訊息描述工作。例如，選擇一個 Chrome 分頁後輸入「整理這個分頁的重點」，或選擇記事本視窗後輸入「在背景讀取這個視窗的文字」。
3. 也可以從「即時目標」搜尋與篩選目標，點擊桌面視窗旁的「閃一下」定位確認，再點選附加到目前的對話。若面板提示已複製參照，回到對話貼上參照。

只用 Windows 視窗時，可直接選取目標。若清單未顯示桌面視窗，請在 Computer Use 的「外觀與行為」（右側為「外觀」）確認 `@` 選單已包含 Windows 桌面視窗。

## 連線到已開啟的 Chrome

1. 在平常使用的 Chrome 144 或更新版本開啟 `chrome://inspect/#remote-debugging`，勾選「允許遠端偵錯」。
2. 到 Computer Use 的「即時目標」按「連線 Chrome」，或在對話框輸入 `@` 後點「連線 Chrome」。外掛會用電腦操作點擊 Chrome 裡的「允許」。若畫面還在，再手動按一次，然後確認分頁已列出。
3. Chrome 重新啟動或連線中斷時，依提示重新連線。Antigravity 本機連線與 Chrome 授權各自顯示在「系統與更新」。

## 調整設定、語言與更新

- 「外觀與行為」（右側「外觀」）可即時預覽並調整光暈／游標顏色、停留時間、截圖排除、`@` 選單、自動更新與介面語言（`自動 / 繁體中文 / English`，頂部亦有 `EN / 繁中` 快速切換膠囊）。
- 用「系統與更新 → 檢查更新」確認新版外掛或 `cua-driver`（有新版時會自動顯示對應更新／升級按鈕與即時進度）。更新後，完整結束 Antigravity，再從已修補的捷徑開啟。
