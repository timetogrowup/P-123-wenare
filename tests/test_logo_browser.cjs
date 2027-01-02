const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {fixture,defense}=require('./test_teleportation_browser.cjs');
const browserName=process.env.MMI_BROWSER||'chromium';
const brand=require('../brand-config.js');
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
     const signature=large.querySelector('.wenare-opening-word');
     const lines=[...signature.querySelectorAll('text')];
     const opacity=Number(signature.getAttribute('opacity'));
     let layout=null;
     if(overlay.dataset.phase==='materialization'&&opacity>.98){
      const skip=overlay.querySelector('.wenare-opening-skip').getBoundingClientRect();
      const bounds=lines.map(t=>t.getBoundingClientRect());
      const pin=large.querySelector('.wenare-logo-body').getBoundingClientRect();
      layout={labels:lines.map(t=>t.textContent),fonts:lines.map(t=>Number(t.getAttribute('font-size'))),
       fits:bounds.every(b=>b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1&&b.bottom<=skip.top-2),
       separate:pin.bottom<=bounds[0].top&&bounds.every((b,i)=>!i||bounds[i-1].bottom<=b.top),
       centers:bounds.map(b=>b.x+b.width/2)};
     }
     if(a&&b)logoFrames.push({phase:overlay.dataset.phase,scale:a.a,dx:a.e-b.e,dy:a.f-b.f,ratio:a.a/b.a,
       person:Number(large.querySelector('.wenare-logo-person').getAttribute('opacity')),
       reveal:Number(large.querySelector('#wenare-opening-reveal rect').getAttribute('y')),opacity,layout});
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
  const layouts=opening.filter(f=>f.layout).map(f=>f.layout);
  assert.ok(layouts.length>0,'complete signature visible before docking');
  for(const a of layouts){
   assert.deepEqual(a.labels,[brand.editionCity,'by',brand.appName]);
   assert.ok(a.fonts.every(n=>n>=12));
   if(brand.editionCity.length<=6&&brand.appName.length<=6)assert.ok(a.fonts[0]>a.fonts[2]&&a.fonts[2]>a.fonts[1]);
   assert.ok(a.fits&&a.separate,JSON.stringify(a));
   assert.ok(Math.max(...a.centers)-Math.min(...a.centers)<3,JSON.stringify(a));
  }
  assert.ok(docking.some(f=>f.opacity>0&&f.opacity<1),'signature fades together');
  assert.ok(docking.at(-1).opacity<.01);
  assert.equal(await page.title(),brand.appName);
  assert.equal(await page.locator('#wenareNameSignal').innerText(),brand.appName);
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
  console.log(browserName+' LOGO_BROWSER_OK: continuous materialization/docking, 3 viewports, configured signature and branding, stationary/animated mark, reduced motion, skip, hidden, pagehide and no replay.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
