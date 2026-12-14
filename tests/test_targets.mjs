import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {targetSearch} from '../sidecars/control-panel/lib/target-search.mjs';
import {createSettingsStore} from '../sidecars/control-panel/lib/settings.mjs';
import {createTargetActions} from '../sidecars/control-panel/lib/target-actions.mjs';
import {createChromeTabDiscovery} from '../sidecars/control-panel/lib/chrome-discovery.mjs';
import {targetKey, fetchChromeTabs, listMaterializedTargets, cleanupStaleTargetFiles} from '../sidecars/control-panel/lib/targets.mjs';

function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(),'cu-targets-'));
  t.after(()=>rmSync(dataDir,{recursive:true,force:true}));
  const settingsStore = createSettingsStore({dataDir,env:{}});
  return {dataDir,settingsStore};
}
const site = 'site:'+'a'.repeat(32), app = 'app:'+'b'.repeat(32);
const tab = {kind:'chrome-tab',title:'GitHub issues',url:'https://example.invalid/issues',cdpTargetId:'A',preferenceKey:site,viewing:true};
const win = {kind:'window',title:'記事本',window_id:'23',hwnd:23,pid:82,processName:'Notepad',preferenceKey:app};
const rows = [tab,win].map(row => ({...row,key:targetKey(row)}));

test('origin favorites, aliases and opt-in survive restart without duplicate or reserved aliases', t=>{
  const {settingsStore,dataDir}=fixture(t);
  assert.equal(settingsStore.get().targetPreviews,false);
  settingsStore.update({favoriteTargets:[site,site,'bad'],targetPreviews:true,targetAliases:{[site]:'GH',[app]:'gh'}});
  const saved=createSettingsStore({dataDir,env:{}}).get();
  assert.deepEqual(saved.favoriteTargets,[site]);
  assert.deepEqual(saved.targetAliases,{[site]:'GH'});
  assert.equal(saved.targetPreviews,true);
  assert.deepEqual(settingsStore.update({targetAliases:{[site]:'Active',[app]:'recent'}}).targetAliases,{});
  assert.equal(settingsStore.reset().targetPreviews,false);
});

test('search handles aliases, multiple words, fuzzy ranking, favorites, active and session recency',()=>{
  const settings={targetAliases:{[site]:'gh'},favoriteTargets:[app]};
  const live=[{...tab,recent:3},win];
  assert.equal(targetSearch(live,'GH issue',settings)[0].title,tab.title);
  assert.equal(targetSearch(live,'記本',settings)[0],win);
  assert.deepEqual(targetSearch(live,'★',settings),[win]);
  assert.deepEqual(targetSearch(live,'active',settings),[live[0]]);
  assert.deepEqual(targetSearch(live,'recent',settings),[live[0]]);
  assert.equal(targetSearch(live,'',settings)[0],win);
  const titles=['a_b_c','z abc','abc2','Abc'];
  assert.deepEqual(targetSearch(titles.map(title=>({title})),'abc').map(x=>x.title),titles.reverse());
});

test('batch keeps selection order, rejects stale and duplicate keys and ages out as one file',async t=>{
  const options=fixture(t);
  const live={tabs:[rows[0]],windows:[rows[1]]};
  const api=createTargetActions({...options,list:async()=>live});
  const keys=rows.map(row=>row.key).reverse();
  await assert.rejects(api.batch([]),/stale/);
  await assert.rejects(api.batch([keys[0],keys[0]]),/stale/);
  const batch=await api.batch(keys);
  const content=readFileSync(batch.filePath,'utf8');
  assert.ok(content.indexOf('記事本')<content.indexOf('GitHub'));
  assert.match(content,/pid=82/);
  assert.match(content,/CDP Target ID/);
  assert.equal(batch.fallbackText.split('\n').length,2);
  api.remember(keys);
  assert.equal(api.recent.size,2);
  assert.equal(createTargetActions(options).recent.size,0);
  live.tabs=[{...tab,key:targetKey({...tab,url:'https://example.invalid/new'})}];
  await assert.rejects(api.batch(keys),/stale/);
  assert.equal(readdirSync(join(options.dataDir,'targets')).length,1);
  assert.equal(cleanupStaleTargetFiles(join(options.dataDir,'targets'),Date.now()+86401000),1);
});

test('hosted apps preserve frame identifiers but cannot reuse another child process selection', async t=>{
  const frame = {...win, pid:35284, hwnd:111, window_id:'111', appPid:101, processName:'CalculatorApp'};
  const oldKey = targetKey(frame);
  const replacement = {...frame, appPid:102};
  assert.notEqual(oldKey, targetKey(replacement));
  const live = {tabs:[], windows:[{...frame,key:oldKey}]};
  const actions = createTargetActions({...fixture(t),list:async()=>live});
  const batch = await actions.batch([oldKey]);
  assert.match(batch.fallbackText, /CalculatorApp.*pid=35284, window_id=111/);
  live.windows = [{...replacement,key:targetKey(replacement)}];
  await assert.rejects(actions.batch([oldKey]),/stale-target/);
});

