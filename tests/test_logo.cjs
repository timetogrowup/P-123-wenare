const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const L=require('../wenare-logo.js'),brand=require('../brand-config.js');
const htmlName=brand.appName.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;');
function close(a,b,msg){assert.ok(Math.abs(a-b)<1e-8,msg+': '+a+' != '+b)}
test('materialization reveals character gradually and clears waves after completion',()=>{
 const start=L.material(0),last=L.material(1);
 assert.equal(start.body,0);assert.equal(start.person,0);assert.equal(start.reveal,116);assert.equal(last.reveal,0);assert.equal(last.word,1);
 let prev=116,active=0;
 for(let i=0;i<=410;i++){const f=L.material(i/410);assert.ok(f.reveal<=prev+1e-8);prev=f.reveal;for(const w of f.waves){assert.ok(w.opacity>=0&&w.opacity<=1);if(w.opacity>0)active++}}
 assert.ok(active>0);assert.ok(last.waves.every(w=>w.opacity===0));
});
test('docking aligns the graphic coordinate origin and scale across viewport and letterbox sizes',()=>{
 for(const [a,b] of [
  [{left:18,top:220,width:324,height:447.12},{left:20,top:4,width:34,height:44}],
  [{left:420,top:190,width:430,height:593.4},{left:285,top:12,width:34,height:44}],
  [{left:275,top:52,width:195,height:236},{left:8,top:4,width:40,height:44}]
 ]){
  const pos=L.docking(a,b),src=L.geometry(a,L.LARGE),dst=L.geometry(b,L.SMALL);
  assert.ok(pos&&pos.scale<1);const last=L.dockFrame(pos,1);
  close(a.left+last.x+last.k*(src.x-a.left),dst.x,'x');
  close(a.top+last.y+last.k*(src.y-a.top),dst.y,'y');
  close(src.scale*last.k,dst.scale,'scale');
  assert.equal(last.word,0);assert.equal(last.background,0);
  let prev=1;for(let i=0;i<=69;i++){let f=L.dockFrame(pos,i/69);assert.ok(f.k<=prev+1e-8);prev=f.k;}
 }
 assert.equal(L.docking({left:0,top:0,width:0,height:0},{left:0,top:0,width:34,height:44}),null);
});
test('static client references and service worker preserve version and SVG shape',()=>{
 const index=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8'),css=fs.readFileSync('teleportation.css','utf8');
 assert.equal((index.match(/id="wenare-logo-pin-clip"/g)||[]).length,1);
 assert.match(index,/viewBox="29 0 142 184"/);
 assert.match(index,/wenare-logo\.js\?v=65/);
 assert.match(index,/teleportation\.css\?v=64/);
 assert.match(sw,/wenare-shell-v66-/);
 assert.match(sw,/wenare-logo\.js\?v=65/);
 assert.match(sw,/teleportation\.css\?v=64/);
 assert.doesNotMatch(css,/wenare-teleport-shake/);
 assert.match(css,/prefers-reduced-motion: reduce/);
 assert.match(css,/data-document-hidden="true"/);
 assert.equal((index.match(/id="returnToPosition"/g)||[]).length,1);
});
function mock(reduced=false,hidden=false){
 const listeners=new Map,frames=new Map,timers=new Map;
 let id=0,now=0;
 function el(tag){
  return {tag,dataset:{},style:{},children:[],attrs:{},classList:{s:new Set(),add(c){this.s.add(c)},remove(c){this.s.delete(c)}},setAttribute(k,v){this.attrs[k]=v},append(...a){this.children.push(...a)},remove(){this.removed=true},contains(e){return this.children.includes(e)},addEventListener(k,f){listeners.set(this.tag+':'+k,f)},removeEventListener(k){listeners.delete(this.tag+':'+k)},getBoundingClientRect(){return {left:20,top:4,width:34,height:44}}};
 }
 const header=el('header'),small=el('small'),large=el('large'),parts={clipPath:el('clip'),'.wenare-logo-inside':el('inside'),defs:el('defs'),'.wenare-logo-person':el('person'),'.wenare-logo-body':el('body'),'.wenare-logo-ring':el('ring')};
 const waves=[el('w0'),el('w1'),el('w2')];
 header.querySelector=()=>small;small.cloneNode=()=>large;large.querySelector=k=>parts[k];large.querySelectorAll=()=>waves;
 large.getBoundingClientRect=()=>({left:18,top:220,width:324,height:447.12});
 const body=el('docbody'),doc=el('doc'),media=el('media'),win=el('window');media.matches=reduced;doc.hidden=hidden;doc.body=body;doc.getElementById=k=>k==='wenareHeader'?header:null;doc.createElement=k=>el(k);doc.createElementNS=(_ns,k)=>el(k);
 Object.assign(win,{document:doc,matchMedia:()=>media,requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:i=>frames.delete(i),setTimeout:(f,ms)=>{timers.set(++id,{f,at:now+ms});return id;},clearTimeout:i=>timers.delete(i)});
 function step(ms=1000/60){now+=ms;const q=[...frames];frames.clear();for(const [,f]of q)f(now);for(const [i,t]of [...timers])if(t.at<=now){timers.delete(i);t.f();}}
 return {win,doc,header,small,large,body,media,listeners,frames,timers,step};
}
test('controller starts once, runs through both phases, clears all listeners and preserves header',()=>{
 const m=mock();assert.equal(L.start(m.win),true);assert.equal(L.start(m.win),false);
 const overlay=m.body.children[0];assert.equal(overlay.dataset.phase,'materialization');
 const word=m.large.children.find(e=>e.attrs.class==='wenare-opening-word');
 assert.deepEqual(word.children.map(e=>e.textContent),[brand.editionCity,'by',brand.appName]);
 assert.deepEqual(word.children.map(e=>e.attrs.y),['211','235','260']);
 assert.equal(word.attrs.opacity,'0');
 for(let i=0;i<300&&overlay.dataset.phase!=='docking';i++)m.step();
 assert.equal(overlay.dataset.phase,'docking');assert.equal(m.header.classList.s.has('wenare-logo-docking'),true);
 assert.equal(word.attrs.opacity,'1');
 for(let i=0;i<80;i++)m.step();
 assert.equal(overlay.removed,true);assert.equal(m.header.classList.s.has('wenare-logo-docking'),false);
 assert.equal(word.attrs.opacity,'0');
 assert.equal(m.frames.size,0);assert.equal(m.timers.size,0);assert.equal(m.listeners.size,0);
 assert.equal(m.header.dataset.teleportation,undefined);
});
test('reduced motion or hidden at start: never creates an opening overlay',()=>{
 for(const args of [[true,false],[false,true]]){const m=mock(...args);assert.equal(L.start(m.win),false);assert.equal(m.body.children.length,0);assert.equal(L.start(m.win),false);}
});
test('skip, reduced motion change, page hide, resize during docking, and safety timer release overlay',()=>{
 for(const event of ['click','hidden','media','pagehide','resize','timer']){
  const m=mock();assert.equal(L.start(m.win),true);const overlay=m.body.children[0];
  if(event==='click')m.listeners.get('div:click')({preventDefault(){},stopPropagation(){}});
  if(event==='hidden'){m.doc.hidden=true;m.listeners.get('doc:visibilitychange')();}
  if(event==='media'){m.media.matches=true;m.listeners.get('media:change')();}
  if(event==='pagehide')m.listeners.get('window:pagehide')();
  if(event==='resize'){for(let i=0;i<256;i++)m.step();m.listeners.get('window:resize')();}
  if(event==='timer')m.step(6600);
  assert.equal(overlay.removed,true,event);assert.equal(m.frames.size,0,event);assert.equal(m.listeners.size,0,event);
  assert.equal(m.header.classList.s.has('wenare-logo-docking'),false,event);
 }
});

