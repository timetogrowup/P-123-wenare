'use strict';
const CACHE='wenare-shell-v66-faa7dc5322f7';const FILES=['./teleportation.js?v=61','./teleportation-ui.js?v=64','./teleportation.css?v=64','./brand-config.js?v=65-faa7dc5322f7','./wenare-logo.js?v=65','./trip-calls-core.js?v=41','./trip-calls-loader.js?v=41','./trip-calls-ui.js?v=60','./trip-calls.css?v=60','./transport-health.js?v=2','./','./index.html','./theme-motion.js?v=37','./theme-motion.css?v=34','./theme-system.css?v=31','./theme-icons.js?v=31','./vector-basemap.css?v=30','./map-themes.js?v=65','./vector-basemap.js?v=37','./themes.js?v=37','./settings.js?v=37','./settings.css?v=37','./network.js','./departures.js','./timetable.js','./mobility.js','./nearby.js','./nearby-ui.js?v=65','./line-colours.js?v=40','./opportunities.js?v=58','./opportunities-ui.js?v=61','./opportunities.css?v=49','./places-map.css?v=49','./places-map.js?v=28','./places-map-ui.js?v=49','./walking.js?v=22','./walking-ui.js?v=34','./walking.css?v=24','./vendor/leaflet/leaflet.js','./vendor/leaflet/leaflet.css','./vendor/leaflet-rotate/leaflet-rotate.js','./realtime-core.js?v=53','./realtime-loader.js?v=57','./realtime-ui.js?v=65','./realtime.css?v=54','./departures-config.json','./manifest.webmanifest','./icon.svg','./icon.svg?v=64','./icon.svg?v=66','./vayaora-icon-192.png?v=66','./vayaora-icon-512.png?v=66','./vayaora-icon-maskable-512.png?v=66','./vayaora-icon-192.png','./vayaora-icon-512.png','./vayaora-icon-maskable-512.png'].map(path=>path.endsWith('.js')&&!path.includes('?')&&!path.startsWith('./vendor/')?path+'?v='+(['./nearby-ui.js','./nearby.js'].includes(path)?'61':path==='./timetable.js'?'53':['./nearby.js','./mobility.js'].includes(path)?'38':path==='./opportunities-ui.js'?'34':['./nearby.js','./opportunities.js'].includes(path)?'25':'18'):path);
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>(k.startsWith('mmi-shell-')||k.startsWith('wenare-shell-'))&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
const url=new URL(event.request.url);if(url.pathname.startsWith('/api/'))return;if(url.pathname.includes('/distribution/'))return;
// Installation metadata must be refreshed independently of an installed shell.
// Offline fallback remains the qualified manifest of this generation.
if(url.href===new URL('./manifest.webmanifest',self.registration.scope).href){
 event.respondWith(fetch(event.request,{cache:'no-store'}).then(response=>{
  if(response.ok)return response;throw Error('Manifest unavailable');
 }).catch(()=>caches.open(CACHE).then(cache=>cache.match(event.request)).then(response=>response||Response.error())));return;
}
// An activated shell is one coherent generation. A fresh worker precaches its
// entire shell before activation; subsequent navigations cannot overwrite it
// with files belonging to a newer deployment. Non-shell requests remain network-first.
const shellPath=FILES.find(f=>new URL(f,self.registration.scope).href===url.href);
if(shellPath){event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(event.request))||fetch(event.request,{cache:'no-store'})));return;}
event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.match(event.request).then(r=>r||(event.request.mode==='navigate'?caches.open(CACHE).then(cache=>cache.match('./index.html')):Response.error()))));});
