const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),core=require('../departures.js'),nearby=require('../nearby.js'),mobility=require('../mobility.js');
(async()=>{const name=process.env.MMI_BROWSER||'chromium',browser=await ({chromium,webkit}[name]).launch({headless:true,...(process.env.MMI_EXECUTABLE?{executablePath:process.env.MMI_EXECUTABLE}:{})});
try{
 // Exercise transport rendering within the real fixture window; this is not a live freshness check.
 const manifests=['timetable','mobility'].map(name=>JSON.parse(fs.readFileSync('distribution/'+name+'/manifest.json'))),start=Math.max(...manifests.map(m=>Date.parse(m.validFromUtc))),end=Math.min(...manifests.map(m=>Date.parse(m.validUntilUtc)));
 assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&end>start,'Transport fixtures must share a valid window');
 const now=Math.min(start+12*3600000,end-60000),metro=core.catalogue(JSON.parse(fs.readFileSync('distribution/network.json'))),index=mobility.unpack(JSON.parse(fs.readFileSync('distribution/mobility/index.json'))),extra=core.catalogue(index),all=nearby.mergePlaces([metro,extra]),stops=new Map([...JSON.parse(fs.readFileSync('distribution/network.json')).stops,...index.stops].map(s=>[s.stop_id,s])),packages=new Map();
 function expected(point,radius){const candidates=core.nearby(all,point,all.length).filter(p=>p.distance<=radius),byPlace=new Map();for(const place of candidates){const groups=new Map();for(const service of place.services){const file='distribution/'+(service.mode==='metro'?'timetable':'mobility')+'/'+service.lineId.replace(':','-')+'.json';if(!packages.has(file))packages.set(file,JSON.parse(fs.readFileSync(file)));for(const row of packages.get(file).groups[service.key]||[]){if(row[0]*1000<=now||row[0]*1000-now>3600000)continue;const payload=packages.get(file);assert.equal(payload.directionVersion,1,'GTFS directions must be generated');assert.ok(Object.hasOwn(payload.tripDirections,row[2]));const direction=payload.tripDirections[row[2]],id=JSON.stringify([service.lineId,direction,direction===null?service.directionId:null]);if(!groups.has(id))groups.set(id,{lineId:service.lineId,mode:service.mode,gtfsDirectionId:direction,nextPlaceId:direction??'unknown',nextName:service.destinationName,nextTime:Infinity,events:[]});if(row[0]<groups.get(id).nextTime){groups.get(id).nextName=service.destinationName;groups.get(id).nextTime=row[0];}groups.get(id).events.push(row);}}byPlace.set(place.id,[...groups.values()]);}const owned=new Set(),ids=new Set(),primary=[],rail=[];for(const place of candidates){const groups=byPlace.get(place.id).filter(g=>!owned.has(g.lineId));if(!groups.length)continue;groups.forEach(g=>owned.add(g.lineId));ids.add(place.id);primary.push({place,groups});if(primary.length===3)break;}for(const place of candidates){if(ids.has(place.id))continue;const groups=byPlace.get(place.id).filter(g=>nearby.isRail(g.mode)&&!owned.has(g.lineId));if(!groups.length)continue;groups.forEach(g=>owned.add(g.lineId));rail.push({place,groups});if(rail.length===3)break;}return {primary,rail};}

 const point=extra.find(s=>s.name==='Reine Blanche'&&s.services.some(v=>v.mode==='bus'))||extra.find(s=>s.name==='Poissy'&&s.services.some(v=>v.mode==='rer'))||metro[0];let auto=3000;for(const radius of nearby.RADII)if(expected(point,radius).primary.length){auto=radius;break;}
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[],requests=[];page.setDefaultTimeout(45000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
 await page.clock.install({time:now});await page.route('**/distribution/**',async route=>{const url=new URL(route.request().url()),path=decodeURIComponent(url.pathname.slice(url.pathname.indexOf('/distribution/')+1));await route.fulfill({status:200,body:fs.readFileSync(path),headers:{'Content-Type':'application/json','Date':new Date(now).toUTCString()}});});
 await page.addInitScript(point=>{navigator.geolocation.getCurrentPosition=ok=>{window.autoGpsRequests=(window.autoGpsRequests||0)+1;ok({timestamp:Date.now(),coords:{latitude:point.lat,longitude:point.lon,accuracy:20,speed:0}})}},point);
 const done=()=>page.waitForFunction(()=>{const t=document.querySelector('#nearbyOverviewStatus').textContent;return t.includes('sens de départ sont regroupés')||t.includes('Aucun départ dans les 60 minutes dans ce rayon')||t.includes('Départs vérifiés uniquement');});
 await page.goto('http://127.0.0.1:8765/');await done();assert.equal(await page.locator('[data-radius="'+auto+'"]').getAttribute('aria-pressed'),'true');
 async function check(radius){
  const want=expected(point,radius),owned=new Set(),pointIds=new Set();
  for(const [container,rowsWanted] of [['#nearbyCards',want.primary],['#railCards',want.rail]]){
   assert.deepEqual(await page.locator(container+' .place-heading h2').allTextContents(),rowsWanted.map(x=>x.place.name));
   const cards=await page.locator(container+' .departure-place').all();
   for(let i=0;i<cards.length;i++){
    const {place,groups}=rowsWanted[i];assert.ok(!pointIds.has(place.id),'Point repeated across sections');pointIds.add(place.id);
    const card=cards[i],lineGroups=new Map();for(const g of groups){if(!lineGroups.has(g.lineId))lineGroups.set(g.lineId,[]);lineGroups.get(g.lineId).push(g);}
    for(const id of lineGroups.keys()){assert.ok(!owned.has(id),'Line repeated across departure points: '+id);owned.add(id);}
    const compact=lineGroups.size>1,rows=card.locator('.direction-group'),badges=card.locator('.multi-line-trigger'),toggle=card.locator('.place-toggle');
    assert.equal(await toggle.count(),compact?1:0);assert.equal(await badges.count(),compact?lineGroups.size:0);
    let wantedId=null;
    if(compact){
     assert.deepEqual((await badges.evaluateAll(nodes=>nodes.map(n=>n.dataset.lineId))).sort(),[...lineGroups.keys()].sort());
     assert.equal(await card.locator('.place-summary .passage-chip,.summary-extra').count(),0);
     assert.equal(await rows.count(),0);assert.ok((await badges.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height))).every(h=>h>=44));
     wantedId=await badges.last().getAttribute('data-line-id');await badges.last().click();
    }
    assert.equal(await card.locator('.place-detail').isVisible(),true);assert.equal(await rows.count(),groups.length);
    const actual=await rows.evaluateAll(nodes=>nodes.map(n=>({lineId:n.dataset.lineId,dir:n.querySelector('.direction-name').dataset.gtfsDirectionId,name:n.querySelector('.direction-name').title})));
    const expected=groups.map(g=>({lineId:g.lineId,dir:g.gtfsDirectionId??'unknown',name:g.nextName}));
    const sorted=xs=>xs.map(x=>JSON.stringify(x)).sort();assert.deepEqual(sorted(actual),sorted(expected));
    if(compact)assert.ok(actual.slice(0,lineGroups.get(wantedId).length).every(g=>g.lineId===wantedId));
    assert.equal(await card.locator('.trip-calls-trigger').count(),groups.length);
    assert.ok((await card.locator('.trip-calls-trigger').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height))).every(h=>h>=44));
    for(const time of await card.locator('.direction-following').allTextContents())assert.match(time,/^ \(.*′\)$/,'Following time must be parenthesized');
    assert.equal(await card.locator('.direction-times > .passage-chip').count(),groups.length);
    for(const text of await card.locator('.passage-chip').allTextContents()){const m=text.match(/^(\d+)′$/);if(m)assert.ok(Number(m[1])<=60);}
    for(const r of await card.locator('.passage-chip').all())assert.equal(await r.evaluate(n=>{const b=n.getBoundingClientRect(),card=n.closest('.place-summary').getBoundingClientRect();return b.width===56&&b.height===24&&b.top>=card.top&&b.bottom<=card.bottom&&b.left>=card.left&&b.right<=card.right;}),true,'Fixed rectangle stays inside its summary');
    if(compact){await toggle.press('Enter');assert.equal(await card.locator('.place-detail').isVisible(),false);assert.equal(await badges.count(),lineGroups.size);}
    else assert.equal(await card.locator('.place-chevron,.summary-more').count(),0);
    if(container==='#railCards')assert.ok(groups.every(g=>nearby.isRail(g.mode)));
   }
  }
  assert.equal(await page.locator('#railOverview').isVisible(),want.rail.length>0);return want;
 }

 await check(auto);for(const radius of [3000,250,500,1000]){await page.click('[data-radius="'+radius+'"]');await done();await check(radius);}assert.equal(await page.evaluate(()=>window.autoGpsRequests),1,'Radius changes must reuse GPS');
 assert.equal(await page.locator('[data-view]').filter({hasText:'Équilibré'}).count(),0);assert.ok((await page.locator('.departure-place').evaluateAll(rows=>rows.map(r=>r.dataset.view))).every(v=>v==='directions'));
 if(await page.locator('.place-toggle').count()){const toggle=page.locator('.place-toggle').first();const card=page.locator('.departure-place').filter({has:toggle});await toggle.press('Enter');assert.equal(await toggle.getAttribute('aria-expanded'),'true');await page.clock.runFor(1100);assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('place-toggle')),true);await toggle.press('Enter');}
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 await page.reload();await done();assert.equal(await page.locator('[data-radius="'+auto+'"]').getAttribute('aria-pressed'),'true');assert.deepEqual(errors,[]);assert.equal(await page.locator('#nearbyPause, #nearbyRestart').count(),0);await context.close();
 const denied=await browser.newContext(),d=await denied.newPage();await d.addInitScript(()=>{navigator.geolocation.getCurrentPosition=(_ok,fail)=>fail({code:1})});await d.goto('http://127.0.0.1:8765/');await d.waitForFunction(()=>document.querySelector('#nearbyOverviewStatus').textContent.includes('Autorisez'));assert.equal(await d.locator('#manualOptions').count(),0);assert.equal(await d.locator('#nearbyRestart, #nearbyPause').count(),0);assert.equal(await d.locator('.departure-place').count(),0);await denied.close();
 const far=await browser.newContext(),f=await far.newPage();await f.addInitScript(()=>{navigator.geolocation.getCurrentPosition=ok=>ok({timestamp:Date.now(),coords:{latitude:0,longitude:0,accuracy:10,speed:0}})});await f.goto('http://127.0.0.1:8765/');await f.waitForFunction(()=>document.querySelector('#nearbyOverviewStatus').textContent.includes('Aucun arrêt couvert dans ce rayon'));assert.equal(await f.locator('.departure-place').count(),0);assert.equal(await f.locator('[data-radius="3000"]').getAttribute('aria-pressed'),'true');await far.close();
 const late=await browser.newContext(),l=await late.newPage();await l.addInitScript(()=>{navigator.geolocation.getCurrentPosition=ok=>{window.lateGps=ok}});await l.goto('http://127.0.0.1:8765/');await l.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await l.evaluate(point=>window.lateGps({timestamp:Date.now(),coords:{latitude:point.lat,longitude:point.lon,accuracy:20,speed:0}}),point);assert.equal(await l.locator('.departure-place').count(),0);await late.close();
 console.log(name+' AUTO_NEARBY_OK: useful-radius auto/manual, exact 60-minute window, nearest useful line owner, replacement of empty points, actual GTFS 0/1 directions and next train termini with parenthesized following departures and rail supplement without duplicates, Directions only/details, no extra GPS, denied/far/late GPS, responsive');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