test('configured name is the displayed brand without renaming technical identifiers or PWA identity',()=>{
 const index=fs.readFileSync('index.html','utf8'),manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
 assert.ok(index.includes('<title>'+htmlName+'</title>'));
 assert.ok(index.includes('id="wenareNameSignal">'+htmlName+'<'));
 assert.match(index,/#wenareNameSignal\s*\{\s*text-transform:\s*none;/);
 assert.equal(manifest.name,brand.appName);assert.equal(manifest.short_name,brand.appName);
 assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.id,undefined);
 assert.ok(manifest.icons.some(i=>i.src==='icon.svg?v=66'));
 assert.equal(manifest.display,'standalone');
 assert.deepEqual(L.SIGNATURE.map(l=>l.label),[brand.editionCity,'by',brand.appName]);
 assert.equal(L.EDITION,brand.editionCity);assert.equal(L.LARGE.h,276);
 assert.ok(L.SIGNATURE[0].size>L.SIGNATURE[2].size&&L.SIGNATURE[2].size>L.SIGNATURE[1].size);
 assert.match(fs.readFileSync('nearby-ui.js','utf8'),/WenareBrand\?\.appName.*vous localise/);
 assert.match(fs.readFileSync('realtime-ui.js','utf8'),/brandName\(\)\+' affiche/);
 assert.match(fs.readFileSync('map-themes.js','utf8'),/brand\?\.appName.* · /);
 assert.match(fs.readFileSync('themes.js','utf8'),/wenare-theme/);
 assert.match(fs.readFileSync('sw.js','utf8'),/wenare-shell-/);
 assert.ok(fs.readFileSync('CONFIDENTIALITE.md','utf8').startsWith('# Confidentialité — '));
});
test('missing brand resource skips the opening rather than displaying a stale brand',()=>{
 const vm=require('node:vm'),m=mock();
 vm.runInNewContext(fs.readFileSync('wenare-logo.js','utf8'),{window:m.win});
 assert.equal(m.body.children.length,0);
 assert.equal(m.win.WenareLogoMotion.start(m.win),false);
});
