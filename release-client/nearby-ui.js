(function(){'use strict';
const $=id=>document.getElementById(id),core=WenareDepartures,logic=WenareNearby;
const teleport=WenareTeleportationUI,teleportCore=WenareTeleportation;
let context=teleport.read(),locations=new Map();
const center=()=>context.destination||(lastFix?{lat:lastFix.coords.latitude,lon:lastFix.coords.longitude}:null);
const projected=()=>context.at!==null;
const hour=value=>teleportCore.time(value,context.at??Date.now());
let sequence=0,controller=null,timer=null,tick=null,enabled=true,places=[],sources={},lastFix=null,results=new Map(),stopIndex=new Map();
let scanned=[],railScanned=[],railPlaces=[],loading=false,dataIssues=false;
let candidates=[],radius=250,manualRadius=false;
const expanded=new Set(),preferredLine=new Map();
let lineColours=new Map();
const realtime=window.WenareRealtimeLoader?.create();
const realtimeScheduler=realtime&&WenareRealtimeLoader.createScheduler?WenareRealtimeLoader.createScheduler({loader:realtime,isActive:()=>enabled&&!document.hidden&&navigator.onLine!==false&&!document.querySelector('dialog[open]:not(#passage-detail):not(#tripCallsDialog)')&&!projected()&&window.WenareOpportunitiesUI?.transportNeeded()!==false,onRecord(query,record,revision){if(revision!==sequence)return;const row=results.get(WenareRealtimeLoader.serviceKey(query));if(!row?.response||row.response.generationId!==query.generationId)return;row.realtime=record;render();}}):null;
const visibleMeter=window.WenareRealtimeLoader?.createVisibleMeter?.({send(payload){
 if (!realtime?.acceptVisibleReport?.() || navigator.onLine===false) return;
 fetch('https://wenare-passages.onrender.com/api/v2/visible-passages',{
   method:'POST',body:JSON.stringify(payload),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true
 }).catch(()=>{});
}});
let visibleFrame=null,minuteTimer=null;
function measureVisible(){
 visibleFrame=null;
 visibleMeter.advance();
 if(!realtime?.visibleMeasurement?.() || !enabled || projected() || document.hidden ||
    document.querySelector('dialog[open]:not(#tripCallsDialog)') || window.WenareOpportunitiesUI?.transportNeeded()===false)return;
 WenareRealtimeLoader.sampleVisibleChips(document,innerWidth,innerHeight,(key,mode,red)=>{
   visibleMeter.see(key,mode,red);
   if(minuteTimer===null)minuteTimer=setTimeout(()=>{minuteTimer=null;visibleMeter.advance();},60000-Date.now()%60000+10);
 });
}
function scheduleMeasurement(){
 if(visibleFrame===null && !document.hidden && realtime?.visibleMeasurement?.())visibleFrame=requestAnimationFrame(measureVisible);
}
window.addEventListener('pagehide',event=>{if(!event.persisted)visibleMeter?.flush();});
let syncFrame=null;
function scheduleRealtime(){
 scheduleMeasurement();
 if(syncFrame!==null)return;
 syncFrame=requestAnimationFrame(()=>{syncFrame=null;syncRealtime();});
}
window.addEventListener('scroll',scheduleRealtime,{passive:true,capture:true});
window.addEventListener('resize',scheduleRealtime,{passive:true});
window.addEventListener('offline',()=>realtimeScheduler?.stop());
if(realtimeScheduler)new MutationObserver(changes=>{
 if(changes.some(change=>change.target.tagName==='DIALOG'))scheduleRealtime();
}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
function syncRealtime(){
 if(!realtimeScheduler)return;
 if(document.hidden||navigator.onLine===false||document.querySelector('dialog[open]:not(#passage-detail):not(#tripCallsDialog)')||projected()||!enabled||window.WenareOpportunitiesUI?.transportNeeded()===false){
  realtimeScheduler.stop();return;
 }
 const visible=new Map();
 const detail=document.querySelector('#passage-detail[open]');
 if(detail){
  const key=detail.dataset.serviceKey;
  const generationId=results.get(key)?.response?.generationId;
  if(!generationId){realtimeScheduler.stop();return;}
  const [stopId,lineId,directionId]=JSON.parse(key);
  realtimeScheduler.update([{stopId,lineId,directionId,generationId}],{revision:sequence});
  return;
 }
 for(const node of document.querySelectorAll('#nearbyCards [data-service-key],#railCards [data-service-key]')){
  const rect=node.getBoundingClientRect();
  if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=innerHeight||rect.right<=0||rect.left>=innerWidth)continue;
  const key=node.dataset.serviceKey,row=results.get(key);
  if(!row?.response?.generationId||visible.has(key))continue;
  const [stopId,lineId,directionId]=JSON.parse(key);
  visible.set(key,{stopId,lineId,directionId,generationId:row.response.generationId});
 }
 realtimeScheduler.update([...visible.values()],{revision:sequence});
}
let structureKey=null;
function pairKey(place,item){return String(place.id)+'|'+item.event.id;}
function pairNode(place,item,mode,where,secondary=false){const node=WenareRealtimeUI.create(item.view,pairKey(place,item)+'|'+where,{secondary,sourceKey:pairKey(place,item)});node.dataset.serviceKey=WenareRealtimeLoader.serviceKey(item.event);node.dataset.meterMode=mode;const event=item.event;node.dataset.meterKey=JSON.stringify([results.get(node.dataset.serviceKey)?.response?.generationId,event.tripRef && Number.isSafeInteger(event.stopSequence)?WenareRealtimeCore.visitKey(event):event.id]);return node;}
let physicalRequest=0,fixExpiry=null;
function publishPhysical(status){
 const valid=logic.validPosition(lastFix?.coords,lastFix?.timestamp),position=valid?{
  lat:lastFix.coords.latitude,lon:lastFix.coords.longitude,accuracy:lastFix.coords.accuracy,timestamp:lastFix.timestamp
 }:null;
 let location=null;
 if(position){
  const points=[...new Set(locations.values())].filter(p=>p.name&&Number.isFinite(p.lat)&&Number.isFinite(p.lon));
  const nearest=core.nearby(points,position,1)[0];
  if(nearest&&nearest.distance+position.accuracy<=250)location={label:'l’arrêt « '+nearest.name+' »',relation:'near',source:'catalogue'};
 }
 window.dispatchEvent(new CustomEvent('wenare:physical-position',{detail:{
  status:valid?'ready':status,position,requestId:physicalRequest,location
 }}));
}
function acceptPhysical(position){
 lastFix=position;clearTimeout(fixExpiry);publishPhysical('ready');
 fixExpiry=setTimeout(()=>publishPhysical('stale'),Math.max(1,position.timestamp+60001-Date.now()));
}
async function physicalPosition(reuse=true){
 const requestId=++physicalRequest;
 if(reuse&&logic.validPosition(lastFix?.coords,lastFix?.timestamp))return {position:lastFix,requestId};
 publishPhysical('pending');
 const position=await new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject({code:2});return;}
  const timeout=setTimeout(()=>reject({code:3}),15000);
  const done=fn=>value=>{clearTimeout(timeout);fn(value);};
  try{navigator.geolocation.getCurrentPosition(done(resolve),done(reject),{enableHighAccuracy:true,timeout:15000,maximumAge:reuse?15000:0});}
  catch(error){clearTimeout(timeout);reject(error);}
 });
 if(!logic.validPosition(position?.coords,position?.timestamp))throw {code:2};
 return {position,requestId};
}
async function returnToPosition({fresh=false}={}){
 const revision=teleport.read().revision;
 try{
  const {position,requestId}=await physicalPosition(!fresh);
  if(requestId!==physicalRequest||teleport.read().revision!==revision)return false;
  acceptPhysical(position);return true;
 }catch(error){
  if(teleport.read().revision!==revision)return false;
  publishPhysical('unavailable');throw error;
 }
}
function paintBadge(badge,lineId){return WenareLineColours.apply(badge,lineColours.get(lineId));}
const icon=mode=>({metro:'Ⓜ',rer:'Ⓡ',bus:'🚌',tram:'Ⓣ',train:'🚆',ter:'🚆',shuttle:'🚈',cable:'🚡',funicular:'🚞'}[mode]||'🚏');
function badge(service){const e=element('span',icon(service.mode)+' '+label(service.mode)+' '+service.lineName,'line-badge mode-'+service.mode);e.title=label(service.mode)+' '+service.lineName;return paintBadge(e,service.lineId);}
function controls(){document.querySelectorAll('[data-radius]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.radius)===radius)));$('radiusStatus').textContent='Rayon sélectionné : '+radius.toLocaleString('fr-FR')+' m';window.dispatchEvent(new CustomEvent('wenare:overview',{detail:{radius,manualRadius,enabled,transportCount:places.length+railPlaces.length,position:enabled?lastFix:null,exploration:{...context,center:enabled?center():null}}}));}
const label=mode=>({metro:'Métro',rer:'RER',bus:'Bus',tram:'Tram',train:'Transilien',ter:'TER',shuttle:'Navette',cable:'Câble',funicular:'Funiculaire'}[mode]||'Transport');
const say=text=>{$('nearbyOverviewStatus').textContent=text;$('nearbyOverviewStatus').classList.toggle('is-error',/⚠|indisponible|Autorisez|imprécise|trop ancienne|hors (de la )?période|aucun arrêt/i.test(text));};
function cancel(clear=true){structureKey=null;sequence++;controller?.abort();controller=null;realtimeScheduler?.stop();clearTimeout(timer);clearInterval(tick);timer=tick=null;if(clear){places=[];railPlaces=[];scanned=[];railScanned=[];loading=false;results.clear();window.WenareTripCallsUI?.beforeRender?.();$('nearbyCards').replaceChildren();$('railCards').replaceChildren();$('railOverview').hidden=true;WenareRealtimeUI.syncDialog();}controls();}
function fallback(text){enabled=false;publishPhysical('unavailable');controls();say(text);}
function element(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
function groupsFor(place,wall=Date.now(),mono=performance.now()){
 const observations=[],choices=[];for(const service of place.services){const row=results.get(service.key);if(!row)continue;if(row.error||!projected()&&row.realtime?.blocked){dataIssues=true;continue;}const now=row.clock.server+mono-row.clock.mono;if(Math.abs((wall-row.clock.wall)-(mono-row.clock.mono))>30000||now>=Date.parse(row.response.validUntilUtc)){dataIssues=true;continue;}choices.push(...(row.response.tripChoices||[]));const rtClock=row.realtime?.clock,clockTrusted=!!rtClock&&Math.abs((wall-rtClock.wall)-(mono-rtClock.mono))<=30000,reference=clockTrusted?rtClock.server+mono-rtClock.mono:now;const pairs=WenareRealtimeCore.merge(row.response.departures,row.realtime?.body,{now:reference,generationId:row.response.generationId,projected:projected(),consultationTime:context.at,clockTrusted:row.realtime?.body?clockTrusted:true},row.response.resolveVisit);for(const item of pairs){
 item.view.details=()=>{
  const neighbours=row.response.neighbours(item.event);
  const detailNow=reference+performance.now()-mono;
  const opts={now:detailNow,generationId:row.response.generationId,projected:projected(),consultationTime:context.at,clockTrusted:row.realtime?.body?clockTrusted:true};
  const views=WenareRealtimeCore.merge(neighbours.filter(Boolean),row.realtime?.body,opts);
  return {stop:place.name,line:service.lineName,destination:item.event.destinationName,mode:service.mode,reference:detailNow,projected:opts.projected,rows:neighbours.map(e=>e?views.find(v=>v.key===WenareRealtimeCore.visitKey(e))?.view:null)};
 };
 if(projected()?item.view.active&&item.view.time<context.at+3600000:logic.imminent(item.view,reference))observations.push({service,...item});}}
 return logic.directionGroups(observations).map(group=>({...group,tripChoices:choices.filter(event=>
  event.lineId===group.lineId&&(event.gtfsDirectionId??null)===group.gtfsDirectionId&&
  (group.gtfsDirectionId!==null||event.directionId===group.events[0].event.directionId))}));
}
function projectionNotice(){
 if(!projected())return '';
 const rows=[...results.values()].filter(row=>!row.refreshPending);
 const outside=rows.filter(row=>row.code==='projection_outside_coverage').length;
 const limits=rows.map(row=>row.response?.projectionLimit).filter(Number.isFinite);
 const notices=[];
 if(outside)notices.push(outside===rows.length?'Heure hors de la période couverte.':'Couverture partielle à l’heure choisie.');
 if(limits.length)notices.push('Selon la ligne, horaires jusqu’à '+hour(Math.min(...limits))+'.');
 return notices.join(' ');
}
function select(){dataIssues=false;const wall=Date.now(),mono=performance.now(),all=[...new Map([...railScanned,...scanned].map(p=>[p.id,p])).values()],groups=new Map(all.map(p=>[p.id,groupsFor(p,wall,mono)])),sections=logic.selectSections(scanned,groups,railScanned);places=sections.primary;railPlaces=sections.rail;}
function render(){
 scheduleMeasurement();
 const active=document.activeElement,focusedLine=active?.classList.contains('multi-line-trigger')?{placeId:active.dataset.placeId,lineId:active.dataset.lineId}:null,focusedTeleport=active?.dataset.nearbyTeleport,focusedTrip=active?.classList.contains('trip-calls-trigger')?{placeId:active.dataset.placeId,lineId:active.dataset.lineId,direction:active.dataset.direction,groupKey:active.dataset.groupKey}:null;
 select();controls();
 if(!loading)for(const id of expanded){const point=[...places,...railPlaces].find(p=>p.id===id);if(new Set(point?.groups.map(g=>g.lineId)).size<2){expanded.delete(id);preferredLine.delete(id);}}
 if(!loading)for(const [id,lineId] of preferredLine){const point=[...places,...railPlaces].find(p=>p.id===id);const ids=new Set(point?.groups.map(g=>g.lineId));if(!expanded.has(id)||ids.size<2||!ids.has(lineId))preferredLine.delete(id);}
 const signature=JSON.stringify({revision:context.revision,expanded:[...expanded],preferredLine:[...preferredLine],loading,dataIssues,places:[...places,...railPlaces].map(p=>[p.id,...p.groups.map(g=>[g.key,...g.events.map(i=>i.event.id)])])});if(signature===structureKey){const views=new Map([...places,...railPlaces].flatMap(p=>p.groups.flatMap(g=>g.events.map(i=>[pairKey(p,i),i.view]))));WenareRealtimeUI.refresh(views);return;}structureKey=signature;const focusedPlace=document.activeElement?.classList.contains('place-toggle')?document.activeElement.dataset.placeId:null;$('nearbyCards').replaceChildren();$('railCards').replaceChildren();$('railOverview').hidden=!railPlaces.length;if(!places.length&&center()&&enabled)$('nearbyCards').append(element('p',loading?'⏳ Recherche des départs dans les 60 minutes…':projectionNotice()||(dataIssues?'⚠ Horaires indisponibles ou expirés. Réessayez avec une connexion.':'🔎 Aucun départ dans les 60 minutes à moins de '+radius.toLocaleString('fr-FR')+' m.'),'nearby-empty'));
 for(const {i,place,target,prefix} of [...places.map((place,i)=>({place,i,target:'nearbyCards',prefix:'place'})),...railPlaces.map((place,i)=>({place,i,target:'railCards',prefix:'rail'}))]){
 const card=element('article',undefined,'departure-place');card.dataset.view='directions';
 const normalLines=logic.lineRows(place.groups).sort((a,b)=>a.lineName.localeCompare(b.lineName,'fr',{numeric:true}));
 const multi=normalLines.length>1,open=multi&&expanded.has(place.id),visible=!multi||open,chosen=open&&normalLines.some(l=>l.lineId===preferredLine.get(place.id))?preferredLine.get(place.id):null;
 const lines=chosen===null?normalLines:[...normalLines.filter(l=>l.lineId===chosen),...normalLines.filter(l=>l.lineId!==chosen)];
 const partial=dataIssues,summary=element('div',undefined,'place-summary'),detailId=prefix+'-detail-'+i;
 summary.dataset.placeId=String(place.id);summary.classList.toggle('station-repliable',multi);
 const row1=element('div',undefined,'summary-row place-heading'),title=element('h2',place.name,'place-name');title.title=place.name;
 const walk=context.mode==='exploration'?'Depuis le point exploré':'🚶 ≈ '+core.walkingMinutes(place.distance)+' min';
 row1.append(element('span','📍','place-pin'),title,element('span',Math.ceil(place.distance)+' m','place-distance'));
 if(multi){
  const toggle=element('button',place.name,'place-toggle');toggle.type='button';toggle.dataset.placeId=String(place.id);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-controls',detailId);
  row1.append(element('span',open?'⌃':'⌄','place-chevron'),toggle);
  row1.onclick=()=>{preferredLine.delete(place.id);if(expanded.has(place.id))expanded.delete(place.id);else expanded.add(place.id);render();};
 }
 summary.append(row1,element('div',walk,'station-walk'));
 const detail=element('div',undefined,'place-detail station-directions');detail.id=detailId;detail.hidden=!visible;
 if(!visible){
  const badges=element('div',undefined,'multi-line-badges');badges.setAttribute('role','group');badges.setAttribute('aria-label','Lignes proposées à '+place.name);
  for(const line of lines){
   const action=element('button',(line.mode==='bus'?'':icon(line.mode)+' ')+line.lineName,'line-badge multi-line-trigger mode-'+line.mode);
   action.type='button';action.dataset.placeId=String(place.id);action.dataset.lineId=line.lineId;action.title=label(line.mode)+' '+line.lineName;
   action.setAttribute('aria-label',action.title+' : afficher en premier les départs à '+place.name);action.setAttribute('aria-controls',detailId);action.setAttribute('aria-expanded','false');
   paintBadge(action,line.lineId);
   action.onclick=event=>{event.stopPropagation();preferredLine.set(place.id,line.lineId);expanded.add(place.id);render();Array.from(document.querySelectorAll('.place-toggle')).find(b=>b.dataset.placeId===String(place.id))?.focus({preventScroll:true});};
   badges.append(action);
  }
  summary.append(badges);
 }else{
  const list=element('ul',undefined,'all-departures direction-list');
  for(const line of lines)for(const group of line.directions){
   const li=element('li',undefined,'direction-group');li.dataset.lineId=group.lineId;li.dataset.groupKey=group.key;
   const row=element('div',undefined,'direction-row'),action=element('button',(group.mode==='bus'?'':icon(group.mode)+' ')+group.lineName,'line-badge trip-calls-trigger direction-badge mode-'+group.mode);
   action.type='button';paintBadge(action,group.lineId);action.dataset.placeId=String(place.id);action.dataset.lineId=group.lineId;action.dataset.direction=String(group.gtfsDirectionId??'unknown');action.dataset.groupKey=group.key;
   action.title='Voir tous les arrêts jusqu’au terminus';action.setAttribute('aria-label',label(group.mode)+' '+group.lineName+' vers '+group.nextName+' : voir les arrêts jusqu’au terminus');
   action.setAttribute('aria-expanded','false');action.setAttribute('aria-controls','tripCallsDialog');
   action.onclick=event=>{event.stopPropagation();window.WenareTripCallsUI?.open(group,place,action);};
   const name=element('span',(group.gtfsDirectionId===null?'Sens non renseigné · ':'')+group.nextName,'sense-name direction-name');name.title=group.nextName;name.dataset.gtfsDirectionId=group.gtfsDirectionId??'unknown';name.dataset.nextPlaceId=group.nextPlaceId;
   const times=element('span',undefined,'departure-times direction-times');
   times.append(pairNode(place,group.events[0],group.mode,'summary'));
   if(group.events[1]){
    const following=element('span',undefined,'sense-following direction-following');following.append(document.createTextNode(' ('),pairNode(place,group.events[1],group.mode,'summary',true),document.createTextNode(')'));following.title='Suivant vers '+(group.events[1].event.destinationName||'Destination non renseignée');times.append(following);
   }
   row.append(action,name,times);li.append(row);list.append(li);
  }
  detail.append(list);
  const notice=(partial?'⚠ Certains horaires sont indisponibles · ':'')+(projectionNotice()||'');if(notice)detail.append(element('small',notice,'station-notice'));
  const commands=element('div',undefined,'station-actions');
  const walking=element('button','🚶 Y aller à pied','walk-button');walking.type='button';walking.onclick=()=>window.WenareWalkingUI?.open(place);commands.append(walking);
  const point=teleportCore.fromPlace(place);if(point){const jump=teleport.button('Explorer '+place.name,()=>teleport.explore(point));jump.dataset.nearbyTeleport=prefix+'-'+place.id;commands.append(jump);}detail.append(commands);
 }
 summary.append(detail);card.append(summary);$(target).append(card);
 }
 window.WenareTripCallsUI?.reattach?.(loading);
 scheduleRealtime();
 WenareRealtimeUI.syncDialog();
 window.dispatchEvent(new CustomEvent('wenare:map-data',{detail:{source:'transport',revision:context.revision,items:enabled?[...places,...railPlaces].map(p=>({...p,id:String(p.id),category:'transport',mapSummary:p.groups.map(g=>label(g.mode)+' '+g.lineName+' → '+g.nextName+' : '+g.events.map(x=>x.view.label).join(', puis ')).join(' · ')})):[]}}));
 for(const id of ['nearbyCards','railCards'])window.WenareMotion?.cards($(id));
 if(focusedTrip&&!document.querySelector('#tripCallsDialog[open]'))Array.from(document.querySelectorAll('button.trip-calls-trigger')).find(b=>b.dataset.placeId===focusedTrip.placeId&&b.dataset.lineId===focusedTrip.lineId&&b.dataset.groupKey===focusedTrip.groupKey)?.focus({preventScroll:true});
 if(focusedTeleport&&!document.querySelector('dialog[open]'))Array.from(document.querySelectorAll('[data-nearby-teleport]')).find(b=>b.dataset.nearbyTeleport===focusedTeleport)?.focus({preventScroll:true});
 if(focusedPlace)Array.from(document.querySelectorAll('.place-toggle')).find(b=>b.dataset.placeId===focusedPlace)?.focus({preventScroll:true});
 if(focusedLine&&!document.querySelector('dialog[open]')){
  const badge=Array.from(document.querySelectorAll('.multi-line-trigger')).find(b=>b.dataset.placeId===focusedLine.placeId&&b.dataset.lineId===focusedLine.lineId);
  (badge||Array.from(document.querySelectorAll('.place-toggle')).find(b=>b.dataset.placeId===focusedLine.placeId))?.focus({preventScroll:true});
 }
}
async function catalogues(mine){
 const outputs=await Promise.allSettled([
 (async()=>{let record;try{record=await MMIReference.update();}catch{record=await MMIReference.read();}if(!record)throw new Error();return {mode:'metro',lines:record.data.lines,stations:core.catalogue(record.data),locations:record.data.stations,stops:record.data.stops,sha:record.manifest.sha256};})(),
 (async()=>{const record=await WenareMobility.load(controller.signal);return {record,mode:'extra',lines:record.data.lines,stations:core.catalogue(record.data),locations:record.data.stations,stops:record.data.stops,sha:record.manifest.networkSha256};})()
 ]);if(mine!==sequence)return null;sources={};stopIndex=new Map();locations=new Map();lineColours=new Map();const data=[];for(let i=0;i<outputs.length;i++){const r=outputs[i];if(r.status==='fulfilled'){sources[r.value.mode]=r.value;for(const line of r.value.lines)lineColours.set(line.route_id,WenareLineColours.palette(line));data.push(r.value.stations);for(const station of r.value.locations){locations.set(station.id,station);for(const id of station.stop_point_ids)locations.set(id,station);}for(const stop of r.value.stops){stopIndex.set(stop.stop_id,stop);if(!locations.has(stop.stop_id)&&Number.isFinite(stop.stop_lat)&&Number.isFinite(stop.stop_lon))locations.set(stop.stop_id,{id:stop.parent_station||stop.stop_id,lat:stop.stop_lat,lon:stop.stop_lon});}}}
 $('nearbyCoverage').textContent=(sources.extra?.record?.manifest.catalogueVersion===3?'Couverture : métro (16 lignes), '+Object.entries(sources.extra.record.manifest.qa.modeLines||{rer:5,bus:sources.extra.record.manifest.qa.busLines}).map(([mode,count])=>label(mode)+' : '+count).join(' · ')+'. Arrêts disposant de départs théoriques sur la période.':'Couverture : métro (16 lignes), RER A–E et cinq lignes de bus pilotes. Classement parmi les points couverts.')+(outputs.some(r=>r.status==='rejected')?' Certaines données sont indisponibles : propositions partielles.':'');return logic.mergePlaces(data);
}
let timetableReady=null;
function ensureTimetable(){if(window.WenareTimetable?.projectionVersion===1&&typeof window.WenareTimetable.loadMany==='function')return Promise.resolve();if(!timetableReady)timetableReady=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./timetable.js?v=45';script.onload=()=>window.WenareTimetable?.projectionVersion===1&&typeof window.WenareTimetable.loadMany==='function'?resolve():reject(new Error('CLIENT_UPDATE_REQUIRED'));script.onerror=()=>reject(new Error('CLIENT_UPDATE_REQUIRED'));document.head.append(script);}).catch(error=>{timetableReady=null;throw error;});return timetableReady;}
async function loadQueries(queries,mine,pool){
 await Promise.allSettled(['metro','extra'].map(async mode=>{const src=sources[mode],needed=new Set(queries.filter(s=>(s.mode==='metro'?'metro':'extra')===mode&&(!results.has(s.key)||results.get(s.key).refreshPending)).map(s=>s.lineId)),q=[...new Map(pool.flatMap(p=>p.services).filter(s=>needed.has(s.lineId)&&(!results.has(s.key)||results.get(s.key).refreshPending)).map(s=>[s.key,s])).values()];if(!src||!q.length)return;try{await ensureTimetable();if(mine!==sequence)return;const rows=await WenareTimetable.loadMany(q,src.sha,controller.signal,mode==='metro'?'./distribution/timetable/':'./distribution/mobility/',true,{consultationTime:context.at});if(mine!==sequence)return;for(const row of rows){const previous=results.get(row.query.key);if(row.error&&previous?.response){previous.refreshPending=false;continue;}results.set(row.query.key,{...row,realtime:previous?.realtime||null,clock:row.response?{server:Date.parse(row.response.serverTimeUtc),mono:performance.now(),wall:Date.now()}:null});}}catch(error){if(mine!==sequence)return;for(const service of q){const previous=results.get(service.key);if(previous?.response)previous.refreshPending=false;else results.set(service.key,{error:'Horaires temporairement indisponibles.'});}}}));
 // Restore known cancellations synchronously before rendering the official offer.
 if(realtime&&!projected()&&mine===sequence){
  for(const query of queries){
   const row=results.get(query.key);
   if(row?.response?.generationId)row.realtime=realtime.cached({...query,generationId:row.response.generationId});
  }
 }
}
async function departures(mine){if(mine!==sequence||document.hidden||loading)return;loading=true;
 const domainRadii=window.WenareOpportunitiesUI?.radii();const radii=manualRadius||context.mode==='exploration'?[radius]:domainRadii||logic.RADII.filter(r=>r<=3000);
 if(window.WenareOpportunitiesUI?.transportNeeded()===false){radius=radii[0];scanned=[];railScanned=[];loading=false;render();return;}
 for(const current of radii){if(mine!==sequence)return;radius=current;const pool=candidates.filter(p=>p.distance<=radius);scanned=[];
  for(let i=0;i<pool.length;i+=3){if(mine!==sequence)return;const batch=pool.slice(i,i+3);await loadQueries([...new Map(batch.flatMap(p=>p.services).map(s=>[s.key,s])).values()],mine,pool);if(mine!==sequence)return;scanned.push(...batch);render();if(places.length===3)break;}
  select();if(places.length||manualRadius)break;
 }
 if(mine!==sequence||document.hidden)return;
 const railPool=candidates.filter(p=>p.distance<=radius&&p.services.some(s=>logic.isRail(s.mode))).map(p=>({...p,services:p.services.filter(s=>logic.isRail(s.mode))}));railScanned=[];
 for(let i=0;i<railPool.length;i+=3){if(mine!==sequence)return;const batch=railPool.slice(i,i+3);await loadQueries([...new Map(batch.flatMap(p=>p.services).map(s=>[s.key,s])).values()],mine,railPool);if(mine!==sequence)return;railScanned.push(...batch);render();if(railPlaces.length===3)break;}
 if(mine!==sequence||document.hidden)return;loading=false;render();syncRealtime();say(projectionNotice()||(!candidates.some(p=>p.distance<=radius)?'Aucun arrêt couvert dans ce rayon.':dataIssues?'⚠ Certains horaires sont indisponibles ou expirés. Départs vérifiés uniquement.':places.length?'🕒 60 prochaines minutes · les sens de départ sont regroupés.':'🔎 Aucun départ dans les 60 minutes dans ce rayon.'));
 $('nearbyOverviewAge').textContent=context.mode==='exploration'?'':'Position reçue à '+new Date(lastFix.timestamp).toLocaleTimeString('fr-FR',{timeZone:'Europe/Paris'})+' · précision ±'+Math.round(lastFix.coords.accuracy)+' m'+(lastFix.coords.accuracy>100?' · l’ordre des points proches peut être incertain.':'')+(Array.from(results.values()).some(r=>r.response?.clockSource==='device')?' · horaires calculés avec l’horloge de l’appareil.':'');
 clearInterval(tick);tick=setInterval(()=>render(),1000);clearTimeout(timer);timer=setTimeout(()=>{if(enabled&&!document.hidden)start(true);},60000);
}
async function start(silent=false,reuseFix=false){silent=silent===true&&!!center()&&!!candidates.length;window.dispatchEvent(new Event('wenare:restart'));enabled=true;cancel(!silent);loading=false;if(document.hidden)return;controller=new AbortController();const mine=sequence;if(!silent){say(context.mode==='exploration'?'Recherche des départs autour du point exploré…':'Wenare vous localise et prépare vos départs…');$('nearbyOverviewAge').textContent='';}
 const catalogue=catalogues(mine);
 if(context.mode==='gps'){
 if(!navigator.geolocation){fallback('Localisation indisponible sur cet appareil. Actualisez la page pour réessayer.');return;}
 let fix;try{fix=await physicalPosition(reuseFix);}catch(error){if(mine===sequence)fallback(error.code===1?'Autorisez la localisation pour voir vos départs automatiquement. Autorisez-la dans les paramètres du navigateur, puis actualisez la page.':'Position indisponible. Actualisez la page pour réessayer.');return;}
 if(mine!==sequence||fix.requestId!==physicalRequest)return;acceptPhysical(fix.position);
 }
 const stations=await catalogue;if(mine!==sequence||!stations)return;publishPhysical('stale');if(!stations.length){candidates=[];render();say('⚠ Données de transport indisponibles.');return;}
 if(!silent)results.clear();else for(const row of results.values())row.refreshPending=true;scanned=[];railScanned=[];candidates=core.nearby(stations,center(),stations.length);if(!silent){places=[];render();say('Chargement des horaires de toutes les lignes…');}await departures(mine);
}
async function selectRadius(value){
 if(![250,500,1000,3000,5000,10000].includes(value)||!center()||!enabled)return false;
 manualRadius=true;radius=value;
 if(!candidates.length){controls();return true;}
 cancel();controller=new AbortController();places=[];render();say('Chargement des horaires dans le rayon choisi…');await departures(sequence);return true;
}
document.querySelectorAll('[data-radius]').forEach(button=>button.onclick=()=>selectRadius(Number(button.dataset.radius)));
window.addEventListener('wenare:teleportation',event=>{
 window.WenareTripCallsUI?.close?.(false);context=event.detail;candidates=[];expanded.clear();preferredLine.clear();
 document.querySelector('.theoretical-label').textContent=projected()
  ?'🕒 Départs théoriques à partir de l’heure choisie · 60 min max'
  :'🕒 Terminus du prochain départ · attente (suivant) · 60 min max';
 start(false,true);
});
controls();
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();say('Consultation suspendue pendant votre absence.');}else if(enabled){if(!projected())realtime?.invalidateConfig();start();}});
 window.addEventListener('online',()=>{if(enabled&&!document.hidden){if(!projected())realtime?.invalidateConfig();start(true);}});
 window.addEventListener('pageshow',event=>{if(event.persisted&&enabled){if(!projected())realtime?.invalidateConfig();start();}});
 window.WenareOverview={returnToPosition,selectRadius,resolveStop:call=>teleportCore.resolveStop(call,locations),refreshDepartures(){if(!enabled||!center()||!candidates.length)return;cancel(false);for(const row of results.values())row.refreshPending=true;loading=false;scanned=[];railScanned=[];controller=new AbortController();departures(sequence);},refreshDomain(){if(!enabled||!center()||!candidates.length)return;cancel(false);loading=false;scanned=[];railScanned=[];controller=new AbortController();render();departures(sequence);}};
 start();
})();
