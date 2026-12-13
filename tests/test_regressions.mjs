import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materializeTargetFile, readTabBindingsCache, fetchChromeTabs } from '../sidecars/control-panel/lib/targets.mjs';
import { checkPluginUpdate } from '../sidecars/control-panel/lib/doctor.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cu-qa-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('all active URIs survive a large picker and names cannot alias', t => {
  const dataDir = fixture(t);
  const paths = [];
  for (let i = 0; i < 100; i++) {
    const target = i % 2 ? {kind:'window', window_id:i, pid:i} :
      {kind:'chrome-tab', cdpTargetId:i+'ABCDEF', url:'https://example.invalid/'+i};
    paths.push(materializeTargetFile({...target,title:'same'}, {dataDir}).filePath);
    if ([39,40,41,100].includes(i+1)) {
      assert.equal(new Set(paths).size, paths.length);
      assert.ok(paths.every(p=>existsSync(p)));
    }
  }
});

test('history dictionary is readable but never advertised as live', async t => {
  const env = { LOCALAPPDATA:fixture(t) };
  const base = join(env.LOCALAPPDATA, 'antigravity-computer-use');
  mkdirSync(base);
  writeFileSync(join(base,'tab_bindings_cache.json'), JSON.stringify({tabs:{a:{window_id:42,url:'https://a.invalid'}},targets:{t:42}}));
  assert.equal(readTabBindingsCache({env}).tabs[0]?.tab_id,'a');
  const list = await fetchChromeTabs({env,chromeDiscovery:{list:async()=>({state:'unavailable'})}});
  assert.equal(list.tabs.length,0);
});

test('duplicate titles and unrelated windows do not claim ownership',async t=>{
  const targets=['a','b','c'].map(id=>({id,type:'page',url:'https://example.invalid/'+id,title:id==='c'?'Other':'Same'}));
  const data=await fetchChromeTabs({env:{LOCALAPPDATA:fixture(t)},activeChromeTitles:new Set(['same']),
    activeChromeWindows:[{cleanTitle:'same',hwnd:100,pid:1}],chromeDiscovery:{list:async()=>({state:'connected',targets})}});
  assert.ok(data.tabs.every(x=>!x.viewing && !x.window_id));
});

test('failed driver query is distinguishable from latest',async()=>{
  const info=await checkPluginUpdate({driverVersion:'1.0.0',fetchImpl:async url=>url.includes('plugin.json')
    ? {ok:true,json:async()=>({version:'2.3.2'})} : {ok:false,status:503}});
  assert.match(info.driverError,/503/);
  assert.equal(info.hasUpdate,false);
});

import { createSettingsStore } from '../sidecars/control-panel/lib/settings.mjs';
import { startCdpNativeHost } from '../sidecars/control-panel/lib/cdp-host.mjs';
import { updateView, tUi } from '../sidecars/control-panel/lib/i18n.mjs';
import { restoreAntigravityShortcuts } from '../sidecars/control-panel/lib/launcher.mjs';
import { setTimeout as wait } from 'node:timers/promises';

test('environment defaults, explicit interval and reset', t=>{
  const env = {CUA_AUTO_UPDATE:'false',CUA_AUTO_UPDATE_INTERVAL_HOURS:'1',CUA_EXCLUDE_FROM_CAPTURE:'true'};
  const store = createSettingsStore({dataDir:fixture(t),env});
  assert.equal(store.get().autoUpdateEnabled,false);
  assert.equal(store.get().excludeFromCapture,true);
  assert.equal(store.get().autoUpdateIntervalHours,1);
  assert.equal(store.update({autoUpdateIntervalHours:6}).autoUpdateIntervalHours,6);
  assert.equal(store.get().autoUpdateIntervalHours,6);
  assert.equal(store.reset().autoUpdateIntervalHours,1);
});

