const assert=require('node:assert/strict');
module.exports=async function testMultiline(browser,name){
 const base=Date.parse('2026-12-23T06:16:00Z'),context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.clock.install({time:base});
 await page.addInitScript(base=>{
  const iso=t=>new Date(t).toISOString();
  const lines=[['one','6501','F22110'],['a','6502','FF6600'],['b','6510','AA0073'],['c','6503','2277CC'],['d','6504','00AA55'],['e','6505','CCAA00'],['same','6510','006644']].map(([route_id,route_short_name,route_color])=>({route_id,route_short_name,route_color,route_text_color:'FFFFFF',mode:'bus'}));
  const stops=[{stop_id:'s1',stop_name:'Monoligne fixture',parent_station:'p1',stop_lat:48.85,stop_lon:2.35},{stop_id:'s2',stop_name:'Multiligne fixture',parent_station:'p2',stop_lat:48.8505,stop_lon:2.35},...['A','B'].map((n,i)=>({stop_id:'term'+i,stop_name:'Terminus '+n,parent_station:'term'+i,stop_lat:48.86,stop_lon:2.36}))];
  const stations=[{id:'p1',name:'Monoligne fixture',lat:48.85,lon:2.35,stop_point_ids:['s1']},{id:'p2',name:'Multiligne fixture',lat:48.8505,lon:2.35,stop_point_ids:['s2']}];
  const catalogueServices=[['s1','one','term0'],['s1','one','term1'],...lines.slice(1).map(l=>['s2',l.route_id,'term0']),['s2','b','term1']];
  const data={service_date:'2026-12-23',stops,lines,stations,patterns:[],catalogueServices};
  function intercept(key,replacement){let current;Object.defineProperty(window,key,{configurable:true,get:()=>current,set:v=>{current=v;Object.assign(v,replacement)}});}
  const manifest={sha256:'fixture-network',counts:{stations:2,lines:lines.length},referenceDate:'2026-12-23'};
  intercept('MMIReference',{update:async()=>({data,manifest}),read:async()=>({data,manifest})});
  intercept('WenareMobility',{load:async()=>({data:{...data,stations:[],patterns:[],catalogueServices:[]},manifest:{catalogueVersion:3,qa:{modeLines:{}},networkSha256:'fixture-extra'}})});
  intercept('WenareOpportunities',{load:async()=>({manifest:{collectedAt:iso(base),validUntilUtc:iso(base+86400000),sources:{}},items:{},errors:{}})});
  window.multilineFixtureDrop=false;
  intercept('WenareTimetable',{projectionVersion:1,loadMany:async queries=>queries.map(query=>{
   const event={...query,id:'first-'+query.key,lineId:query.lineId,stopId:query.stopId,directionId:query.directionId,serviceDate:'2026-12-23',tripRef:'0123456789abcdef',stopSequence:8,gtfsDirectionId:query.directionId==='term1'?'1':'0',scheduledTimeUtc:iso(base+10*60000),quality:'timetable',status:'scheduled',destinationName:'Terminus '+(query.directionId==='term1'?'B':'A')};
   const following={...event,id:'next-'+query.key,tripRef:'fedcba9876543210',scheduledTimeUtc:iso(base+18*60000)};
   const departures=window.multilineFixtureDrop&&query.lineId==='b'?[]:[event,following];
   return {query,response:{schemaVersion:1,query,serverTimeUtc:iso(Date.now()),generationId:'fixture-generation',validUntilUtc:iso(base+86400000),departures,tripChoices:[],neighbours:()=>[null,event,following],resolveVisit:()=>null,clockSource:'server'}};
  })});
  navigator.geolocation.getCurrentPosition=ok=>ok({timestamp:Date.now(),coords:{latitude:48.85,longitude:2.35,accuracy:10}});
 },base);
 await page.route('**/departures-config.json',r=>r.fulfill({json:{schemaVersion:1,apiBase:null,realtime:{enabled:false,apiVersion:2}}}));
 await page.route('**/distribution/**',r=>r.abort());
 await page.goto('http://127.0.0.1:8765/');
 const mono=page.locator('.departure-place').filter({has:page.getByRole('heading',{name:'Monoligne fixture',exact:true})});
 const multi=page.locator('.departure-place').filter({has:page.getByRole('heading',{name:'Multiligne fixture',exact:true})});
 const badges=multi.locator('.multi-line-trigger');
 await badges.first().waitFor();
 await page.waitForFunction(()=>document.querySelector('#nearbyOverviewStatus').textContent.includes('sens de départ sont regroupés'));
 assert.equal(await mono.locator('.line-senses-row').count(),1);
 assert.equal(await mono.locator('.multi-line-trigger').count(),0);
 assert.equal(await mono.locator('.sense-cell:not(.sense-empty)').count(),2);
 assert.equal(await badges.count(),6);
 assert.equal(await multi.locator('.place-summary .passage-chip,.summary-extra').count(),0);
 assert.equal(await multi.locator('.place-detail').isVisible(),false);
 const initial=await badges.evaluateAll(nodes=>nodes.map(n=>n.dataset.lineId));
 assert.equal(new Set(initial).size,6);
 assert.equal(await badges.filter({hasText:'6510'}).count(),2,'homonymes restent distincts');
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});
  const geom=await badges.evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect(),c=n.closest('.place-summary').getBoundingClientRect();return b.height>=44&&b.left>=c.left&&b.right<=c.right;}));
  assert.ok(geom.every(Boolean),'badges lisibles dans le cadre à '+width+'px');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'pas de débordement');
 }
 await page.setViewportSize({width:320,height:844});
 assert.ok(await badges.evaluateAll(nodes=>new Set(nodes.map(n=>Math.round(n.getBoundingClientRect().top))).size>1),'retour à la ligne');
 const choose=multi.locator('.multi-line-trigger[data-line-id="b"]');
 await choose.click();
 assert.equal(await multi.locator('.place-detail').isVisible(),true);
 assert.equal(await multi.locator('.line-senses-row').first().getAttribute('data-line-id'),'b');
 const detail=multi.locator('.all-departures li');
 assert.deepEqual((await detail.evaluateAll(nodes=>nodes.map(n=>n.dataset.lineId))).slice(0,2),['b','b']);
 assert.equal(await detail.count(),7);
 assert.equal(await multi.locator('.trip-calls-trigger').count(),7);
 await page.clock.runFor(1100);
 assert.equal(await detail.first().getAttribute('data-line-id'),'b');
 await multi.locator('.place-toggle').press('Enter');
 assert.deepEqual(await badges.evaluateAll(nodes=>nodes.map(n=>n.dataset.lineId)),initial);
 await multi.locator('.multi-line-trigger[data-line-id="e"]').press('Enter');
 assert.equal(await detail.first().getAttribute('data-line-id'),'e');
 await multi.locator('.place-toggle').press('Enter');
 await multi.locator('.place-toggle').press('Enter');
 assert.equal(await multi.locator('.line-senses-row').first().getAttribute('data-line-id'),initial[0]);
 await multi.locator('.place-toggle').press('Enter');
 await multi.locator('.multi-line-trigger[data-line-id="b"]').click();
 await page.evaluate(()=>{window.multilineFixtureDrop=true;WenareOverview.refreshDepartures();});
 await page.waitForFunction(()=>[...document.querySelectorAll('.all-departures li')].every(n=>n.dataset.lineId!=='b'));
 assert.equal(await detail.count(),5);
 assert.equal(await multi.locator('.line-senses-row').first().getAttribute('data-line-id'),initial[0]);
 assert.deepEqual(errors,[]);
 console.log(name+' MULTILINE_OK: mono deux sens, six badges dont homonymes, wrap, choix tactile/clavier, ordre, actualisation et disparition');
 }finally{await context.close();}
};
