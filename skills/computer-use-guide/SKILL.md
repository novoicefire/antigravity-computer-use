---
name: computer-use-guide
description: Generate a tutorial in Antigravity chat when the user invokes /computer-use-guide or asks how to get started with Computer Use, select a target, connect Chrome, or update the plugin.
---

# Computer Use v2 使用教學

當使用者送出 `/computer-use-guide` 或要求完整教學時，直接在目前對話產生快速入門。若使用者只問其中一步，就回答相關段落。使用使用者的語言，保留實際的按鈕名稱和指令。將教學與操作分開，只有在使用者另外要求時才安裝、改設定、連線或操作應用程式。

## 第一次使用

1. 完整結束 Antigravity，再用安裝程式修補過的捷徑開啟。在「外掛」確認 Computer Use 已啟用。
2. 從左側「Computer Use」或右側面板的「+ → Computer Use」開啟控制台。在「環境健檢」確認 Antigravity 的本機連線。如果左側入口或原生 `@` 選單未出現，可用右側面板的「修補除錯埠捷徑」後再用該捷徑重開。

## 指定 Chrome 分頁或 Windows 視窗

1. 在對話輸入 `@`，選擇「Computer Use」。也可以直接輸入 `@cu:`。
2. 選擇目標，再在同一則訊息描述工作。例如，選擇一個 Chrome 分頁後輸入「整理這個分頁的重點」，或選擇記事本視窗後輸入「在背景讀取這個視窗的文字」。
3. 也可以從右側面板的「即時目標」點選目標，附加到目前的對話。若面板提示已複製參照，回到對話貼上參照。

只用 Windows 視窗時，可直接選取目標。若清單未顯示桌面視窗，請在 Computer Use 的「設定」確認 `@` 選單已包含 Windows 桌面視窗。

## 連線到已開啟的 Chrome

1. 在平常使用的 Chrome 144 或更新版本開啟 `chrome://inspect/#remote-debugging`，勾選「允許遠端偵錯」。
2. 到 Computer Use 的「即時目標」按「連線 Chrome」，或在對話框輸入 `@` 後點「連線 Chrome」。外掛會用電腦操作點擊 Chrome 裡的「允許」。若畫面還在，再手動按一次，然後確認分頁已列出。
3. Chrome 重新啟動或連線中斷時，依提示重新連線。Antigravity 本機連線與 Chrome 授權各自顯示在「環境健檢」。

## 調整設定與更新

- 「設定」可調整光暈顏色、停留時間、截圖排除、`@` 選單和自動更新。
- 用「環境健檢 → 立即更新外掛」安裝可用更新。更新後，完整結束 Antigravity，再從已修補的捷徑開啟。