test('preview disabled by default, revalidates windows, never falls back to desktop',async t=>{
  const options=fixture(t);
  const live={tabs:[rows[0]],windows:[rows[1]]};
  let captures=0;
  const image={mimeType:'image/png',data:'YWJj'};
  const api=createTargetActions({...options,list:async()=>live,
    capture:async row=>{assert.equal(row.hwnd,23);captures++;if(captures===2) live.windows=[];return image;},
    chromeDiscovery:{capture:async()=>image},env:{LOCALAPPDATA:options.dataDir}});
  await assert.rejects(api.preview(rows[1].key),/disabled/);
  assert.equal(captures,0);
  options.settingsStore.update({targetPreviews:true});
  for (const row of rows) assert.equal(await api.preview(row.key),'data:image/png;base64,YWJj');
  await assert.rejects(api.preview(rows[1].key),/stale/);
  assert.equal(captures,2);
});

test('mention filters before writing files, keeps distinct tabs at one origin and excludes Edge or minimized matches',async t=>{
  const {dataDir}=fixture(t);
  const env={LOCALAPPDATA:dataDir};
  const chromeDiscovery={list:async()=>({state:'connected',targets:[
    {type:'page',id:'1',title:'GitHub',url:'https://example.invalid/1'},
    {type:'page',id:'2',title:'Other',url:'https://example.invalid/2'},
  ]})};
  const result=await fetchChromeTabs({env,chromeDiscovery,activeChromeTitles:new Set(['github','other']),
    activeChromeWindows:[{cleanTitle:'github',processName:'msedge',hwnd:11},{cleanTitle:'other',minimized:true,hwnd:12}]});
  assert.ok(result.tabs.every(x=>!x.viewing));
  assert.equal(result.tabs[0].window_id,'');
  assert.equal(result.tabs[0].preferenceKey,result.tabs[1].preferenceKey);
  const live=await listMaterializedTargets({env,chromeDiscovery,dataDir,prefix:'tab',term:'gthb',includeDesktopWindows:false});
  assert.equal(live.tabs.length,1);
  assert.equal(readdirSync(join(dataDir,'targets')).length,1);
});

test('preview does not open an approval prompt and always detaches a CDP session on error',async t=>{
  const server=createServer((req,res)=>{res.writeHead(404);res.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const endpoint={port:server.address().port,wsPath:'/devtools/browser'};
  const calls=[];
  const discovery=createChromeTabDiscovery({connectSocket:async()=>({
    close(){},
    async send(method,params,sessionId){
      if(method==='Target.getTargets') return {targetInfos:[{type:'page',targetId:'A',url:tab.url}]};
      calls.push([method,params,sessionId]);
      if(method==='Target.attachToTarget') return {sessionId:'one'};
      if(method==='Page.captureScreenshot') throw new Error('no image');
    }
  })});
  await assert.rejects(discovery.capture(endpoint,tab),/stale/);
  assert.equal(calls.length,0);
  await discovery.connect(endpoint);
  await assert.rejects(discovery.capture(endpoint,tab),/no image/);
  assert.equal(calls[1][2],'one');
  assert.equal(calls[2][0],'Target.detachFromTarget');
  discovery.disconnect();
});

test('hidden tab timeout retries stay on one session and stop on navigation or retry limit',async t=>{
  const server=createServer((req,res)=>{res.writeHead(404);res.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const endpoint={port:server.address().port,wsPath:'/devtools/browser'};
  for (const scenario of ['ready','navigated','stalled']) {
    let shots=0, attaches=0, detaches=0;
    const discovery=createChromeTabDiscovery({connectSocket:async()=>({
      close(){},
      async send(method,params,sid) {
        if (method==='Target.getTargets') return {targetInfos:[{targetId:'A',type:'page',
          url:shots && scenario==='navigated' ? tab.url+'?changed' : tab.url}]};
        if (method==='Target.attachToTarget') { attaches++; return {sessionId:'original'}; }
        if (method==='Target.detachFromTarget') { detaches++; return {}; }
        assert.equal(method,'Page.captureScreenshot');
        assert.equal(sid,'original');
        shots++;
        if (scenario==='ready' && shots===2) return {data:'YWJj'};
        throw Object.assign(new Error('timed out'),{code:'CDP_TIMEOUT'});
      }
    })});
    await discovery.connect(endpoint);
    const result=discovery.capture(endpoint,tab);
    if (scenario==='ready') assert.equal((await result).data,'YWJj');
    else await assert.rejects(result,scenario==='navigated'?/stale-target/:/timed out/);
    assert.equal(shots,{ready:2,navigated:1,stalled:3}[scenario]);
    assert.equal(attaches,1);
    assert.equal(detaches,1);
    discovery.disconnect();
  }
});
