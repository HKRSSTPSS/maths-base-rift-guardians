import test from 'node:test';
import assert from 'node:assert/strict';
import { RiftEngine, POS, WORLDS } from '../dist/engine.js';
import { CrowdMotion, crowdPlan, representativeTotal, visualPacketCount, projectedAreaAt, yAtProjectedArea, MAX_CROWD, EXACT_CROWD, worldZ } from '../dist/crowd-motion.js';
import { guardianModel, glitchModel, terrainGeometry, gateGeometry } from '../dist/arena-models.js';
import { Instances, perspective, lookAt, multiplyMat, project } from '../dist/mini3d.js';

test('existing crowd figures are not re-indexed or displaced suddenly when its count changes',()=>{
  const e=new RiftEngine(),c=new CrowdMotion('red',400);c.reset(e);const x=c.x[9],z=c.z[9],u=c.u[9],v=c.v[9];
  e.red*=.8;c.update(e,1/60);assert.equal(c.u[9],u);assert.equal(c.v[9],v);assert(Math.hypot(c.x[9]-x,c.z[9]-z)<.11);
});

test('blue representatives arrive at the convergence entrance and progressively move into the arena',()=>{
  const e=new RiftEngine(),c=new CrowdMotion('blue',500);c.reset(e);e.blue=e.mediumFlow*8;c.update(e,.015);
  assert(Math.abs(c.z[0]-worldZ(POS.arrival))<1.4);const start=c.z[0];
  // A real arriving wave engages after its travel time.
  e.engaged=e.blue;for(let k=0;k<120;k++)c.update(e,1/60);
  assert(c.z[0]<start);assert(c.fade[0]>.98);
  const list=new Instances(500);c.fill(list);assert.equal(list.count,crowdPlan(e,500).blueCount);
  e.blue=0;for(let k=0;k<40;k++)c.update(e,1/60);list.clear();c.fill(list);assert.equal(list.count,0);
});

test('the reported 6,962 to 7,482 screenshot is rendered exactly one for one, with equal formation density',()=>{
  const e=new RiftEngine(WORLDS[1]);e.blue=6962;e.red=7482;e.engaged=e.blue;e.front=.077;
  const p=crowdPlan(e);
  assert.equal(p.blueCount,6962);assert.equal(p.redCount,7482);assert.equal(p.visible,14444);assert.equal(p.perMarker,1);
  assert(Math.abs(p.bluePart-.482)<.00001);
  assert(Math.abs(p.redRange.area/p.blueRange.area-e.red/e.blue)<1e-9);
  assert(p.contactY>.23&&p.contactY<.34,'the red team must not be compressed into a thin top stripe');
  const red=new CrowdMotion('red'),blue=new CrowdMotion('blue'),r=new Instances(MAX_CROWD),b=new Instances(MAX_CROWD);
  red.reset(e,p);blue.reset(e,p);red.fill(r,p.scale);blue.fill(b,p.scale);
  assert.equal(r.count,7482);assert.equal(b.count,6962);
});

test('larger totals grow continuously above the exact-count limit and maintain a single shared ratio',()=>{
  assert.equal(representativeTotal(EXACT_CROWD),EXACT_CROWD);
  const sizes=[16_000,32_000,100_000,236_000,1_000_000,2_000_000,5_000_000,10_000_000];
  for(let i=1;i<sizes.length;i++)assert(representativeTotal(sizes[i])>representativeTotal(sizes[i-1]));
  for(const [b,r] of [[1,1],[1,200000],[0,236250],[236250,0],[6962,7482],[100000,250000],[700000,300000],[2000000,21000],[20_000_000,10_000_000]]){
    const e=new RiftEngine();e.blue=b;e.red=r;e.engaged=b;
    const p=crowdPlan(e);assert.equal(p.blueCount+p.redCount,p.visible);assert(p.visible<=MAX_CROWD);
    if(b+r<=EXACT_CROWD){assert.equal(p.blueCount,b);assert.equal(p.redCount,r);}
    if(b&&r){assert(p.blueCount>=1&&p.redCount>=1);assert(Math.abs(p.blueCount/p.visible-b/(b+r))<=1/p.visible+1e-10);}
    const totalArea=p.redRange.area+p.blueRange.area;
    if(totalArea>0&&b+r>0)assert(Math.abs(p.blueRange.area/totalArea-b/(b+r))<1e-10);
  }
});

