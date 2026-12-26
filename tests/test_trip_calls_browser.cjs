const {chromium,webkit}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const name=process.env.MMI_BROWSER||'chromium',browser=await ({chromium,webkit}[name]).launch({headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})});try{
 const regional=JSON.parse(fs.readFileSync('distribution/mobility/manifest.json')),index=JSON.parse(fs.readFileSync('distribution/mobility/index.json')),point=index.packed.stations.find(s=>s[4].includes('IDFM:23052'));
 assert.ok(point,'Reine Blanche must be linked to its official stop ID');
 const now=Date.parse(regional.validFromUtc)+22*3600000+48*60000,context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
 page.setDefaultTimeout(45000);page.setDefaultNavigationTimeout(45000);
 const watchdog=setTimeout(()=>{console.error(name+' browser recipe exceeded 3 minutes');process.exit(1);},180000);watchdog.unref();
 page.on('pageerror',e=>errors.push(String(e)));await page.clock.install({time:now});
 await page.addInitScript(({lat,lon})=>{navigator.geolocation.getCurrentPosition=ok=>{window.gpsCalls=(window.gpsCalls||0)+1;ok({timestamp:Date.now(),coords:{latitude:lat,longitude:lon,accuracy:10,speed:0}});};},{lat:point[2],lon:point[3]});
 await page.addInitScript(now=>{const original=window.fetch.bind(window);window.fetch=async(...args)=>{const response=await original(...args),input=args[0],url=new URL(typeof input==='string'?input:input.url,location.href);if(!url.pathname.includes('/distribution/'))return response;const headers=new Headers(response.headers);headers.set('date',new Date(now).toUTCString());headers.set('age','0');return new Response(response.body,{status:response.status,statusText:response.statusText,headers});};},now);
 async function ready(destination){
  try {
   await page.waitForFunction(expected=>{
    const dialog=document.querySelector('#tripCallsDialog');
    const selected=dialog?.querySelector('#tripCallsDeparture');
    return dialog?.open&&dialog.dataset.state==='ready'&&
      (!expected||selected?.textContent.includes(expected))&&
      !!dialog.querySelector('.trip-calls-origin')&&!!dialog.querySelector('.trip-calls-stop.is-terminus');
   },destination,{timeout:45000,polling:50});
  } catch(error) {
   const dialog=page.locator('#tripCallsDialog');
   throw new Error('Desserte non prête : '+await dialog.getAttribute('data-state')+
     '\n'+await dialog.textContent()+'\nErreurs navigateur : '+errors.join(' | '),{cause:error});
  }
 }
 await page.goto(process.env.MMI_BASE_URL||'http://127.0.0.1:8765/');
 // Settle progressive loading before interacting; then advance timers explicitly below.
 // The fixture remains at the same late-service instant and keeps both-sense assertions.
 await page.waitForFunction(()=>document.querySelector('#nearbyOverviewStatus').textContent.startsWith('🕒 60 prochaines minutes'));
 // Complete or skip the opening before freezing the simulated timetable clock.
 // The natural intro and the actual skip control are qualified in test_logo_browser.cjs.
 await page.evaluate(()=>document.querySelector('.wenare-opening-skip')?.click());
 await page.locator('#wenareOpening').waitFor({state:'hidden',timeout:10000});
 const pausedAt=await page.evaluate(()=>Date.now())+1000;await page.clock.pauseAt(pausedAt);
 const place=page.locator('.departure-place').filter({has:page.getByRole('heading',{name:'Reine Blanche',exact:true})});
 assert.equal(await place.locator('.place-toggle').count(),0,'Reine Blanche mono must expose both directions directly');
 const button=page.getByRole('button',{name:/Bus 6501 vers Maison des Insectes.*voir les arrêts/});await button.click();await ready('Maison des Insectes');
 const nextCount=await page.locator('.trip-calls-stop').count();assert.ok(nextCount>0);assert.match(await page.locator('.trip-calls-stop').last().innerText(),/Terminus/);assert.match(await page.locator('.trip-calls-stop').last().locator('.trip-calls-time').innerText(),/\d\d:\d\d/);assert.ok((await page.locator('.trip-calls-time').allTextContents()).every(s=>!/(Arrivée|départ)/i.test(s)));assert.equal(await page.evaluate(()=>window.gpsCalls),1);
 const contrasts=await page.evaluate(()=>{const original=WenareThemes.current?.()||document.documentElement.dataset.wenareStyle;const result=[];const light=c=>{const rgb=c.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};for(const theme of WenareThemes.list){WenareThemes.select(theme.id);const d=getComputedStyle(document.querySelector('#tripCallsDialog')),h=getComputedStyle(document.querySelector('#tripCallsTitle')),bg=light(d.backgroundColor);result.push({theme:theme.id,title:(Math.max(light(h.color),bg)+.05)/(Math.min(light(h.color),bg)+.05),body:(Math.max(light(d.color),bg)+.05)/(Math.min(light(d.color),bg)+.05)});}WenareThemes.select(original);return result;});for(const c of contrasts){assert.ok(c.title>=4.5,JSON.stringify(c));assert.ok(c.body>=4.5,JSON.stringify(c));}
 const first=await page.locator('.trip-calls-origin').innerText();await page.locator('#tripCallsDeparture').click();const picker=page.locator('#tripCallsPicker');assert.equal(await picker.isVisible(),true);const entries=picker.locator('.trip-calls-option');const next=await entries.evaluateAll(rows=>rows.findIndex(row=>row.textContent.includes('Prochain départ')));assert.ok(next>=0&&next<=3);assert.ok(await entries.count()<=next+11);await entries.nth(next+1).click();await ready();assert.notEqual(await page.locator('.trip-calls-origin').innerText(),first);
 await page.clock.runFor(1100);assert.equal(await page.locator('#tripCallsDialog').isVisible(),true);assert.equal(await page.evaluate(()=>window.gpsCalls),1);
 await page.setViewportSize({width:320,height:700});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('#tripCallsDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await page.getByRole('button',{name:'Fermer',exact:true}).click();assert.equal(await page.locator('#tripCallsDialog').isVisible(),false);
 // Native dialog close dispatches its completion event asynchronously.
 await page.waitForFunction(()=>document.activeElement.classList.contains('trip-calls-trigger'),null,{timeout:5000,polling:50});
 assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('trip-calls-trigger')),true);
 await page.clock.runFor(1100);assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('trip-calls-trigger')),true);
 await page.getByRole('button',{name:/Bus 6501 vers Gare de Saint-Germain.*voir les arrêts/}).click();await ready('Gare de Saint-Germain');assert.match(await page.locator('.trip-calls-stop').last().innerText(),/Gare de Saint-Germain-en-Laye/);await page.keyboard.press('Escape');assert.equal(await page.locator('#tripCallsDialog').isVisible(),false);
 assert.deepEqual(errors,[]);console.log(name+' TRIP_CALLS_BROWSER_OK: two senses, next/following, terminal arrival, inline course, no GPS, focus, Escape, 320px');await context.close();
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
