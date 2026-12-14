// Sidecar 共用的本機 CDP WebSocket 連線與請求逾時處理。

export function connectCdpWebSocket(wsUrl, { connectTimeoutMs = 5000, commandTimeoutMs = 15000, signal } = {}) {
  return new Promise((resolvePromise, reject) => {
    signal?.throwIfAborted();
    const socket = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const eventHandlers = new Set();

    const cleanup = err => {
      for (const { reject: rej, timer } of pending.values()) {
        clearTimeout(timer);
        rej(err || new Error('CDP 連線已關閉'));
      }
      pending.clear();
    };

    const client = {
      wsUrl,
      socket,
      closed: false,
      send(method, params = {}, sessionId) {
        if (client.closed || socket.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('CDP WebSocket 未連線'));
        }
        const id = nextId++;
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            rej(Object.assign(new Error(`CDP 指令超時: ${method}`), {code:'CDP_TIMEOUT'}));
          }, commandTimeoutMs);
          pending.set(id, { resolve: res, reject: rej, timer });
          try {
            socket.send(JSON.stringify({ id, method, params, sessionId }));
          } catch (err) {
            clearTimeout(timer);
            pending.delete(id);
            rej(err);
          }
        });
      },
      onEvent(handler) {
        eventHandlers.add(handler);
        return () => eventHandlers.delete(handler);
      },
      close() {
        client.closed = true;
        cleanup(new Error('CDP client closed'));
        try {
          socket.close();
        } catch {}
      },
    };

    const finishConnect = () => {
      clearTimeout(connectTimer);
      signal?.removeEventListener('abort', abort);
    };
    const failConnect = error => {
      finishConnect();
      client.close();
      reject(error);
    };
    const abort = () => failConnect(signal.reason);
    const connectTimer = setTimeout(() => failConnect(new Error('CDP 連線逾時')), connectTimeoutMs);
    signal?.addEventListener('abort', abort, { once: true });

    socket.addEventListener('open', () => {
      finishConnect();
      resolvePromise(client);
    }, { once: true });
    socket.addEventListener('error', () => {
      if (socket.readyState !== WebSocket.OPEN) failConnect(new Error('無法連線至 CDP'));
    }, { once: true });
    socket.addEventListener('close', () => {
      finishConnect();
      reject(new Error('CDP WebSocket 連線已關閉'));
      client.closed = true;
      cleanup(new Error('CDP WebSocket closed'));
      for (const h of eventHandlers) {
        try { h({ method: '__closed__' }); } catch {}
      }
    });
    socket.addEventListener('message', evt => {
      let msg;
      try {
        msg = JSON.parse(String(evt.data || ''));
      } catch {
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
        else entry.resolve(msg.result || {});
        return;
      }
      if (msg.method) {
        for (const h of eventHandlers) {
          try { h(msg); } catch {}
        }
      }
    });
  });
}
