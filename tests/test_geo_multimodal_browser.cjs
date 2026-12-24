const {chromium,webkit}=require('playwright');const assert=require('node:assert/strict');const zlib=require('node:zlib');const crypto=require('node:crypto');const path=require('node:path');
(async()=>{
 const browser=await (process.env.MMI_BROWSER==='webkit'?webkit:chromium).launch({headless:true});
 try {
 const page=await browser.newPage();const now=new Date('2026-12-24T12:00:00Z'),source='a'.repeat(64),cell='46_976';
 const seg=['S','B','0','bus','12',0,2310000,48810000,2330000,48810000];
 const tile=Buffer.from(JSON.stringify({schemaVersion:1,sourceSha256:source,cell,segments:[seg]}));
 const zip=zlib.gzipSync(tile),hash=crypto.createHash('sha256').update(zip).digest('hex'),file=cell+'-'+hash.slice(0,16)+'.bin';
 const manifest={schemaVersion:1,serviceDate:'2026-12-24',sourceSha256:source,cellDegrees:.05,totalCompressedBytes:zip.length,tiles:{[cell]:{file,bytes:zip.length,decodedBytes:tile.length,sha256:hash}}};
 let requests=0;
 await page.route('http://127.0.0.1:8765/geo-fixture',route=>route.fulfill({contentType:'text/html',body:'<button id="geoMultimodalToggle" aria-pressed="false">Estimer</button><small id="geoMultimodalStatus"></small>'}));
 await page.route('**/distribution/geo-multimodal/**',r=>{requests++;return r.fulfill(r.request().url().endsWith('manifest.json')?{json:manifest}:{contentType:'application/octet-stream',body:zip});});
 await page.goto('http://127.0.0.1:8765/geo-fixture');
 await page.clock.install({time:now});await page.evaluate(()=>window.WenareTeleportationUI={read:()=>({mode:'gps',at:null})});
 await page.addScriptTag({path:path.resolve(__dirname,'../geo-multimodal.js')});
 const send=async i=>{await page.evaluate(i=>window.dispatchEvent(new CustomEvent('wenare:physical-position',{detail:{status:'ready',approximate:false,position:{lon:2.311+i*.00065,lat:48.8101,accuracy:12,timestamp:Date.now()}}})),i);};
 await send(0);assert.equal(requests,0);
 await page.locator('#geoMultimodalToggle').click();
 await send(0);await page.waitForFunction(()=>document.querySelector('#geoMultimodalStatus').textContent.includes('GPS conservé'));
 for(let i=1;i<=4;i++){await page.clock.fastForward(4000);await send(i);await page.waitForTimeout(70);}
 await page.waitForFunction(()=>document.querySelector('#geoMultimodalStatus').textContent.includes('Hypothèse : ligne 12'));
 assert.equal(requests,2);await page.evaluate(()=>window.dispatchEvent(new Event('wenare:teleportation')));
 assert.equal(await page.locator('#geoMultimodalToggle').getAttribute('aria-pressed'),'false');
 assert.equal(await page.locator('#geoMultimodalStatus').textContent(),'');
 await send(5);assert.equal(requests,2);
 console.log('GEO002_BROWSER_OK',process.env.MMI_BROWSER||'chromium');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
