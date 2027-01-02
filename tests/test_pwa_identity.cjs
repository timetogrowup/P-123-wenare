'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const brand=require('../brand-config.js'),shell='wenare-shell-v66-'+brand.revision;
const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8')),html=fs.readFileSync('index.html','utf8');
test('PWA v66: same installed identity, standalone, raster sizes and maskable launcher',()=>{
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
test('v66 only removes superseded shell caches; new icons available offline; existing data untouched',async()=>{
 const handlers={},deleted=[],old=['wenare-shell-v63','mmi-shell-v61','wenare-shell-v64','wenare-shell-v65-'+brand.revision,shell,'wenare-timetable-v1','my-preferences'];let files,cache,claimed=false,work;
 const self={location:{origin:'https://test.invalid'},registration:{scope:'https://test.invalid/app/'},clients:{claim:async()=>{claimed=true;}},addEventListener(n,h){handlers[n]=h;}};
 const caches={open:async n=>{cache=n;return {addAll:async f=>{files=f;}}},keys:async()=>old,delete:async n=>{deleted.push(n);}};
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{self,caches,URL});
 handlers.install({waitUntil(p){work=p;}});await work;assert.equal(cache,shell);
 for(const a of ['./brand-config.js?v=65-'+brand.revision,'./manifest.webmanifest','./icon.svg','./icon.svg?v=64',...manifest.icons.map(i=>'./'+i.src)])assert.ok(files.includes(a),a);
 handlers.activate({waitUntil(p){work=p;}});await work;assert.deepEqual(deleted,['wenare-shell-v63','mmi-shell-v61','wenare-shell-v64','wenare-shell-v65-'+brand.revision]);assert.equal(claimed,true);
 assert.doesNotMatch(fs.readFileSync('sw.js','utf8'),/indexedDB|localStorage|Clear-Site-Data/);
 assert.match(fs.readFileSync('themes.js','utf8'),/key='wenare-theme'/);
 assert.match(fs.readFileSync('teleportation.js','utf8'),/key='wenare-teleportation-favorites-v1'/);
});
test('active shell serves the coherent generation; external and data requests bypass it',async()=>{
 const handlers={},calls=[],store=new Map;
 const self={location:{origin:'https://test.invalid'},registration:{scope:'https://test.invalid/app/'},clients:{claim:async()=>{}},addEventListener(n,h){handlers[n]=h;}};
 const makeURL=p=>new URL(p,self.registration.scope).href;
 const cache={addAll:async paths=>paths.forEach(p=>store.set(makeURL(p),'old:'+p)),match:async r=>store.get(typeof r==='string'?makeURL(r):r.url)};
 const caches={open:async n=>{assert.equal(n,shell);return cache;},keys:async()=>[shell],match:async()=>undefined};
 let online=true;const fetch=async r=>{calls.push(r.url);if(!online)throw Error('offline');return new Response('new:'+r.url);};
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{self,caches,URL,fetch,Response});
 let work;handlers.install({waitUntil(p){work=p;}});await work;
 async function get(path,mode='same-origin'){let response;handlers.fetch({request:{method:'GET',mode,url:makeURL(path)},respondWith(p){response=p;}});return response?await response:undefined;}
 assert.equal(await get('./','navigate'),'old:./');
 assert.equal(await (await get('./manifest.webmanifest')).text(),'new:'+makeURL('./manifest.webmanifest'));
 online=false;assert.equal(await get('./manifest.webmanifest'),'old:./manifest.webmanifest');online=true;
 assert.equal(await get('./brand-config.js?v=65-'+brand.revision),'old:./brand-config.js?v=65-'+brand.revision);
 assert.equal(calls.length,2);
 assert.equal(await get('./distribution/mobility/index.json'),undefined);
 assert.equal(await get('https://api.invalid/'),undefined);
 assert.equal(await (await get('./other.json')).text(),'new:'+makeURL('./other.json'));
 assert.equal(calls.length,3);
});
