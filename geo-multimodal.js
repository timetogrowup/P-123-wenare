/* GEO-002: experimental, local estimate; never replaces the physical fix. */
(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.WenareGeoMultimodal=api;})(globalThis,function(){
'use strict';
const CELL=.05,MAX_AGE=15000,MAX_ACCURACY=65,MAX_GAP=45000;
const point=f=>[f.lon,f.lat], day=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
function cell(f){return Math.floor(f.lon/CELL)+'_'+Math.floor(f.lat/CELL);}
function distance(a,b){return Math.hypot((b[0]-a[0])*111320*Math.cos((a[1]+b[1])*Math.PI/360),(b[1]-a[1])*111320);}
function valid(f,now){return !!f&&[f.lon,f.lat,f.accuracy,f.timestamp].every(Number.isFinite)&&f.lon>=-2&&f.lon<=9&&f.lat>=45&&f.lat<=53&&f.accuracy>0&&f.accuracy<=MAX_ACCURACY&&now-f.timestamp<=MAX_AGE&&f.timestamp<=now+2000;}
function project(f,s){
 const a=[s[6]/1e6,s[7]/1e6],b=[s[8]/1e6,s[9]/1e6],sx=111320*Math.cos(f.lat*Math.PI/180),x=(b[0]-a[0])*sx,y=(b[1]-a[1])*111320,dx=(f.lon-a[0])*sx,dy=(f.lat-a[1])*111320,d=x*x+y*y;
 if(d<.01)return null;const t=Math.max(0,Math.min(1,(dx*x+dy*y)/d));
 return {shape:s[0],route:s[1],direction:s[2],mode:s[3],label:s[4],progress:s[5]+Math.sqrt(d)*t,offset:Math.hypot(dx-x*t,dy-y*t),lon:a[0]+(b[0]-a[0])*t,lat:a[1]+(b[1]-a[1])*t};
}
function candidates(f,segments){
 const out=new Map(),radius=Math.max(18,Math.min(75,f.accuracy+12));
 for(const s of segments){const p=project(f,s);if(p&&p.offset<=radius){const old=out.get(p.shape);if(!old||p.offset<old.offset)out.set(p.shape,p);}}
 // Excessive ambiguity is explicitly rejected, not truncated to a guessed result.
 return out.size>200?new Map():out;
}
class Engine{
 constructor(){this.reset();}
 reset(){this.history=[];this.source=null;return {status:'gps'};}
 observe(f,segments,source,now=Date.now()){
  if(!valid(f,now)||!Array.isArray(segments)||!source)return this.reset();
  if(this.source!==source){this.reset();this.source=source;}
  const last=this.history.at(-1)?.fix;
  if(last){
   const elapsed=f.timestamp-last.timestamp;
   if(elapsed===0)return {status:'unchanged'};
   if(elapsed<0||elapsed>MAX_GAP||distance(point(last),point(f))/(elapsed/1000)>100){this.reset();this.source=source;}
  }
  const matches=candidates(f,segments);
  if(!matches.size)return this.reset();
  this.history.push({fix:f,matches});this.history=this.history.filter(x=>f.timestamp-x.fix.timestamp<=120000).slice(-8);
  if(this.history.length<4)return {status:'gps'};
  const first=this.history[0].fix,dt=(f.timestamp-first.timestamp)/1000,travel=distance(point(first),point(f));
  if(dt<8||travel<Math.max(100,first.accuracy+f.accuracy)||travel/dt<2.8)return {status:'gps'};
  const hypotheses=[];
  for(const [id,p] of matches){
   const seq=this.history.map(x=>x.matches.get(id));if(seq.some(x=>!x))continue;
   if(seq.some((x,i)=>i&&x.progress<seq[i-1].progress-15))continue;
   if(p.progress-seq[0].progress<Math.max(100,travel*.65)||p.progress-seq[0].progress>travel*2.7+100)continue;
   const score=seq.reduce((v,x,i)=>v+x.offset/Math.max(10,this.history[i].fix.accuracy),0)/seq.length;
   hypotheses.push({...p,score});
  }
  hypotheses.sort((a,b)=>a.score-b.score);
  const best=hypotheses[0];if(!best)return {status:'gps'};
  const plausible=hypotheses.filter(x=>x.score-best.score<1.25);
  if(plausible.some(x=>x.route!==best.route||x.direction!==best.direction||distance([x.lon,x.lat],[best.lon,best.lat])>15))return {status:'ambiguous'};
  return {status:'estimate',route:best.route,direction:best.direction,mode:best.mode,label:best.label,lat:best.lat,lon:best.lon,offset:Math.round(best.offset),accuracy:f.accuracy,timestamp:f.timestamp};
 }
}
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
async function boundedBody(response,limit){
 if(!response.ok||!response.body)throw Error('http');
 const reader=response.body.getReader(),blocks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw Error('size');}blocks.push(value);}}finally{reader.releaseLock();}
 const joined=new Uint8Array(total);let offset=0;for(const b of blocks){joined.set(b,offset);offset+=b.length;}return joined;
}
class Loader{
 constructor(fetcher=globalThis.fetch){this.fetcher=fetcher;this.manifest=null;this.cache=new Map();this.requests=0;}
 async get(f,now,signal){
  if(!this.manifest||this.manifest.serviceDate!==day(now)){
   const r=await this.fetcher('./distribution/geo-multimodal/manifest.json',{signal,cache:'no-store',credentials:'omit'});
   const m=JSON.parse(new TextDecoder().decode(await boundedBody(r,500000)));
   if(m.schemaVersion!==1||m.cellDegrees!==CELL||m.serviceDate!==day(now)||!/^[a-f0-9]{64}$/.test(m.sourceSha256)||!m.tiles||m.totalCompressedBytes>24000000)throw Error('manifest');
   this.manifest=m;this.cache.clear();
  }
  const m=this.manifest,key=cell(f),desc=m.tiles[key];if(!desc)return {source:m.sourceSha256,segments:[]};
  if(this.cache.has(key))return {source:m.sourceSha256,segments:this.cache.get(key)};
  if(this.requests>=30||!new RegExp('^'+key+'-[a-f0-9]{16}\\.bin$').test(desc.file)||!Number.isInteger(desc.bytes)||desc.bytes<=0||desc.bytes>1000000||!Number.isInteger(desc.decodedBytes)||desc.decodedBytes<=0||desc.decodedBytes>8000000)throw Error('budget');
  this.requests++;
  const response=await this.fetcher('./distribution/geo-multimodal/'+desc.file,{signal,credentials:'omit'});
  const data=await boundedBody(response,desc.bytes);
  if(data.length!==desc.bytes||hex(await crypto.subtle.digest('SHA-256',data))!==desc.sha256)throw Error('integrity');
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  const expanded=await boundedBody(new Response(stream),desc.decodedBytes);
  if(expanded.length!==desc.decodedBytes)throw Error('length');
  const tile=JSON.parse(new TextDecoder().decode(expanded));
  if(tile.schemaVersion!==1||tile.sourceSha256!==m.sourceSha256||tile.cell!==key||!Array.isArray(tile.segments)||!tile.segments.every(s=>Array.isArray(s)&&s.length===10&&typeof s[0]==='string'&&typeof s[1]==='string'&&['0','1'].includes(s[2])&&typeof s[3]==='string'&&typeof s[4]==='string'&&s.slice(5).every(Number.isFinite)))throw Error('tile');
  this.cache.set(key,tile.segments);while(this.cache.size>4)this.cache.delete(this.cache.keys().next().value);
  return {source:m.sourceSha256,segments:tile.segments};
 }
}
function attach(win=window,doc=document){
 const button=doc.getElementById('geoMultimodalToggle'),status=doc.getElementById('geoMultimodalStatus');if(!button||!status)return;
 let active=false,epoch=0,controller=null,last=null,expiry=null,loader=new Loader(),engine=new Engine(),busy=false,pending=null;
 const real=()=>!doc.hidden&&win.WenareTeleportationUI?.read()?.mode==='gps'&&win.WenareTeleportationUI?.read()?.at===null;
 function clear(message=''){epoch++;controller?.abort();controller=null;busy=false;pending=null;last=null;engine.reset();clearTimeout(expiry);status.textContent=message;}
 function stop(){active=false;clear();button.setAttribute('aria-pressed','false');button.textContent='Estimer mon trajet (expérimental)';}
 function render(result){
  if(result.status==='estimate'){status.textContent='Hypothèse : ligne '+result.label+' · estimation sur tracé (écart GPS '+result.offset+' m). Présence dans le transport non confirmée.';win.dispatchEvent(new CustomEvent('wenare:transport-position-estimate',{detail:result}));}
  else if(result.status!=='unchanged'){status.textContent=result.status==='ambiguous'?'Plusieurs parcours compatibles · GPS conservé.':'GPS conservé · trajet non confirmé.';}
 }
 async function observe(f){
  if(!active||!real()||!valid(f,Date.now())){if(active)clear('GPS conservé · position indisponible ou imprécise.');return;}
  if(last===f.timestamp)return;
  if(busy){pending=f;return;}last=f.timestamp;
  busy=true;const e=epoch;controller=new AbortController();
  try{const data=await loader.get(f,Date.now(),controller.signal);if(e!==epoch||!active||!real())return;
   render(engine.observe(f,data.segments,data.source));clearTimeout(expiry);expiry=setTimeout(()=>{if(e===epoch)clear('GPS conservé · estimation expirée.');},Math.max(0,f.timestamp+MAX_AGE-Date.now()));
  }catch{if(e===epoch){stop();status.textContent='Tracé indisponible · GPS conservé. Réessayez manuellement.';}}
  finally{if(e===epoch){busy=false;controller=null;const next=pending;pending=null;if(next)observe(next);}}
 }
 button.addEventListener('click',()=>{if(active){stop();return;}if(!real()){status.textContent='Disponible à la position et à l’heure réelles.';return;}active=true;loader=new Loader();button.setAttribute('aria-pressed','true');button.textContent='Arrêter l’estimation du trajet';status.textContent='En attente des prochaines positions GPS…';});
 win.addEventListener('wenare:physical-position',e=>{if(active){const d=e.detail;if(d?.status==='ready'&&!d.approximate)observe(d.position);else if(d?.status!=='ready')clear('GPS conservé · position indisponible.');}});
 win.addEventListener('wenare:teleportation',stop);win.addEventListener('pagehide',stop);doc.addEventListener('visibilitychange',()=>{if(doc.hidden)stop();});
}
return {CELL,day,cell,valid,project,candidates,Engine,Loader,attach};
});
if(typeof window!=='undefined')window.WenareGeoMultimodal.attach();
