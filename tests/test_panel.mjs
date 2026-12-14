// Exercise actual HTML/CSS with an isolated profile and deterministic Sidecar replies.
import test from 'node:test';
import {pickerSource} from '../sidecars/control-panel/lib/target-ui.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {startControlPanelSidecar} from '../sidecars/control-panel/main.mjs';
import {createSettingsStore} from '../sidecars/control-panel/lib/settings.mjs';
import {setTimeout as waitFor} from 'node:timers/promises';
import {createChromeTabDiscovery} from '../sidecars/control-panel/lib/chrome-discovery.mjs';
import {connectCdpWebSocket} from '../sidecars/control-panel/lib/cdp-client.mjs';

function fixture() {
  let phase = 'slow', release, polls = 0, refreshes = 0;
  const errors = [];
  window.addEventListener('error', event => errors.push(event.message));
  window.addEventListener('unhandledrejection', event => errors.push(event.reason.message));
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const settings={uiLanguage:'en'};
  const batches=[];
  let previews=0;
  window.fetch = async (url,init) => {
    const reply = {ok:true};
    if (url.includes('update/check')) {
      if (phase === 'slow') await new Promise(resolve=>{ release=resolve; });
      Object.assign(reply, {
        latestVersion:'2.3.2', latestDriverVersion:'0.73.7', driverVersion:'0.73.7',
        hasUpdate:['plugin','both'].includes(phase), driverHasUpdate:['driver','both'].includes(phase),
        error:phase==='offline'?'offline':''
      });
    }
    if (url.includes('update/status')) {
      polls++;
      reply.status={running:phase==='running',percent:40,ok:null,stageLabel:'fetching'};
    }
    if (url.includes('/settings')) Object.assign(settings,JSON.parse(init.body));
    if (url.includes('/state') || url.includes('/settings')) Object.assign(reply,{settings,version:'2.5.0'});
    if (url.includes('/targets?')) reply.data={
      chromeState:'connected',tabs:[{id:'a',key:'a',preferenceKey:'site:a',title:'Title '+ ++refreshes,url:'https://example.invalid'}],
      windows:[{id:'w',key:'w',preferenceKey:'app:w',pid:123,hwnd:23,processName:'Editor',title:'記事本'}]
    };
    if (url.includes('/targets/attach-batch')) batches.push(JSON.parse(init.body).keys);
    if (url.includes('/targets/preview')) {
      previews++;
      reply.data=document.createElement('canvas').toDataURL();
    }
    return {ok:true,json:async()=>reply};
  };
  const el=id=>document.getElementById(id);
  const buttons=()=>['btn-update-plugin','btn-upgrade-driver','btn-check-update'].map(id=>{
    const btn=el(id);
    return btn.offsetWidth>0 && !btn.disabled;
  });
  window.addEventListener('load', async()=>{
    document.body.style.width='320px';
    const report={errors,batches};
    el('tab-doctor').click();
    await wait(50);
    el('btn-check-update').click();
    phase='current';
    release();
    await wait(60);
    report.current=buttons();
    for (phase of ['plugin','driver','both','offline']) {
      el('btn-check-update').click();
      await wait(50);
      report[phase]=buttons();
    }
    report.offlineText=el('txt-ver').textContent;
    phase='running';
    polls=0;
    el('tab-doctor').click();
    await wait(1500);
    report.polls=polls;
    el('tab-targets').click();
    await wait(80);
    document.querySelector('[data-focus-key="tab-a"]').focus();
    await wait(8500);
    report.focus=document.activeElement.dataset.focusKey;
    report.refreshes=refreshes;
    // Focus across refreshes is covered. Keep the hovered row mounted while
    // Chrome decodes the image on a different clock from the virtual timers.
    settings.liveTargetsAutoRefresh=false;
    const pick=k=>document.querySelector('[data-focus-key="'+k+'"]');
    const search=text=>{el('target-search').value=text;el('target-search').dispatchEvent(new Event('input'));};
    pick('favorite-a').click();
    await wait(30);
    pick('mode-favorites').click();
    report.favorite=Boolean(pick('tab-a')&&!pick('win-w'));
    pick('mode-all').click();
    pick('alias-a').click();
    const alias=document.querySelector('dialog input');
    alias.value='gh';
    alias.form.requestSubmit();
    await wait(30);
    search('gh');
    report.alias=Boolean(pick('tab-a')&&!pick('win-w'));
    pick('multiple').click();
    pick('select-a').click();
    search('記事');
    pick('win-w').click();
    search('');
    report.overflow=el('target-list').scrollWidth>el('target-list').clientWidth;
    pick('batch').click();
    await wait(30);
    report.off=previews;
    pick('preview').click();
    await wait(50);
    function hover(){pick('tab-a').dispatchEvent(new MouseEvent('mouseenter'));}
    function leave(){pick('tab-a').dispatchEvent(new MouseEvent('mouseleave'));}
    async function previewOnce(){
      hover();
      const popup='body > [role="status"] img';
      for(let i=0;i<500;i++){
        if(document.querySelector(popup)?.naturalWidth){
          leave();
          if(document.querySelector(popup)) errors.push('preview did not close');
          return;
        }
        await wait(10);
      }
      errors.push('preview did not render on request '+previews);
      leave();
    }
    hover();leave();await wait(450);
    report.cancelled=previews;
    await previewOnce();
    await previewOnce();
    report.previews=previews;
    await wait(10500);
    await previewOnce();
    report.expired=previews;
    const result=document.createElement('pre');
    result.id='result';
    result.textContent=JSON.stringify(report);
    document.body.replaceChildren(result);
  });
}

