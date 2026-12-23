const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {fixture,origin,defense}=require('./test_teleportation_browser.cjs');
const name=process.env.MMI_BROWSER||'chromium';
(async()=>{
 const browser=await ({chromium,webkit}[name]).launch({headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})});
 try{
  const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const {page,errors}=await fixture(c,false,{},true);page.setDefaultTimeout(10000);
  const calls=()=>page.evaluate(()=>gpsRequests.length);
  const emit=(index,point,accuracy,speed)=>page.evaluate(({index,point,accuracy,speed})=>gpsRequests[index].success({timestamp:Date.now(),coords:{latitude:point.lat,longitude:point.lon,accuracy,speed}}),{index,point,accuracy,speed});
  await page.waitForFunction(()=>gpsRequests.length===1);
  assert.deepEqual(await page.evaluate(()=>gpsRequests[0].options),{enableHighAccuracy:false,timeout:2000,maximumAge:30000});
  await emit(0,origin,160,null);
  await page.waitForFunction(()=>gpsRequests.length===2);
  assert.equal(await page.evaluate(()=>gpsRequests[1].options.enableHighAccuracy),true);
  await page.getByRole('heading',{name:'Poissy',exact:true}).waitFor();
  assert.match(await page.locator('#wenareSituation').innerText(),/Position approximative/);
  const initialRequests=await page.evaluate(()=>fixture.requests.length);
  await emit(1,defense,10,50/3.6);
  await page.getByRole('heading',{name:'La Défense',exact:true}).waitFor();
  assert.doesNotMatch(await page.locator('#wenareSituation').innerText(),/Position approximative/);
  // 50 km/h -> next sample after 2 seconds, even if a transport data scan took place.
  await page.clock.runFor(2100);await page.waitForFunction(()=>gpsRequests.length>=3);
  assert.equal(await calls(),3);
  const before=await page.evaluate(()=>fixture.requests.length);assert.ok(before>=initialRequests);
  await emit(2,defense,10,50/3.6);
  await page.clock.runFor(2100);await page.waitForFunction(()=>gpsRequests.length===4);
  assert.equal(await page.evaluate(()=>fixture.requests.length),before,'Identical fix must not fetch passages');
  // A pending sample is invalidated on spatial teleportation.
  await page.evaluate(origin=>WenareTeleportationUI.explore({...origin,label:'Poissy'}),origin);
  await emit(3,defense,10,10);
  await page.clock.runFor(5000);assert.equal(await calls(),4);
  assert.match(await page.locator('#wenareSituation').innerText(),/Je me projette.*Poissy/);
  await page.locator('#returnToPosition').click();
  await page.waitForFunction(()=>gpsRequests.length===5);
  assert.equal(await page.evaluate(()=>gpsRequests[4].options.maximumAge),0);
  await emit(4,origin,10,0);
  await page.getByRole('heading',{name:'Poissy',exact:true}).waitFor();
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
  await page.clock.runFor(35000);assert.equal(await calls(),5,'No background acquisition');
  assert.deepEqual(errors,[]);
  await c.close();
  const d=await browser.newContext({serviceWorkers:'block'}),f=await fixture(d,false,{},true);
  await f.page.waitForFunction(()=>gpsRequests.length===1);
  await f.page.evaluate(()=>gpsRequests[0].error({code:3}));
  await f.page.waitForFunction(()=>gpsRequests.length===2);
  assert.equal(await f.page.evaluate(()=>gpsRequests[1].options.enableHighAccuracy),true);
  await f.page.evaluate(()=>gpsRequests[1].error({code:1}));
  await f.page.waitForFunction(()=>document.querySelector('#nearbyOverviewStatus').textContent.includes('Autorisez'));
  await f.page.clock.runFor(35000);assert.equal(await f.page.evaluate(()=>gpsRequests.length),2,'Permission denial must stop retries');
  assert.deepEqual(f.errors,[]);await d.close();
  console.log(name+' GPS_ADAPTIVE_OK: fast fix displayed before refinement, movement, 2 s cadence, no identical-fix requests, teleportation, return, background, timeout and denial');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
