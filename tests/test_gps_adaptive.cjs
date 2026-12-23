const test=require('node:test'),assert=require('node:assert/strict');
const gps=require('../nearby.js');
const t=Date.parse('2026-12-23T08:00:00Z');
const fix=(m=0,dt=0,accuracy=10,speed=null)=>({timestamp:t+dt,coords:{latitude:48.9+m/111195,longitude:2.1,accuracy,speed}});
test('cadence bornée : inconnue, immobilité, marche, vélo, bus, voiture, train',()=>{
 assert.equal(gps.gpsInterval(null),5000);assert.equal(gps.gpsInterval(0),30000);
 for(const [kmh,delay] of [[2,45000],[5,18000],[20,4500],[30,3000],[50,2000],[100,2000]])assert.equal(gps.gpsInterval(kmh/3.6),delay);
});
test('vitesse native, repli géodésique et bruit GPS',()=>{
 assert.equal(gps.gpsSpeed(null,fix(0,0,10,5)),5);
 assert.equal(gps.gpsSpeed(fix(),fix(9,5000,15)),0);
 assert.ok(Math.abs(gps.gpsSpeed(fix(),fix(60,6000,10))-10)<0.02);
 assert.equal(gps.gpsSpeed(fix(),fix(10000,5000)),null);
 assert.equal(gps.gpsSpeed(fix(),fix(25,5000,200)),null);
 assert.equal(gps.gpsSpeed(fix(),fix(60,0)),null);
});
test('stationnarité, réaccélération, freinage et lissage',()=>{
 let m=gps.gpsMotion(null,null,fix(0,0,10,0));assert.equal(m.speed,0);
 m=gps.gpsMotion(m,fix(),fix(60,6000,10,10));assert.equal(m.speed,10);
 m=gps.gpsMotion(m,fix(),fix(40,10000,10,8));assert.ok(m.speed>8&&m.speed<10);
 m=gps.gpsMotion(m,fix(),fix(40,20000,10,0));assert.equal(m.speed,0);
});
test('position récente admissible, affinage, rejet callback ancien, imprécision excessive',()=>{
 assert.equal(gps.gpsNeedsRefinement(fix(0,0,10),t),false);
 assert.equal(gps.gpsNeedsRefinement(fix(0,0,150),t),true);
 assert.equal(gps.gpsNeedsRefinement(fix(0,0,10),t+10000),true);
 assert.equal(gps.gpsBetter(fix(0,5000),fix(20,0),t+5000),false);
 assert.equal(gps.gpsBetter(fix(0,0,10),fix(10,5000,200),t+5000),false);
 assert.equal(gps.gpsBetter(fix(0,0,150),fix(5,5000,10),t+5000),true);
 assert.equal(gps.gpsBetter(null,fix(0,0,1001),t),false);
 assert.equal(gps.gpsBetter(null,fix(),t+61000),false);
});
test('proximité : 25 m sous réserve de marge d’erreur et amélioration significative',()=>{
 assert.equal(gps.gpsRecenter(fix(),fix(5,10000)),false);
 assert.equal(gps.gpsRecenter(fix(),fix(30,10000)),true);
 assert.equal(gps.gpsRecenter(fix(0,0,100),fix(30,10000,100)),false);
 assert.equal(gps.gpsRecenter(fix(0,0,100),fix(5,10000,10)),true);
});