test('the actual batches keep their full shared representation while a large group arrives',()=>{
  const e=new RiftEngine(WORLDS[1]);e.blue=3500;e.red=9400;e.engaged=e.blue;
  const r=new CrowdMotion('red'),b=new CrowdMotion('blue'),rb=new Instances(MAX_CROWD),bb=new Instances(MAX_CROWD);
  const old=crowdPlan(e);r.reset(e,old);b.reset(e,old);
  const priorX=b.x[7],priorZ=b.z[7];
  e.blue+=1_500_000;const plan=crowdPlan(e);
  r.update(e,1/60,plan);b.update(e,1/60,plan);r.fill(rb,plan.scale);b.fill(bb,plan.scale);
  assert.equal(rb.count,plan.redCount);assert.equal(bb.count,plan.blueCount);
  assert(plan.visible>old.visible);assert(plan.perMarker>1);
  assert(Math.hypot(b.x[7]-priorX,b.z[7]-priorZ)<=.21);
  for(const list of [rb,bb])assert(list.data.subarray(0,list.count*8).every(Number.isFinite));
});

test('packet animation does not saturate at the previous 85 or 150 figures',()=>{
  for(const phase of [2,3]){
    assert.equal(visualPacketCount(8,phase),8);
    assert(visualPacketCount(1000,phase)>150);
    assert(visualPacketCount(100000,phase)>visualPacketCount(1000,phase));
    assert(visualPacketCount(2_000_000,phase)>visualPacketCount(100000,phase));
  }
});

test('projected area mapping is monotonic and invertible throughout the arena',()=>{
  for(let i=1;i<100;i++)assert(Math.abs(yAtProjectedArea(projectedAreaAt(i/100))-i/100)<.001);
});

test('moving the summoning cart preserves the individual seed origin and packet lineage',()=>{
  const e=new RiftEngine();e.rate=0;e.start();e.select(2,.82);e.createSeeds();const first=e.packets[0];assert.equal(first.originX,.82);
  e.select(0,-.72);for(let k=0;k<20;k++)e.step(.05);const later=e.packets.find(p=>p.lineage===first.lineage);assert(later);assert.equal(later.originX,.82);assert(later.phase>0);
});

test('newly multiplied recruits remain visible in transit before engaging the red crowd',()=>{
  const e=new RiftEngine();e.rate=0;e.start();e.createSeeds(1,2);while(e.stats.delivered===0)e.step(.025);
  assert.equal(e.blue,297);assert.equal(e.engaged,0);assert.equal(Math.round(e.red),e.redInitial);
  for(let k=0;k<80;k++)e.step(.025);assert(e.stats.purified>0);
});

test('procedural humanoids and all terrain vertices have finite geometry and valid layout',()=>{
  for(const geo of [guardianModel(),guardianModel(true),glitchModel(),glitchModel(true),...WORLDS.map(terrainGeometry),...Object.values(gateGeometry(1,WORLDS[0])).filter(v=>typeof v.array==='function')]){
    const data=geo.array();assert(data.length>100);assert.equal(data.length%36,0);assert(data.every(Number.isFinite));
  }
});

test('the 3D camera matrix projects the centre of the terrain into the screen',()=>{
  const size={w:520,h:760},aspect=size.w/size.h,d=54,a=55*Math.PI/180;
  const m=multiplyMat(perspective(37*Math.PI/180,aspect,.2,175),lookAt([0,Math.sin(a)*d,2.3+Math.cos(a)*d],[0,0,2.3]));
  const p=project(m,0,0,2.3,size.w,size.h);assert(Math.abs(p.x-size.w/2)<.001);assert(Math.abs(p.y-size.h/2)<.001);
});
