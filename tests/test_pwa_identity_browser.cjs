'use strict';
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {fixture}=require('./test_teleportation_browser.cjs');
const name=process.env.MMI_BROWSER||'chromium',base=process.env.MMI_BASE_URL||'http://127.0.0.1:8765/';
const preference='electro',favorite=JSON.stringify([{id:'qa-v63',lat:48.892,lon:2.238,label:'Mon lieu',labelKind:'named'}]);
async function migration(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow',reducedMotion:'reduce'});
 try{
  // Same origin as the app, before loading the candidate: emulate preexisting v63 data.
  const page=await ctx.newPage();page.setDefaultTimeout(25000);
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  await page.goto(new URL('icon.svg',base).href);
  await page.evaluate(async({preference,favorite})=>{
   localStorage.setItem('wenare-theme',preference);
   localStorage.setItem('wenare-teleportation-favorites-v1',favorite);
   localStorage.setItem('qa-other-preference','intact');
   await (await caches.open('wenare-shell-v63')).put('./old-shell-probe',new Response('old-client'));
   await (await caches.open('wenare-qa-metier')).put('./qa-metier-probe',new Response('data'));
   await new Promise((resolve,reject)=>{const r=indexedDB.open('wenare-timetable-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('lines');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('lines','readwrite');tx.objectStore('lines').put({value:'prior-data'},'qa-v63');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
  },{preference,favorite});
  // No real GPS or external providers in the test. The complete app/client assets are real.
  await page.addInitScript(()=>{navigator.geolocation.getCurrentPosition=(_ok,err)=>err({code:1});});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#wenareNameSignal')?.textContent==='VAYAORA');
  await page.waitForFunction(async()=>{const r=await navigator.serviceWorker.getRegistration();return !!r?.active && (await caches.keys()).includes('wenare-shell-v64')&&!(await caches.keys()).includes('wenare-shell-v63');},{},{timeout:45000});
  const checks=await page.evaluate(async()=>{
   const r=await navigator.serviceWorker.ready;
   const manifestLink=document.querySelector('link[rel=manifest]').href,manifest=await (await fetch(manifestLink)).json();
   const dimensions=await Promise.all(manifest.icons.filter(i=>i.type==='image/png').map(async i=>{const img=new Image();img.src=new URL(i.src,manifestLink).href;await img.decode();return [i.src,img.naturalWidth,img.naturalHeight];}));
   const shell=await caches.open('wenare-shell-v64');
   const assets=await Promise.all(manifest.icons.map(async i=>!!await shell.match(new URL(i.src,manifestLink).href)));
   const row=await new Promise((resolve,reject)=>{const r=indexedDB.open('wenare-timetable-v1',1);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,q=db.transaction('lines').objectStore('lines').get('qa-v63');q.onsuccess=()=>{db.close();resolve(q.result);};q.onerror=()=>reject(q.error);};});
   return {scope:r.scope,manifest,theme:document.documentElement.dataset.wenareStyle,
    storedTheme:localStorage.getItem('wenare-theme'),favorite:localStorage.getItem('wenare-teleportation-favorites-v1'),other:localStorage.getItem('qa-other-preference'),
    caches:await caches.keys(),cacheData:await (await (await caches.open('wenare-qa-metier')).match('./qa-metier-probe')).text(),row,dimensions,assets};
  });
  assert.equal(checks.scope,base);assert.equal(checks.manifest.display,'standalone');
  assert.equal(checks.manifest.start_url,'./');assert.equal(checks.manifest.scope,'./');assert.equal(checks.manifest.id,undefined);
  assert.equal(checks.theme,preference);assert.equal(checks.storedTheme,preference);
  assert.equal(checks.favorite,favorite);assert.equal(checks.other,'intact');
  assert.equal(checks.cacheData,'data');assert.deepEqual(checks.row,{value:'prior-data'});
  assert.ok(!checks.caches.includes('wenare-shell-v63'));assert.ok(checks.assets.every(Boolean));
  assert.deepEqual(checks.dimensions,[['vayaora-icon-192.png',192,192],['vayaora-icon-512.png',512,512],['vayaora-icon-maskable-512.png',512,512]]);
  if(name==='chromium'){
   const cdp=await ctx.newCDPSession(page);
   const report=await cdp.send('Page.getInstallabilityErrors');
   assert.deepEqual(report.installabilityErrors,[],JSON.stringify(report));
   await cdp.detach();
  }
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-theme')),preference);
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-teleportation-favorites-v1')),favorite);
  console.log(name+' PWA_INSTALLATION_OK: standalone manifest, actual cache activation/assets, preserved prior localStorage, IndexedDB and business cache, reload'+(name==='chromium'?', CDP installability no errors':''));
 }finally{await ctx.close();}
}
async function commands(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  const {page,errors}=await fixture(ctx);
  // Validate materialized glyph and accessible command shared by all surfaces.
  const testResult=await page.evaluate(()=>{
   const b=WenareTeleportationUI.button('Explorer QA',()=>{});document.body.append(b);
   const mark=document.querySelector('#wenareLogoSignal svg'),command=b.querySelector('svg'),effect=document.querySelector('.teleport-effect svg');
   return {size:b.getBoundingClientRect().toJSON(),label:b.getAttribute('aria-label'),hidden:command.getAttribute('aria-hidden'),identical:command.innerHTML===effect.innerHTML,shape:command.querySelector('path').getAttribute('d')===mark.querySelector('.wenare-logo-pin').getAttribute('d'),person:command.querySelector('g path').getAttribute('d')===mark.querySelector('.wenare-logo-person path').getAttribute('d'),ring:command.querySelector('ellipse').getAttribute('ry'),ids:command.querySelectorAll('[id]').length};
  });
  assert.ok(testResult.size.width>=44&&testResult.size.height>=44);
  assert.equal(testResult.label,'Explorer QA');assert.equal(testResult.hidden,'true');
  assert.ok(testResult.identical&&testResult.shape&&testResult.person);
  assert.equal(testResult.ring,'9');assert.equal(testResult.ids,0);assert.deepEqual(errors,[]);
  console.log(name+' PWA_COMMANDS_OK: shared branded glyph, accessible 44 px button, confirmation effect');
 }finally{await ctx.close();}
}
(async()=>{const browser=await ({chromium,webkit}[name]).launch({headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})});try{await commands(browser);await migration(browser);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