const chrome=[process.env.CHROME_PATH, ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA]
  .filter(Boolean).map(root=>join(root,'Google/Chrome/Application/chrome.exe'))].find(f=>f && fs.existsSync(f));
test('real panel CSS, delayed version response, cross-panel polling and keyboard focus',
  {skip:!chrome && 'Chrome not installed', timeout:30000}, t=>{
    const dir=fs.mkdtempSync(join(tmpdir(),'cu-panel-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}));
    const base=new URL('../sidecars/control-panel/',import.meta.url);
    const i18n=fs.readFileSync(new URL('lib/i18n.mjs',base),'utf8').replace(/^\s*export\s+\{[\s\S]*?\}\s*;?\s*$/m,'');
    const html=fs.readFileSync(new URL('ui/panel.html',base),'utf8')
      .replace('<script src="/preload.js"></script>','')
      .replace('<script src="/i18n.js"></script>',()=>'<script>'+pickerSource()+'\n'+i18n+
        '\nglobalThis.__computerUseI18n={createTargetPicker,updateView,tUi,resolveUiLocale,getColorSwatches};('+fixture.toString()+')();</script>');
    const file=join(dir,'fixture.html');
    fs.writeFileSync(file,html);
    const output=execFileSync(chrome,['--headless=new','--no-first-run','--no-default-browser-check',
      '--disable-extensions','--disable-background-networking','--user-data-dir='+join(dir,'profile'),
      '--window-size=320,720','--virtual-time-budget=40000','--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',windowsHide:true,timeout:24000,stdio:['ignore','pipe','pipe']});
    const report=JSON.parse(output.match(/<pre id="result">(.+?)<\/pre>/)?.[1]||'{}');
    assert.deepEqual(report.errors,[]);
    assert.deepEqual(report.current,[false,false,true]);
    assert.deepEqual(report.plugin,[true,false,true]);
    assert.deepEqual(report.driver,[false,true,true]);
    assert.deepEqual(report.both,[true,true,true]);
    assert.deepEqual(report.offline,[false,false,true]);
    assert.equal(report.offlineText,'Version unverified');
    assert.ok(report.polls>=3);
    assert.equal(report.focus,'tab-a');
    assert.ok(report.refreshes>=4);
    assert.equal(report.favorite,true);
    assert.equal(report.alias,true);
    assert.deepEqual(report.batches,[['a','w']]);
    assert.equal(report.overflow,false);
    assert.equal(report.off,0);
    assert.equal(report.cancelled,0);
    assert.equal(report.previews,1);
    assert.equal(report.expired,2);
  });

test('Chrome preview captures only the requested page in a fresh isolated profile',
  {skip:!chrome && 'Chrome not installed',timeout:25000},async t=>{
    const dir=fs.mkdtempSync(join(tmpdir(),'cu-capture-'));
    const proc=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--disable-extensions','--user-data-dir='+dir,
      '--remote-debugging-port=0','about:blank'],{windowsHide:true,stdio:'ignore'});
    const exit=new Promise(resolve=>proc.on('exit',resolve));
    let control;
    t.after(async()=>{
      if(control) await control.send('Browser.close').catch(()=>{});
      control?.close();
      if(proc.exitCode === null) await Promise.race([exit,waitFor(2000,undefined,{ref:false})]);
      if(proc.exitCode === null) proc.kill();
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    });
    const portFile=join(dir,'DevToolsActivePort');
    for(let i=0;i<100 && !fs.existsSync(portFile);i++) await waitFor(100);
    const [port,wsPath]=fs.readFileSync(portFile,'utf8').trim().split(/\r?\n/);
    control=await connectCdpWebSocket('ws://127.0.0.1:'+port+wsPath);
    const discovery=createChromeTabDiscovery();
    const endpoint={port,wsPath};
    const {targetId}=await control.send('Target.createTarget',{url:'about:blank',background:true});
    const target={cdpTargetId:targetId,url:'about:blank'};
    const shot=await discovery.capture(endpoint,target);
    assert.equal(shot.mimeType,'image/jpeg');
    assert.equal(Buffer.from(shot.data,'base64').readUInt16BE(0),0xffd8);
    // Exercise the same authenticated routes the auxiliary panel uses. No live user profile.
    const probe=createServer();
    await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
    const webPort=probe.address().port;
    await new Promise(resolve=>probe.close(resolve));
    const dataDir=join(dir,'test-sidecar');
    const local=join(dataDir,'Google','Chrome','User Data');
    fs.mkdirSync(local,{recursive:true});
    fs.copyFileSync(portFile,join(local,'DevToolsActivePort'));
    createSettingsStore({dataDir}).update({autoPatchShortcut:false});
    const env={...process.env,LOCALAPPDATA:dataDir,ANTIGRAVITY_SIDECAR_WEB_PORT:String(webPort),
      ANTIGRAVITY_SIDECAR_UI_TOKEN:'fixture',ANTIGRAVITY_CDP_PORT_FILE:join(dir,'no-host')};
    const sidecar=await startControlPanelSidecar({env,dataDir});
    const request=async(path,data)=>{
      const response=await fetch('http://127.0.0.1:'+webPort+'/api/'+path,{
        headers:{'x-sidecar-token':'fixture','content-type':'application/json'},
        method:data?'POST':'GET',body:JSON.stringify(data),
      });
      return response.json();
    };
    try {
      const live=await request('targets?windows=0');
      const row=live.data.tabs.find(tab=>tab.cdpTargetId===targetId);
      const key=row.key;
      const keys=live.data.tabs.map(tab=>tab.key);
      assert.ok(keys.length>=2);
      assert.equal((await request('targets/preview',{key,kind:row.kind})).error,'preview-disabled');
      await request('settings',{targetPreviews:true});
      const image=await request('targets/preview',{key,kind:row.kind});
      assert.match(image.data,/^data:image\/jpeg;base64,/);
      const result=await request('targets/attach-batch',{keys});
      assert.equal(result.reason,'cdp-disconnected');
      assert.ok(result.materialized.fallbackText.includes(targetId));
      assert.equal(fs.readFileSync(result.materialized.filePath,'utf8').split('## Target ').length-1,keys.length);
      await request('targets/remember',{keys:[key]});
      assert.ok((await request('targets?windows=0')).data.tabs.find(tab=>tab.key===key).recent);
      await control.send('Target.closeTarget',{targetId});
      assert.equal((await request('targets/attach-batch',{keys})).error,'stale-target');
    } finally {
      sidecar.shutdown();
    }
    await assert.rejects(discovery.capture(endpoint,target));
  });
