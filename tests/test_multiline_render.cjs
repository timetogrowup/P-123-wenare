const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const logic=require('../nearby.js'),source=fs.readFileSync(require.resolve('../nearby-ui.js'),'utf8');
const renderSource=source.slice(source.indexOf('function render(){'),source.indexOf('async function catalogues('));
function fixture(){
 class Node{
  constructor(tag,text,cls=''){this.tagName=tag.toUpperCase();this.textContent=text||'';this.className=cls;this.dataset={};this.attributes={};this.children=[];this.style={cssText:''};this.hidden=false;this.classList={contains:n=>this.className.split(' ').includes(n),add:n=>this.className+=' '+n,toggle:(n,on)=>{if(on)this.className+=' '+n;else this.className=this.className.split(' ').filter(x=>x!==n).join(' ')}};}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(n,v){this.attributes[n]=String(v)}
  getAttribute(n){return this.attributes[n]}
  insertBefore(child,before){this.children.splice(this.children.indexOf(before),0,child)}
  get lastChild(){return this.children.at(-1)}
  focus(){document.activeElement=this}
 }
 const nodes=Object.fromEntries(['nearbyCards','railCards','railOverview'].map(id=>[id,new Node('div')]));
 function descendants(n){return [n,...n.children.flatMap(descendants)]}
 const all=cls=>Object.values(nodes).flatMap(descendants).filter(n=>n.classList.contains(cls));
 const document={activeElement:null,createElement:n=>new Node(n),createTextNode:t=>new Node('text',t),querySelector:()=>null,querySelectorAll:s=>s==='.place-toggle'?all('place-toggle'):s==='.multi-line-trigger'?all('multi-line-trigger'):[]};
 const group=(lineId,lineName,gtfsDirectionId,mode='bus')=>({lineId,lineName,mode,key:lineId+gtfsDirectionId,gtfsDirectionId,nextName:'Terminus '+gtfsDirectionId,nextPlaceId:gtfsDirectionId,events:[{event:{id:lineId+gtfsDirectionId,scheduledTimeUtc:'2026-12-23T06:25:00Z',destinationName:'Terminus'},view:{time:100,label:'Dans 2 min'}}]});
 const mono={id:'mono',name:'Monoligne',distance:100,groups:[group('m','6501','0'),group('m','6501','1')],services:[]};
 const multi={id:'multi',name:'Multiligne',distance:200,groups:[group('a','6502','0'),group('b','6510','0'),group('b','6510','1'),group('c','6503','0'),group('d','6504','0'),group('e','6505','0'),group('f','6510','0','tram')],services:[]};
 const rail={id:'rail',name:'Gare',distance:300,groups:[group('r1','A','0','rer'),group('r2','J','0','train')],services:[]};
 const original=[...multi.groups];const ctx=vm.createContext({document,window:{dispatchEvent(){},WenareMotion:{cards(){}}},CustomEvent:class{},$:id=>nodes[id],logic,core:{walkingMinutes:()=>3},teleportCore:{fromPlace:()=>null},context:{revision:1,mode:'gps'},places:[mono,multi],railPlaces:[rail],preferredLine:new Map(),expanded:new Set(),structureKey:null,loading:false,dataIssues:false,enabled:true,center:()=>true,select(){},controls(){},scheduleMeasurement(){},scheduleRealtime(){},projected:()=>false,projectionNotice:()=>'',WenareRealtimeUI:{refresh(){},syncDialog(){}},pairKey:(p,i)=>p.id+i.event.id,pairNode:()=>new Node('span','2′','passage-chip'),element:(t,x,c)=>new Node(t,x,c),badge:g=>new Node('span',g.lineName,'line-badge'),paintBadge:(e,id)=>{e.dataset.officialColour=id;return e},label:m=>m,icon:m=>m});
 vm.runInContext(renderSource,ctx);
 const render=()=>ctx.render(),card=id=>[...nodes.nearbyCards.children,...nodes.railCards.children].find(n=>descendants(n).some(e=>e.classList.contains('place-summary')&&e.dataset.placeId===id));
 const find=(id,cls)=>descendants(card(id)).filter(n=>n.classList.contains(cls));
 const lineIds=(id,cls)=>find(id,cls).map(n=>n.dataset.lineId);
 const click=(id,line)=>{const b=find(id,'multi-line-trigger').find(n=>n.dataset.lineId===line);assert.ok(b);document.activeElement=b;let stopped=false;b.onclick({stopPropagation(){stopped=true}});assert.equal(stopped,true)};
 const toggle=id=>{document.activeElement=find(id,'place-toggle')[0];find(id,'place-heading')[0].onclick()};
 return {ctx,render,card,find,lineIds,click,toggle,multi,original,document};
}
test('monoligne à badge répété, multiligne exhaustif, couleurs et homonymes, deux sections',()=>{const f=fixture();f.render();assert.equal(f.find('mono','direction-group').length,2);assert.equal(f.find('mono','trip-calls-trigger').length,2);assert.equal(f.find('mono','place-toggle').length,0);assert.deepEqual(f.lineIds('mono','trip-calls-trigger'),['m','m']);assert.equal(f.find('mono','place-detail')[0].hidden,false);assert.equal(f.find('mono','multi-line-trigger').length,0);assert.deepEqual(f.lineIds('multi','multi-line-trigger'),['a','c','d','e','b','f']);assert.equal(f.find('multi','summary-extra').length,0);assert.equal(f.find('multi','direction-group').length,0);assert.equal(f.find('multi','place-detail')[0].hidden,true);assert.equal(f.find('multi','multi-line-trigger').every(b=>b.getAttribute('aria-expanded')==='false'&&b.dataset.officialColour===b.dataset.lineId),true);assert.deepEqual(f.lineIds('rail','multi-line-trigger'),['r1','r2']);});
test('choix conserve chaque direction et toutes les autres lignes ; repli, nouveau choix et focus',()=>{const f=fixture();f.render();f.click('multi','b');assert.equal(f.find('multi','place-detail')[0].hidden,false);assert.equal(f.lineIds('multi','direction-group')[0],'b');assert.deepEqual(f.lineIds('multi','trip-calls-trigger'),['b','b','a','c','d','e','f']);assert.equal(f.document.activeElement.classList.contains('place-toggle'),true);f.render();assert.equal(f.lineIds('multi','direction-group')[0],'b');f.toggle('multi');assert.equal(f.find('multi','place-detail')[0].hidden,true);assert.deepEqual(f.lineIds('multi','multi-line-trigger'),['a','c','d','e','b','f']);f.click('multi','e');assert.equal(f.lineIds('multi','trip-calls-trigger')[0],'e');f.toggle('multi');f.toggle('multi');assert.equal(f.lineIds('multi','direction-group')[0],'a');});
test('actualisation : état stable, disparition de la priorité, passage à une seule ligne',()=>{const f=fixture();f.render();f.click('multi','b');f.multi.groups=f.original.map(g=>({...g,events:g.events.map(i=>({...i,event:{...i.event,id:i.event.id+'-refresh'}}))}));f.render();assert.equal(f.lineIds('multi','direction-group')[0],'b');f.multi.groups=f.multi.groups.filter(g=>g.lineId!=='b');f.render();assert.equal(f.lineIds('multi','direction-group')[0],'a');assert.equal(f.ctx.preferredLine.has('multi'),false);f.multi.groups=f.multi.groups.filter(g=>g.lineId==='a');f.render();assert.equal(f.find('multi','multi-line-trigger').length,0);assert.equal(f.find('multi','direction-group').length,1);assert.equal(f.find('multi','place-detail')[0].hidden,false);});
