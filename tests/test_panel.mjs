// Exercise actual HTML/CSS with an isolated profile and deterministic Sidecar replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

function fixture() {
  let phase = 'slow', release, polls = 0, refreshes = 0;
  const errors = [];
  window.addEventListener('error', event => errors.push(event.message));
  window.addEventListener('unhandledrejection', event => errors.push(event.reason.message));
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  window.fetch = async url => {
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
    if (url.includes('/state')) Object.assign(reply,{settings:{uiLanguage:'en'},version:'2.3.2'});
    if (url.includes('/targets')) reply.data={
      chromeState:'connected',tabs:[{id:'a',title:'Title '+ ++refreshes,url:'https://example.invalid'}],windows:[]
    };
    return {ok:true,json:async()=>reply};
  };
  const el=id=>document.getElementById(id);
  const buttons=()=>['btn-update-plugin','btn-upgrade-driver','btn-check-update'].map(id=>{
    const btn=el(id);
    return btn.offsetWidth>0 && !btn.disabled;
  });
  window.addEventListener('load', async()=>{
    const report={errors};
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
      .replace('<script src="/i18n.js"></script>',()=>'<script>'+i18n+
        '\nglobalThis.__computerUseI18n={updateView,tUi,resolveUiLocale,getColorSwatches};('+fixture.toString()+')();</script>');
    const file=join(dir,'fixture.html');
    fs.writeFileSync(file,html);
    const output=execFileSync(chrome,['--headless=new','--no-first-run','--no-default-browser-check',
      '--disable-extensions','--disable-background-networking','--user-data-dir='+join(dir,'profile'),
      '--virtual-time-budget=12500','--dump-dom',pathToFileURL(file).href],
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
  });
