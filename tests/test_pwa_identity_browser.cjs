'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium,webkit}=require('playwright');
const {createHash}=require('node:crypto');
const http=require('node:http');
const {fixture}=require('./test_teleportation_browser.cjs');
const name=process.env.MMI_BROWSER||'chromium',base=process.env.MMI_BASE_URL||'http://127.0.0.1:8765/';
const brand=require('../brand-config.js'),shell=fs.readFileSync('sw.js','utf8').match(/const CACHE='([^']+)'/)[1];
const preference='electro',favorite=JSON.stringify([{id:'qa-v63',lat:48.892,lon:2.238,label:'Mon lieu',labelKind:'named'}]);
// WebKit's emulated offline reload failed twice with an internal navigation
// error even while the worker was activated. Test actual origin unavailability
// on an independent HTTP origin, rather than weakening the offline assertions.
async function isolatedOrigin(){
 const root=path.resolve(__dirname,'..'),overrides=new Map();
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.gz':'application/gzip','.md':'text/plain; charset=utf-8'};
 const server=http.createServer((req,res)=>{
  let file;try{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);file=path.resolve(root,'.'+pathname);if(file===root)file=path.join(root,'index.html');if(!file.startsWith(root+path.sep))throw Error('outside root');}catch{res.writeHead(400);res.end();return;}
  if(overrides.has(file)){
   const body=Buffer.from(overrides.get(file));res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':body.length,'Cache-Control':'no-store'});
   res.end(req.method==='HEAD'?undefined:body);return;
  }
  fs.stat(file,(error,stat)=>{if(error||!stat.isFile()){res.writeHead(404);res.end();return;}
   res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store'});
   if(req.method==='HEAD'){res.end();return;}const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
  });
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const url='http://127.0.0.1:'+server.address().port+'/';
 const stop=async()=>{if(!server.listening)return;await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});};
 return {url,stop,set:(name,content)=>overrides.set(path.join(root,name),content)};
}
async function migration(browser){
 const isolated=name==='webkit'?await isolatedOrigin():null;
 const base=isolated?.url||process.env.MMI_BASE_URL||'http://127.0.0.1:8765/';
 // An installed PWA runs in a persistent browser profile, not an ephemeral
 // context. Exercise WebKit with its own throwaway disk-backed profile.
 const opts={viewport:{width:390,height:844},serviceWorkers:'allow',reducedMotion:'reduce'};
 const profile=name==='webkit'?fs.mkdtempSync(path.join(os.tmpdir(),'pwa-webkit-')):null;
 const ctx=profile?await webkit.launchPersistentContext(profile,{...opts,headless:true}):await browser.newContext(opts);
 try{
  // Same origin as the app, before loading the candidate: emulate preexisting v63 data.
  const page=await ctx.newPage();page.setDefaultTimeout(25000);
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  // Real HTTP seed document from the candidate repository. Test both a synthetic
  // response and a real network response, before any service worker is registered.
  const seedURL=new URL('tests/pwa_identity_seed.html',base).href;
  const oldShell='wenare-shell-v66-'+brand.revision;
  const oldURL=new URL('old-shell-probe',base).href,metierURL=new URL('qa-metier-probe',base).href;
  const networkURL=new URL('tests/pwa_identity_seed.html?qa=network',base).href;
  await page.goto(seedURL);
  const witness=async()=>await page.evaluate(async({oldURL,metierURL,networkURL,oldShell})=>{
   const keys=await caches.keys();
   const old=keys.includes(oldShell);
   const metier=keys.includes('wenare-qa-metier')?await caches.open('wenare-qa-metier'):null;
   return {caches:keys,old:old?await (await caches.match(oldURL,{cacheName:oldShell}))?.text():undefined,synthetic:await (await metier?.match(metierURL))?.text(),network:await (await metier?.match(networkURL))?.text(),metierKeys:metier?(await metier.keys()).map(r=>r.url):[]};
  },{oldURL,metierURL,networkURL,oldShell});
  await page.evaluate(async({preference,favorite,oldURL,metierURL,networkURL,oldShell})=>{
   localStorage.setItem('wenare-theme',preference);
   localStorage.setItem('wenare-teleportation-favorites-v1',favorite);
   localStorage.setItem('qa-other-preference','intact');
   const old=await caches.open(oldShell),metier=await caches.open('wenare-qa-metier');
   await old.put(oldURL,new Response('old-client'));
   await metier.put(metierURL,new Response('data'));
   await metier.add(networkURL);
   await new Promise((resolve,reject)=>{const r=indexedDB.open('wenare-timetable-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('lines');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('lines','readwrite');tx.objectStore('lines').put({value:'prior-data'},'qa-v63');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
  },{preference,favorite,oldURL,metierURL,networkURL,oldShell});
  const seeded=await witness();
  console.log(name+' PWA_WITNESS_BEFORE '+JSON.stringify(seeded));
  assert.equal(seeded.old,'old-client');assert.equal(seeded.synthetic,'data');assert.match(seeded.network,/QA v63 seed/);
  await page.reload({waitUntil:'domcontentloaded'});
  const baseline=await witness();
  console.log(name+' PWA_WITNESS_RELOAD_WITHOUT_SW '+JSON.stringify(baseline));
  assert.deepEqual(baseline,seeded,'cache baseline must survive real document reload without the app or SW');
  // No real GPS or external providers in the test. The complete app/client assets are real.
  await page.addInitScript(()=>{navigator.geolocation.getCurrentPosition=(_ok,err)=>err({code:1});});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(name=>document.querySelector('#wenareNameSignal')?.textContent===name,brand.appName);
  await page.waitForFunction(async({shell,oldShell})=>{
   const r=await navigator.serviceWorker.getRegistration();
   const controller=navigator.serviceWorker.controller;
   if(!controller||controller.state!=='activated'||controller.scriptURL!==r?.active?.scriptURL||r.active.state!=='activated')return false;
   const keys=await caches.keys();
   return keys.includes(shell)&&!keys.includes(oldShell);
  },{shell,oldShell},{timeout:45000});
  console.log(name+' PWA_WITNESS_AFTER_SW '+JSON.stringify(await witness()));
  const checks=await page.evaluate(async({metierURL,networkURL,shellName,revision})=>{
   const r=await navigator.serviceWorker.ready;
   const manifestLink=document.querySelector('link[rel=manifest]').href,manifest=await (await fetch(manifestLink)).json();
   const dimensions=await Promise.all(manifest.icons.filter(i=>i.type==='image/png').map(async i=>{const img=new Image();img.src=new URL(i.src,manifestLink).href;await img.decode();return [i.src,img.naturalWidth,img.naturalHeight];}));
   const shell=await caches.open(shellName);
   const assets=await Promise.all([...manifest.icons.map(i=>i.src),'brand-config.js?v=65-'+revision].map(async src=>!!await shell.match(new URL(src,manifestLink).href)));
   const row=await new Promise((resolve,reject)=>{const r=indexedDB.open('wenare-timetable-v1',1);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,q=db.transaction('lines').objectStore('lines').get('qa-v63');q.onsuccess=()=>{db.close();resolve(q.result);};q.onerror=()=>reject(q.error);};});
   const metier=await caches.open('wenare-qa-metier'),metierResponse=await metier.match(metierURL);
   return {scope:r.scope,manifest,theme:document.documentElement.dataset.wenareStyle,
    storedTheme:localStorage.getItem('wenare-theme'),favorite:localStorage.getItem('wenare-teleportation-favorites-v1'),other:localStorage.getItem('qa-other-preference'),
    caches:await caches.keys(),cacheData:await metierResponse?.text(),networkData:await (await metier.match(networkURL))?.text(),metierKeys:(await metier.keys()).map(r=>r.url),row,dimensions,assets};
  },{metierURL,networkURL,shellName:shell,revision:brand.revision});
  assert.equal(checks.scope,base);assert.equal(checks.manifest.display,'standalone');assert.equal(checks.manifest.name,brand.appName);assert.equal(checks.manifest.short_name,brand.appName);
  assert.equal(checks.manifest.start_url,'./');assert.equal(checks.manifest.scope,'./');assert.equal(checks.manifest.id,undefined);
  assert.equal(checks.theme,preference);assert.equal(checks.storedTheme,preference);
  assert.equal(checks.favorite,favorite);assert.equal(checks.other,'intact');
  assert.equal(checks.cacheData,'data',JSON.stringify({caches:checks.caches,metierKeys:checks.metierKeys,metierURL}));assert.match(checks.networkData,/QA v63 seed/);assert.deepEqual(checks.metierKeys,[metierURL,networkURL]);assert.deepEqual(checks.row,{value:'prior-data'});
  assert.ok(!checks.caches.includes(oldShell));assert.ok(checks.assets.every(Boolean));
  assert.deepEqual(checks.dimensions,[['vayaora-icon-192.png?v=66',192,192],['vayaora-icon-512.png?v=66',512,512],['vayaora-icon-maskable-512.png?v=66',512,512]]);
  if(name==='chromium'){
   const cdp=await ctx.newCDPSession(page);
   const report=await cdp.send('Page.getInstallabilityErrors');
   assert.deepEqual(report.installabilityErrors,[],JSON.stringify(report));
   await cdp.detach();
  }
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-theme')),preference);
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-teleportation-favorites-v1')),favorite);
  assert.equal(await page.evaluate(async(url)=>await (await (await caches.open('wenare-qa-metier')).match(url))?.text(),metierURL),'data');
  assert.match(await page.evaluate(async(url)=>await (await (await caches.open('wenare-qa-metier')).match(url))?.text(),networkURL),/QA v63 seed/);
  // Offline navigation is meaningful only once this document is actually
  // controlled by the activated candidate worker, not merely registered.
  await page.waitForFunction(async({shell,base})=>{
   const registration=await navigator.serviceWorker.getRegistration();
   const controller=navigator.serviceWorker.controller;
   if(!controller||controller.state!=='activated'||controller.scriptURL!==registration?.active?.scriptURL)return false;
   if(!(await caches.keys()).includes(shell))return false;
   const cached=await (await caches.open(shell)).match(base);
   return !!cached&&cached.ok;
  },{shell,base},{timeout:45000});
  if(isolated){
   await isolated.stop();
   await assert.rejects(fetch(base,{cache:'no-store'}),'isolated origin must be unreachable before reloading');
   console.log(name+' PWA_ORIGIN_UNREACHABLE: HTTP server stopped; checking service worker navigation');
  }else await ctx.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.title(),brand.appName);
  assert.equal(await page.locator('#wenareNameSignal').innerText(),brand.appName);
  assert.equal(await page.locator('#wenareNameSignal').evaluate(e=>getComputedStyle(e).textTransform),'none');
  assert.equal(await page.evaluate(()=>WenareBrand.signature),brand.signature);
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-teleportation-favorites-v1')),favorite);
  console.log(name+' PWA_INSTALLATION_OK: standalone manifest, actual cache activation/assets, preserved prior localStorage, IndexedDB and business cache, reload'+(name==='chromium'?', CDP installability no errors':''));
 }finally{await ctx.close();if(isolated)await isolated.stop();if(profile)fs.rmSync(profile,{recursive:true,force:true});}
}
// Serve two coherent generations on one real origin. Exercise the actual
// waiting-worker protocol, without changing Android installation metadata.
async function automaticUpdate(browser){
 const server=await isolatedOrigin(),profile=name==='webkit'?fs.mkdtempSync(path.join(os.tmpdir(),'pwa-update-')):null;
 const options={viewport:{width:390,height:844},serviceWorkers:'allow',reducedMotion:'reduce'};
 const ctx=profile?await webkit.launchPersistentContext(profile,{...options,headless:true}):await browser.newContext(options);
 try{
  await ctx.addInitScript(()=>{navigator.geolocation.getCurrentPosition=(_ok,err)=>err({code:1});});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(server.url).origin?r.continue():r.abort());
  const page=await ctx.newPage();await page.goto(server.url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',{},{timeout:45000});
  const oldVersion=await page.locator('meta[name=wenare-client-version]').getAttribute('content');
  assert.match(oldVersion,/^67-/);
  await page.evaluate(favorite=>localStorage.setItem('wenare-teleportation-favorites-v1',favorite),favorite);
  // Modal and a second scoped window must prevent the update from taking over.
  await page.locator('#openSettings').click();await page.locator('#settingsDialog').waitFor();
  const second=await ctx.newPage();await second.goto(server.url,{waitUntil:'domcontentloaded'});
  await page.bringToFront();
  const original=fs.readFileSync('index.html','utf8'),nextVersion='68-qaautomatic',next=original.replace(oldVersion,nextVersion);
  assert.notEqual(next,original);
  const oldHash=createHash('sha256').update(original).digest('hex'),newHash=createHash('sha256').update(next).digest('hex');
  const currentWorker=fs.readFileSync('sw.js','utf8'),nextShell='wenare-shell-v68-qaautomatic';
  const nextWorker=currentWorker.replace(shell,nextShell).replace(oldHash,newHash);
  assert.notEqual(nextWorker,currentWorker);assert.ok(nextWorker.includes(newHash));
  server.set('index.html',next);server.set('sw.js',nextWorker);
  // Wait past check cooldown, then the production online listener discovers
  // the candidate; no direct registration.update or skipWaiting from the QA.
  await page.waitForTimeout(5500);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting,{},{timeout:45000});
  assert.equal(await page.locator('meta[name=wenare-client-version]').getAttribute('content'),oldVersion);
  await page.locator('#closeSettings').click();
  await page.waitForTimeout(25500);
  assert.equal(await page.locator('meta[name=wenare-client-version]').getAttribute('content'),oldVersion,'multiple windows must defer replacement');
  assert.ok(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting));
  await second.close();await page.bringToFront();
  await page.waitForFunction(version=>document.querySelector('meta[name=wenare-client-version]')?.content===version,nextVersion,{timeout:45000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('wenare-teleportation-favorites-v1')),favorite);
  assert.equal(await page.title(),brand.appName);
  assert.ok(await page.evaluate(async name=>(await caches.keys()).includes(name),nextShell));
  assert.ok(!(await page.evaluate(async name=>(await caches.keys()).includes(name),shell)));
  console.log(name+' PWA_AUTO_UPDATE_OK: detected by online event, verified candidate, deferred modal/multiple windows, automatic reload and retained favorite');
 }finally{await ctx.close();await server.stop();if(profile)fs.rmSync(profile,{recursive:true,force:true});}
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
  await page.locator('#openSettings').click();
  assert.ok(await page.locator('#wenareInstallSettings').isVisible());
  assert.match(await page.locator('#wenareInstallHelp').innerText(),/Chrome/);
  assert.ok(!(await page.locator('#wenareInstallButton').isVisible()));
  await page.evaluate(()=>{
   const e=new Event('beforeinstallprompt',{cancelable:true});
   e.prompt=async()=>{window.qaInstallPrompted=true;};e.userChoice=Promise.resolve({outcome:'accepted'});
   window.dispatchEvent(e);window.qaInstallPrevented=e.defaultPrevented;
  });
  assert.equal(await page.evaluate(()=>window.qaInstallPrevented),true);
  assert.ok(await page.locator('#wenareInstallButton').isVisible());
  await page.locator('#wenareInstallButton').click();
  assert.equal(await page.evaluate(()=>window.qaInstallPrompted),true);
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  assert.ok(!(await page.locator('#wenareInstallSettings').isVisible()));
  await page.locator('#closeSettings').click();
  console.log(name+' PWA_COMMANDS_OK: shared branded glyph, accessible 44 px button, confirmation effect');
 }finally{await ctx.close();}
}
(async()=>{const browser=await ({chromium,webkit}[name]).launch({headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})});try{await commands(browser);await migration(browser);await automaticUpdate(browser);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
