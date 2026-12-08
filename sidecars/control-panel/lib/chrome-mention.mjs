// @ 選單在 Chrome 尚未連線時要顯示的項目。連線完成後不顯示。

function chromeMentionConnectOffer(state) {
  if (state === 'approval-required') {
    return {
      actionable: true,
      label: '連線 Chrome',
      description: '點一下，會在背景按下「允許」',
    };
  }
  if (state === 'unavailable') {
    return {
      actionable: true,
      label: '重新連線 Chrome',
      description: '偵錯埠暫時讀不到，點一下再試',
    };
  }
  if (state === 'not-enabled') {
    return {
      actionable: false,
      label: 'Chrome 尚未開啟遠端偵錯',
      description: '請到 chrome://inspect/#remote-debugging 勾選',
    };
  }
  return null;
}

function chromeMentionKindVisible(kind, prefix) {
  if (prefix === 'win' || prefix === 'window') return kind === 'window';
  if (prefix === 'tab' || prefix === 'tabs' || prefix === 'chrome') {
    return kind === 'chrome-tab' || kind === 'chrome-connect';
  }
  return true;
}

export { chromeMentionConnectOffer, chromeMentionKindVisible };
