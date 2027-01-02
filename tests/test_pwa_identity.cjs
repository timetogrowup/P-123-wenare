'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const brand=require('../brand-config.js'),shell=fs.readFileSync('sw.js','utf8').match(/const CACHE='([^']+)'/)[1];
const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8')),html=fs.readFileSync('index.html','utf8');
test('PWA v67: same installed identity, standalone, raster sizes and maskable launcher',()=>{
 assert.equal(manifest.name,brand.appName);assert.equal(manifest.short_name,brand.appName);
 assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.id,undefined);
 assert.equal(manifest.display,'standalone');
 assert.match(html,/<link rel="manifest" href="manifest.webmanifest">/);
 assert.match(html,/<link rel="icon" type="image\/svg\+xml" href="icon.svg\?v=66">/);
 assert.match(html,/<link rel="apple-touch-icon" href="vayaora-icon-192.png\?v=66">/);
 for(const [src,size,purpose] of [['vayaora-icon-192.png',192,'any'],['vayaora-icon-512.png',512,'any'],['vayaora-icon-maskable-512.png',512,'maskable']]){
  assert.deepEqual(manifest.icons.find(i=>i.src===src+'?v=66'),{src:src+'?v=66',sizes:size+'x'+size,type:'image/png',purpose});
  const b=fs.readFileSync(src);assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(b.readUInt32BE(16),size);assert.equal(b.readUInt32BE(20),size);
 }
});
test('command and launcher reproduce the approved figure and ring; no duplicated SVG ID',()=>{
 const source=html.match(/<span id="wenareLogoSignal">(<svg.*?<\/svg>)<\/span>/)[1];
 const glyph=JSON.parse(fs.readFileSync('teleportation-ui.js','utf8').match(/ const glyph=(.*);\n/)[1]);
 const icon=fs.readFileSync('icon.svg','utf8');
 for(const path of [...source.matchAll(/<path[^>]+d="([^"]+)"/g)].map(m=>m[1]).filter((v,i,a)=>a.indexOf(v)===i)){assert.ok(glyph.includes('d="'+path+'"'));assert.ok(icon.includes('d="'+path+'"'));}
 for(const attr of ['cx="100" cy="33" r="10"','cx="100" cy="109" rx="35" ry="9"','translate(0 -4)']){assert.ok(glyph.includes(attr));assert.ok(icon.includes(attr));}
 assert.match(glyph,/class="vayaora-command-mark"/);assert.match(glyph,/aria-hidden="true"/);assert.doesNotMatch(glyph,/\bid=|clip-path|wenare-logo-wave/);
 assert.doesNotMatch(icon,/M52 62l19/);
 assert.match(html,/teleportation-ui\.js\?v=64/);
});
function workerFixture({corrupt=false,windows=[]}={}){
 const handlers={},deleted=[],calls=[],store=new Map(),old=['wenare-shell-v63','mmi-shell-v61','wenare-shell-v66-'+brand.revision,shell,'wenare-timetable-v1','my-preferences'];let files,claimed=false,skipped=0,online=true;
 const scope='https://test.invalid/app/',makeURL=p=>new URL(p,scope).href;
 const self={location:{origin:'https://test.invalid'},registration:{scope},clients:{claim:async()=>{claimed=true;},matchAll:async()=>windows},skipWaiting:async()=>{skipped++;},addEventListener(n,h){handlers[n]=h;}};
 const cache={addAll:async requests=>{files=requests.map(r=>r.url);for(const r of requests){assert.equal(r.cache,'reload');const name=new URL(r.url).pathname.slice('/app/'.length)||'index.html';const b=fs.existsSync(name)?fs.readFileSync(name):Buffer.from('static:'+name);store.set(r.url,new Response(corrupt&&name==='index.html'?'corrupt':b));}},match:async r=>store.get(typeof r==='string'?makeURL(r):r.url)?.clone()};
 const caches={open:async n=>{assert.equal(n,shell);return cache;},keys:async()=>old,delete:async n=>{deleted.push(n);},match:async()=>undefined};
 const fetch=async r=>{calls.push(r.url);if(!online)throw Error('offline');return new Response('new:'+r.url);};
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{self,caches,URL,Request,Response,crypto:require('node:crypto').webcrypto,fetch});
 const run=(type,extra={})=>{let work;handlers[type]({...extra,waitUntil(p){work=p;}});return work;};
 async function get(path,mode='same-origin'){let response;handlers.fetch({request:{method:'GET',mode,url:makeURL(path)},respondWith(p){response=p;}});return response?await response:undefined;}
 return {run,get,makeURL,deleted,calls,get files(){return files},get claimed(){return claimed},get skipped(){return skipped},offline(){online=false;},online(){online=true;}};
}
test('V67 verifies shell bytes before activation and only removes superseded shell caches',async()=>{
 const f=workerFixture();await f.run('install');
 for(const a of ['./brand-config.js?v=65-'+brand.revision,'./manifest.webmanifest','./icon.svg','./icon.svg?v=64',...manifest.icons.map(i=>'./'+i.src)])assert.ok(f.files.includes(f.makeURL(a)),a);
 await f.run('activate');assert.deepEqual(f.deleted,['wenare-shell-v63','mmi-shell-v61','wenare-shell-v66-'+brand.revision]);assert.ok(f.claimed);
 assert.doesNotMatch(fs.readFileSync('sw.js','utf8'),/indexedDB|localStorage|Clear-Site-Data/);
 assert.match(fs.readFileSync('themes.js','utf8'),/key='wenare-theme'/);
 assert.match(fs.readFileSync('teleportation.js','utf8'),/key='wenare-teleportation-favorites-v1'/);
});
test('a corrupt deployment fails closed and deletes only the candidate shell',async()=>{
 const f=workerFixture({corrupt:true});await assert.rejects(f.run('install'),/Shell integrity: index.html/);
 assert.deepEqual(f.deleted,[shell]);assert.equal(f.claimed,false);assert.equal(f.skipped,0);
});
test('automatic activation accepts only one visible scoped window and defers multiple windows',async()=>{
 const messages=[],a={id:'a',url:'https://test.invalid/app/',visibilityState:'visible',postMessage:m=>messages.push(m.type)},b={id:'b',url:'https://test.invalid/app/other',visibilityState:'hidden'};
 const f=workerFixture({windows:[a,b]});
 await f.run('message',{source:a,data:{type:'WENARE_ACTIVATE_UPDATE'}});assert.deepEqual(messages,['WENARE_UPDATE_DEFER']);assert.equal(f.skipped,0);
 const one=workerFixture({windows:[a,{id:'x',url:'https://test.invalid/other',visibilityState:'visible'}]});
 await one.run('message',{source:a,data:{type:'OTHER'}});assert.equal(one.skipped,0);
 await one.run('message',{source:a,data:{type:'WENARE_ACTIVATE_UPDATE'}});assert.equal(one.skipped,1);
});
test('active shell serves coherent generation; external and data requests bypass it',async()=>{
 const f=workerFixture();await f.run('install');
 assert.equal(await (await f.get('./','navigate')).text(),html);
 assert.equal(await (await f.get('./manifest.webmanifest')).text(),'new:'+f.makeURL('./manifest.webmanifest'));
 f.offline();assert.equal(await (await f.get('./manifest.webmanifest')).text(),fs.readFileSync('manifest.webmanifest','utf8'));f.online();
 assert.equal(await (await f.get('./brand-config.js?v=65-'+brand.revision)).text(),fs.readFileSync('brand-config.js','utf8'));
 assert.equal(f.calls.length,2);
 assert.equal(await f.get('./distribution/mobility/index.json'),undefined);
 assert.equal(await f.get('https://api.invalid/'),undefined);
 assert.equal(await (await f.get('./other.json')).text(),'new:'+f.makeURL('./other.json'));
 assert.equal(f.calls.length,3);
});