test('shared update model distinguishes unknown and each update combination',()=>{
  for (const locale of ['en','zh-TW']) {
    const t=(key,args)=>tUi(locale,key,args);
    const view=info=>updateView(info,'2.3.2',t);
    assert.equal(view(null).level,'warn');
    assert.equal(view({error:'offline'}).level,'warn');
    const base={driverVersion:'1',latestDriverVersion:'1',latestVersion:'2.3.2'};
    assert.equal(view(base).level,'pass');
    assert.equal(view({...base,driverError:'offline'}).level,'warn');
    for (const hasUpdate of [true,false]) for (const driverHasUpdate of [true,false]) {
      const state=view({...base,hasUpdate,driverHasUpdate});
      assert.equal(state.plugin,hasUpdate);
      assert.equal(state.driver,driverHasUpdate);
      assert.equal(state.highlight,hasUpdate||driverHasUpdate);
    }
  }
});

test('restoration leaves shared launcher flags alone when Powertools exists', {skip:process.platform!=='win32'}, t=>{
  const home=fixture(t);
  assert.equal(restoreAntigravityShortcuts({home,dataDir:home}).skipped,false);
  const base=join(home,'.gemini','config','plugins','agy-powertools');
  mkdirSync(base,{recursive:true});
  writeFileSync(join(base,'plugin.json'),'{}');
  assert.equal(restoreAntigravityShortcuts({home,dataDir:home}).reason,'agy-powertools-coexists');
});

test('failed native injection retries, and only the focused composer can receive a target',async t=>{
  const dataDir=fixture(t);
  const env={ANTIGRAVITY_CDP_PORT_FILE:join(dataDir,'port')};
  writeFileSync(env.ANTIGRAVITY_CDP_PORT_FILE,'54321');
  let fail=true;
  let focused=['B'];
  const attached=[];
  const saved={fetch:globalThis.fetch,WebSocket:globalThis.WebSocket};
  t.after(()=>Object.assign(globalThis,saved));
  globalThis.fetch=async()=>({ok:true,json:async()=>['A','B'].map(id=>({
    id,type:'page',url:'http://localhost:1234',webSocketDebuggerUrl:id
  }))});
  globalThis.WebSocket=class extends EventTarget {
    static OPEN=1;
    readyState=1;
    constructor(id){super();this.id=id;queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
    close(){}
    send(raw){
      const {method,id,params}=JSON.parse(raw);
      let result={};
      if(method==='Runtime.evaluate'){
        const expr=params.expression;
        if(expr.startsWith('({ href:')) result={result:{value:{origin:'mock',hasRoot:true,hasHostApp:true}}};
        else if(expr.startsWith('fetch(')) result={result:{value:{status:200,source:'var a=0;'}}};
        else if(expr.startsWith('globalThis.__computerUseConfig')) {
          if(fail) result={exceptionDetails:{text:'failed to boot'}};
        } else if(expr.includes('?.isReady')) result={result:{value:!fail}};
        else if(expr.includes('?.attachMaterializedTarget')) {
          attached.push(this.id);
          assert.match(expr,/location.href ===/);
          result={result:{value:{ok:true}}};
        } else if(expr.includes('document.hasFocus')) result={result:{value:focused.includes(this.id)?'mock/'+this.id:null}};
      }
      queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id,result})})));
    }
  };
  const host=startCdpNativeHost({settingsStore:createSettingsStore({dataDir}),env,dataDir});
  try {
    await wait(100);
    assert.equal(host.getStatus().connected,false);
    assert.match(host.getStatus().lastError,/failed to boot/);
    fail=false;
    for(let i=0;i<55 && !host.getStatus().connected;i++) await wait(100);
    assert.equal(host.getStatus().attachedWindows,2);
    assert.equal(host.getStatus().lastError,'');
    const attach=()=>host.attachTargetToActiveComposer({kind:'chrome-tab',title:'fixture',tab_id:'a'});
    assert.equal((await attach()).ok,true);
    focused=['A','B'];
    assert.equal((await attach()).ok,false);
    focused=[];
    assert.equal((await attach()).ok,false);
    assert.deepEqual(attached,['B']);
  } finally {host.stop();}
});
