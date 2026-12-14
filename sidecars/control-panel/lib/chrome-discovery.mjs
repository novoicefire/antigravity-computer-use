// Chrome 分頁查詢優先使用既有 HTTP 介面。核准模式僅在使用者按下連線時申請 WebSocket 連線。

import { connectCdpWebSocket } from './cdp-client.mjs';

function browserSocketUrl(endpoint) {
  const path = endpoint?.wsPath || '';
  if (!/^\/devtools\/browser(?:\/[a-f0-9-]+)?$/i.test(path)) return '';
  return `ws://127.0.0.1:${endpoint.port}${path}`;
}

export async function probeChromeHttp(endpoint) {
  if (!endpoint) return { state: 'not-enabled', targets: [] };
  try {
    const response = await fetch(`http://127.0.0.1:${endpoint.port}/json/list`, {
      signal: AbortSignal.timeout(1500),
      redirect: 'error',
    });
    if (response.ok) {
      const targets = await response.json();
      if (Array.isArray(targets)) return { state: 'connected', targets };
    } else if (response.status === 404 && browserSocketUrl(endpoint) && (await response.text()) === '') {
      return { state: 'approval-required', targets: [] };
    }
  } catch {}
  return { state: 'unavailable', targets: [] };
}

export function createChromeTabDiscovery({ connectSocket = connectCdpWebSocket, approve } = {}) {
  let session = null;

  function disconnect() {
    const previous = session;
    session = null;
    previous?.controller.abort();
    previous?.client?.close();
  }

  function currentUrl(endpoint) {
    const url = browserSocketUrl(endpoint);
    if (session && (session.url !== url || session.client?.closed)) disconnect();
    return url;
  }

  return {
    async connect(endpoint) {
      const http = await probeChromeHttp(endpoint);
      if (http.state === 'connected') return;
      if (http.state !== 'approval-required') {
        throw new Error('Chrome 遠端偵錯端點無法使用。');
      }
      const url = currentUrl(endpoint);
      if (session) return session.ready;

      const attempt = { url, controller: new AbortController(), client: null };
      session = attempt;
      attempt.ready = connectSocket(url, {
        connectTimeoutMs: 60000,
        commandTimeoutMs: 2500,
        signal: attempt.controller.signal,
      }).then(client => {
        if (session !== attempt) {
          client.close();
          throw new Error('Chrome 偵錯端點已變更。');
        }
        attempt.client = client;
      }).catch(error => {
        if (session === attempt) disconnect();
        throw error;
      });
      if (typeof approve === 'function') {
        try {
          const stop = approve({ signal: attempt.controller.signal, done: attempt.ready });
          if (typeof stop === 'function') {
            const halt = () => {
              try { stop(); } catch {}
            };
            void attempt.ready.then(halt, halt);
          }
        } catch {}
      }
      return attempt.ready;
    },

    async list(endpoint) {
      currentUrl(endpoint);
      const active = session;
      if (!active?.client) return probeChromeHttp(endpoint);
      try {
        const result = await active.client.send('Target.getTargets', {
          filter: [{ type: 'page' }, { exclude: true }],
        });
        if (session === active && Array.isArray(result.targetInfos)) {
          const targets = result.targetInfos
            .filter(target => target?.type === 'page')
            .map(target => ({ ...target, id: target.targetId }));
          return { state: 'connected', targets };
        }
      } catch {}
      if (session === active) {
        // A failed query can leave an approved WebSocket open for the next refresh.
        if (!active.client.closed) return { state: 'unavailable', targets: [] };
        disconnect();
      }
      return probeChromeHttp(endpoint);
    },

    async capture(endpoint, target) {
      // A preview may reuse an approved session but must never start an approval flow.
      const checkTarget = async () => {
        const list = await this.list(endpoint);
        const matches = list.targets.filter(t => t.type === 'page' && t.id === target.cdpTargetId && t.url === target.url);
        if (matches.length !== 1 || !target.cdpTargetId) throw new Error('stale-target');
      };
      await checkTarget();
      const client = session?.client;
      let page, sid;
      try {
        if (client) {
          const attached = await client.send('Target.attachToTarget', {targetId: target.cdpTargetId, flatten: true});
          sid = attached.sessionId;
          if (!sid) throw new Error('preview-unavailable');
          page = client;
        } else {
          if (!/^[a-z0-9_-]+$/i.test(target.cdpTargetId)) throw new Error('preview-unavailable');
          page = await connectSocket('ws://127.0.0.1:' + endpoint.port + '/devtools/page/' + target.cdpTargetId,
            {connectTimeoutMs: 1800, commandTimeoutMs: 2500});
        }
        // Hidden tabs can miss the first compositor frame. Keep the same session,
        // never activate the tab, and stop if the original target has navigated.
        for (let attempt = 0; ; attempt++) {
          let shot;
          try {
            shot = await page.send('Page.captureScreenshot',
              {format:'jpeg', quality:65, captureBeyondViewport:false}, sid);
          } catch (err) {
            if (err.code !== 'CDP_TIMEOUT' || attempt >= 2 || page.closed) throw err;
            await checkTarget();
            continue;
          }
          await checkTarget();
          return {data: shot.data, mimeType:'image/jpeg'};
        }
      } finally {
        if (sid) await client.send('Target.detachFromTarget', {sessionId:sid}).catch(() => {});
        else if (page && page !== client) page.close();
      }
    },

    disconnect,
  };
}
