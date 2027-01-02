/* WENARE-LOGO-001: presentation only. The existing teleportation state owns the header. */
(function(root,factory){
 'use strict';
 const api=factory(typeof module==='object'&&module.exports?require('./brand-config.js'):root?.WenareBrand);
 if(typeof module==='object'&&module.exports)module.exports=api;
 else if(root?.document){root.WenareLogoMotion=api;api.start(root);}
})(typeof window==='object'?window:null,function(brand){
 'use strict';
 const SVG='http://www.w3.org/2000/svg';
 const MATERIALIZE_MS=4100,DOCK_MS=1150,MAX_MS=6500;
 const BRAND=brand?.appName,EDITION=brand?.editionCity;
 const LARGE={x:0,y:0,w:200,h:276},SMALL={x:29,y:0,w:142,h:184};
 const SIGNATURE=[
  {label:EDITION,y:211,size:29,weight:700,spacing:2.6,fill:'#087f8c'},
  {label:'by',y:235,size:15,weight:500,spacing:3.2,fill:'#133b50'},
  {label:BRAND,y:260,size:23,weight:700,spacing:3,fill:'#133b50'}
 ];
 const clamp=x=>Math.max(0,Math.min(1,x));
 const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
 const ease=(t,a,b)=>smooth((t-a)/(b-a));
 function geometry(rect,view){
  const k=Math.min(rect.width/view.w,rect.height/view.h);
  if(!Number.isFinite(k)||k<=0||![rect.left,rect.top].every(Number.isFinite))return null;
  return {scale:k,x:rect.left+(rect.width-view.w*k)/2-view.x*k,y:rect.top+(rect.height-view.h*k)/2-view.y*k};
 }
 function docking(source,target){
  const src=geometry(source,LARGE),dst=geometry(target,SMALL);
  if(!src||!dst)return null;
  const scale=dst.scale/src.scale;
  return {scale,dx:dst.x-source.left-scale*(src.x-source.left),dy:dst.y-source.top-scale*(src.y-source.top)};
 }
 function material(t){
  t=clamp(t);
  const b=ease(t,0,.19),r=ease(t,.12,.33),h=ease(t,.29,.74),w=ease(t,.67,.91);
  return {body:b,ring:r,person:ease(t,.28,.45),reveal:116*(1-h),word:w,
   waves:[0,1,2].map(i=>{
    const p=clamp((t-(.22+i*.105))/.43),travel=smooth(p);
    return {opacity:p>0&&p<1?Math.sin(Math.PI*p)*.95:0,y:109-84*travel,sx:.96-.5*travel,sy:.8+.23*Math.sin(Math.PI*p)};
   })};
 }
 function dockFrame(plan,t){
  const e=smooth(t);
  return {x:plan.dx*e,y:plan.dy*e,k:1+(plan.scale-1)*e,word:1-ease(t,0,.37),background:1-ease(t,.05,.88)};
 }
 function start(w){
  const doc=w.document,header=doc.getElementById('wenareHeader'),small=header?.querySelector('#wenareLogoSignal .wenare-mark');
  if(!brand||!small||header.dataset.logoOpened)return false;
  header.dataset.logoOpened='true';
  const media=w.matchMedia('(prefers-reduced-motion: reduce)');
  if(media.matches||doc.hidden||typeof w.requestAnimationFrame!=='function')return false;
  let overlay,large,word,skip,raf=0,timer=0,done=false,phase='materialization';
  const on=[];
  function listen(target,name,fn,opts){
   target.addEventListener(name,fn,opts);on.push(()=>target.removeEventListener(name,fn,opts));
  }
  function finish(){
   if(done)return;done=true;
   w.cancelAnimationFrame(raf);w.clearTimeout(timer);
   on.forEach(remove=>remove());header.classList.remove('wenare-logo-docking');
   overlay?.remove();
  }
  const set=(el,key,value)=>el.setAttribute(key,String(value));
  try{
   overlay=doc.createElement('div');overlay.id='wenareOpening';overlay.className='wenare-opening';overlay.dataset.phase=phase;
   large=small.cloneNode(true);large.setAttribute('class','wenare-opening-mark');large.setAttribute('aria-hidden','false');large.setAttribute('role','img');large.setAttribute('aria-label',brand.signature);large.setAttribute('viewBox',[LARGE.x,LARGE.y,LARGE.w,LARGE.h].join(' '));
   const clip=large.querySelector('clipPath');clip.id='wenare-opening-pin-clip';
   large.querySelector('.wenare-logo-inside').setAttribute('clip-path','url(#wenare-opening-pin-clip)');
   const revealClip=doc.createElementNS(SVG,'clipPath'),reveal=doc.createElementNS(SVG,'rect');
   revealClip.id='wenare-opening-reveal';set(reveal,'x',30);set(reveal,'y',116);set(reveal,'width',140);set(reveal,'height',135);
   revealClip.append(reveal);large.querySelector('defs').append(revealClip);
   const person=large.querySelector('.wenare-logo-person');
   person.setAttribute('clip-path','url(#wenare-opening-reveal)');
   const body=large.querySelector('.wenare-logo-body'),ring=large.querySelector('.wenare-logo-ring'),waves=[...large.querySelectorAll('.wenare-logo-wave')];
   word=doc.createElementNS(SVG,'g');word.setAttribute('class','wenare-opening-word');
   for(const line of SIGNATURE){
    const text=doc.createElementNS(SVG,'text');text.textContent=line.label;
    for(const [k,v]of Object.entries({x:100,y:line.y,'text-anchor':'middle','font-size':line.size,'font-weight':line.weight,'letter-spacing':line.spacing,fill:line.fill}))set(text,k,v);
    word.append(text);
   }
   large.append(word);skip=doc.createElement('button');skip.type='button';skip.className='wenare-opening-skip';skip.textContent='Passer';
   overlay.append(large,skip);
   function render(t){
    const f=material(t);
    set(body,'opacity',f.body);set(body,'transform','translate(100 90) scale('+(.94+.06*f.body)+') translate(-100 -90)');
    set(ring,'opacity',f.ring);set(ring,'transform','translate(100 109) scale('+(.42+.58*f.ring)+' '+(.7+.3*f.ring)+') translate(-100 -109)');
    set(person,'opacity',f.person);set(reveal,'y',f.reveal);set(word,'opacity',f.word);
    for(let i=0;i<waves.length;i++){
     const a=f.waves[i];set(waves[i],'opacity',a.opacity);
     set(waves[i],'transform','translate(100 '+a.y+') scale('+a.sx+' '+a.sy+') translate(-100 -109)');
    }
   }
   function place(){
    render(1);phase='docking';overlay.dataset.phase=phase;header.classList.add('wenare-logo-docking');
    const plan=docking(large.getBoundingClientRect(),small.getBoundingClientRect());
    if(!plan){finish();return;}
    let begun;
    function move(now){
     if(done)return;if(begun===undefined)begun=now;
     const t=clamp((now-begun)/DOCK_MS),f=dockFrame(plan,t);
     large.style.transform='translate3d('+f.x+'px,'+f.y+'px,0) scale('+f.k+')';
     set(word,'opacity',f.word);overlay.style.backgroundColor='rgba(255,255,255,'+f.background+')';
     skip.style.opacity=String(f.word);
     if(t<1)raf=w.requestAnimationFrame(move);else finish();
    }
    raf=w.requestAnimationFrame(move);
   }
   render(0);doc.body.append(overlay);
   // Measure actual SVG text, retaining the full label even for long deployments.
   for(const [i,text] of [...(word.children||[])].entries()){
    if(typeof text.getComputedTextLength!=='function')continue;
    const length=text.getComputedTextLength();
    if(length>180){
     set(text,'letter-spacing',0);
     const natural=text.getComputedTextLength();
     const size=Math.max(12,Math.floor(SIGNATURE[i].size*180/natural));
     set(text,'font-size',size);
     if(text.getComputedTextLength()>180){set(text,'textLength',180);set(text,'lengthAdjust','spacingAndGlyphs');}
    }
   }
   listen(overlay,'click',event=>{event.preventDefault();event.stopPropagation();finish();});
   listen(doc,'focusin',event=>{if(!overlay.contains(event.target))finish();});
   listen(doc,'keydown',event=>{if(event.key==='Escape'){event.preventDefault();finish();}});
   listen(doc,'visibilitychange',()=>{if(doc.hidden)finish();});
   listen(w,'pagehide',finish);
   listen(w,'resize',()=>{if(phase==='docking')finish();});
   if(media.addEventListener)listen(media,'change',()=>{if(media.matches)finish();});
   else if(media.addListener){const change=()=>{if(media.matches)finish();};media.addListener(change);on.push(()=>media.removeListener(change));}
   timer=w.setTimeout(finish,MAX_MS);
   let begun;
   function step(now){
    if(done)return;if(begun===undefined)begun=now;
    const t=clamp((now-begun)/MATERIALIZE_MS);render(t);
    if(t<1)raf=w.requestAnimationFrame(step);else place();
   }
   raf=w.requestAnimationFrame(step);return true;
  }catch(error){finish();return false;}
 }
 return {MATERIALIZE_MS,DOCK_MS,MAX_MS,BRAND,EDITION,SIGNATURE,LARGE,SMALL,geometry,docking,material,dockFrame,start};
});
