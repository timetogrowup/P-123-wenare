const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {fixture,defense}=require('./test_teleportation_browser.cjs');
const browserName=process.env.MMI_BROWSER||'chromium';
const config={serviceWorkers:'block',reducedMotion:'no-preference'};
async function testOpening(browser,viewport){
 const context=await browser.newContext({...config,viewport});
 try{
  await context.addInitScript(()=>{
   window.logoFrames=[];
   function measure(){
    const overlay=document.querySelector('#wenareOpening');
    if(overlay){
     const large=overlay.querySelector('.wenare-opening-mark'),small=document.querySelector('#wenareLogoSignal .wenare-mark');
     const a=large.getScreenCTM(),b=small.getScreenCTM();
     if(a&&b)logoFrames.push({phase:overlay.dataset.phase,scale:a.a,dx:a.e-b.e,dy:a.f-b.f,ratio:a.a/b.a,
       person:Number(large.querySelector('.wenare-logo-person').getAttribute('opacity')),
       reveal:Number(large.querySelector('#wenare-opening-reveal rect').getAttribute('y'))});
    }
    if(!document.querySelector('#wenareHeader')||overlay||!document.querySelector('#wenareHeader').dataset.logoOpened)requestAnimationFrame(measure);
   }
   requestAnimationFrame(measure);
  });
  const {page,errors}=await fixture(context,false,{},false,true);
  await page.clock.runFor(6000);
  const frames=await page.evaluate(()=>logoFrames);
  const opening=frames.filter(f=>f.phase==='materialization'),docking=frames.filter(f=>f.phase==='docking');
  assert.ok(opening.length>10,'materialization frames '+opening.length);
  assert.ok(opening.some(f=>f.person>0&&f.person<1),'progressive person opacity');
  assert.ok(opening.some(f=>f.reveal>0&&f.reveal<116),'progressive reveal');
  assert.ok(docking.length>10,'docking frames '+docking.length);
  const first=docking[0],last=docking.at(-1);
  assert.ok(first.ratio>2);
  assert.ok(Math.abs(last.dx)<2&&Math.abs(last.dy)<2&&Math.abs(last.ratio-1)<.05,JSON.stringify(last));
  for(let i=1;i<docking.length;i++)assert.ok(docking[i].scale<=docking[i-1].scale+.001,'monotonic scale');
  assert.equal(await page.locator('#wenareOpening').count(),0);
  assert.equal(await page.locator('#wenareLogoSignal .wenare-mark').evaluate(e=>getComputedStyle(e).visibility),'visible');
  assert.equal(await page.locator('#wenareLogoSignal .wenare-logo-person').evaluate(e=>getComputedStyle(e).animationName),'none');
  assert.equal(await page.evaluate(()=>WenareLogoMotion.start(window)),false);
  assert.equal(await page.locator('#wenareOpening').count(),0);
  await page.evaluate(d=>WenareTeleportationUI.explore({...d,label:'La Défense'}),defense);
  assert.equal(await page.locator('#wenareLogoSignal .wenare-logo-person').evaluate(e=>getComputedStyle(e).animationName),'wenare-logo-person');
  assert.deepEqual(errors,[]);
  console.log(browserName+' '+viewport.width+'×'+viewport.height+': '+opening.length+' reveal frames, '+docking.length+' docking frames; final error '+last.dx.toFixed(2)+', '+last.dy.toFixed(2)+' px; ratio '+last.ratio.toFixed(4));
 }finally{await context.close();}
}
(async()=>{
 const options={headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})};
 const browser=await ({chromium,webkit}[browserName]).launch(options);
 try{
  for(const viewport of [{width:390,height:844},{width:320,height:640},{width:844,height:390}])await testOpening(browser,viewport);
  for(const reason of ['reduced','skip','hidden','pagehide']){
   const context=await browser.newContext({...config,...(reason==='reduced'?{reducedMotion:'reduce'}:{})});
   try{
    const {page,errors}=await fixture(context,false,{},false,true);
    if(reason==='skip')await page.locator('.wenare-opening-skip').click();
    if(reason==='hidden')await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;});
    if(reason==='pagehide')await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));});
    assert.equal(await page.locator('#wenareOpening').count(),0,reason);
    assert.equal(await page.locator('#wenareLogoSignal .wenare-mark').evaluate(e=>getComputedStyle(e).visibility),'visible',reason);
    assert.equal(await page.evaluate(()=>WenareLogoMotion.start(window)),false,reason);
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
  console.log(browserName+' LOGO_BROWSER_OK: continuous materialization/docking, 3 viewports, stationary/animated mark, reduced motion, skip, hidden, pagehide and no replay.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
