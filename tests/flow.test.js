import test from 'node:test';
import assert from 'node:assert/strict';
import { RiftEngine, WORLDS, SPEED, POS, LANE_X } from '../dist/engine.js';
import { div, mul, sub } from '../dist/operations.js';
import { CrowdMotion, crowdPlan, MAX_CROWD, worldZ } from '../dist/crowd-motion.js';
import { PacketFlow, packetCenter, FLOW_SPEED } from '../dist/flow-motion.js';
import { Instances, TAU } from '../dist/mini3d.js';

const DT=1/60;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const angle=(a,b)=>(b-a+TAU)%TAU;
function game(world=WORLDS[0]){
  const e=new RiftEngine(world);e.rate=0;e.advance=0;e.start();
  const flow=new PacketFlow(),blue=new CrowdMotion('blue'),plan=crowdPlan(e);
  blue.reset(e,plan);
  function tick(dt=DT,renderDt=dt){
    let left=dt;
    while(left>1e-9){const step=Math.min(left,.05);e.step(step);left-=step;}
    const events=e.drainEvents();
    for(const ev of events)flow.capture(ev);
    const plan=crowdPlan(e),old=blue.count;
    flow.update(e,renderDt,plan);
    const sources=flow.takeHandoff(blue.arrivalCapacity(plan,flow.handoffRaw));
    blue.update(e,renderDt,plan,{arrivals:sources});
    return {events,plan,sources,old};
  }
  return {e,flow,blue,tick};
}
function until(g,predicate,limit=300,dt=DT){
  for(let i=0;i<limit;i++){const frame=g.tick(dt);if(predicate(frame))return frame;}
  assert.fail('Expected animation transition never occurred');
}
const trackFor=(g,lineage)=>g.flow.tracks.get(lineage);

test('gate route has exactly coincident endpoints between all four movement phases',()=>{
  for(let lane=0;lane<3;lane++)for(let phase=0;phase<3;phase++){
    const p={lane,phase,originX:LANE_X[lane]+.15,age:0,duration:SPEED[phase]};
    assert(distance(packetCenter(p,1),packetCenter({...p,phase:phase+1},0))<1e-8);
  }
});

test('a seed remains the same character, advances through both gates, and transfers its pose into the actual blue crowd',()=>{
  const g=game();g.e.createSeeds(1,2);const lineage=g.e.packets[0].lineage;
  g.tick();const parent=trackFor(g,lineage).tokens[0],uid=parent.uid;
  let last={...parent},phase=0,n=1,steps=0,arrived=false;
  const transitions=[];
  while(steps++<220&&!arrived){
    const frame=g.tick(),track=trackFor(g,lineage);
    if(track){
      assert.equal(track.tokens[0],parent,'the originating character must not be recreated');
      assert(distance(parent,last)<=FLOW_SPEED*DT+1e-7,'the character must not jump at the gate');
      assert(Math.abs(parent.scale-last.scale)<.15,'scale must interpolate at the gate');
      assert(angle(last.phase,parent.phase)<.17,'walking cycle must remain continuous');
      if(track.phase!==phase){
        if(track.phase>=2)assert(track.tokens.length>n,'a multiplying gate must bloom');
        if(track.phase>=2){
          const child=track.tokens[n];
          assert(child&&distance(child,last)<FLOW_SPEED*DT+1e-7,'new child must be born at a parent');
          assert(child.scale>0&&child.scale<last.scale,'new child starts smaller and grows');
        }
        transitions.push(track.phase);phase=track.phase;n=track.tokens.length;
      }
      last={...parent};
    }else if(frame.events.some(v=>v.type==='arrival')){
      assert.equal(g.e.stats.delivered,297);
      assert.equal(frame.sources[0].uid,uid);
      const k=g.blue.originId.indexOf(uid);
      assert(k>=0&&k<g.blue.count,'the original character must still exist in the field');
      assert(distance({x:g.blue.x[k],z:g.blue.z[k]},last)<=12*DT+1e-5);
      assert(Math.abs(g.blue.size[k]-last.scale)<.06,'entrance must not suddenly miniaturise the character');
      assert(angle(last.phase,g.blue.phase[k])<.17,'walk animation continues across the field handoff');
      assert(g.blue.joining[k]);
      const b=new Instances(MAX_CROWD),joining=new Instances(MAX_CROWD);
      g.blue.fill(b,frame.plan.scale,joining);
      assert(joining.count>0);assert.equal(b.count+joining.count,frame.plan.blueCount);
      // Before combat begins the transferred character continues marching.
      const z=g.blue.z[k];
      for(let i=0;i<54;i++)g.tick();
      assert(g.blue.z[k]<z-1.0);
      assert(g.blue.joining[k],'the familiar must remain readable during its march');
      for(let i=0;i<35;i++)g.tick();
      assert(!g.blue.joining[k]);
      arrived=true;
    }
  }
  assert(arrived);assert.deepEqual(transitions,[1,2,3]);
});

test('characters waiting at a locked gate retain their identities when the rope is opened',()=>{
  const g=game();g.e.createSeeds(2,0);const lineage=g.e.packets[0].lineage;
  g.tick();const first=trackFor(g,lineage).tokens.slice();
  until(g,f=>f.events.some(v=>v.type==='barrier'));
  assert.equal(g.e.lanes[0].waiting,2);
  assert.equal(g.flow.waiting[0][0],first[0]);assert.equal(g.flow.waiting[0][1],first[1]);
  g.e.createSeeds(5,0);
  until(g,f=>f.events.some(v=>v.type==='unlock'));
  const released=[...g.flow.tracks.values()].find(t=>t.lane===0);
  assert(released&&released.tokens.length===7);
  assert(released.tokens.includes(first[0]));assert(released.tokens.includes(first[1]));
  assert.equal(g.flow.waiting[0].length,0);
  const before={...first[0]};g.tick();
  assert(distance(first[0],before)<=FLOW_SPEED*DT+1e-7);
});

test('division shrinks only the excess characters into the retained character',()=>{
  const g=game();g.e.lanes[2].operation=div(3);
  g.e.createSeeds(3,2);const lineage=g.e.packets[0].lineage;
  g.tick();const original=trackFor(g,lineage).tokens.slice();
  until(g,f=>f.events.some(v=>v.type==='operate'&&v.lane===2));
  const track=trackFor(g,lineage);assert.equal(track.tokens.length,1);assert.equal(track.tokens[0],original[0]);
  assert(g.flow.ghosts.some(x=>x.token.uid===original[1].uid));
  assert(g.flow.ghosts.some(x=>x.token.uid===original[2].uid));
  const ghost=g.flow.ghosts[0],size=ghost.token.scale,opacity=ghost.token.shade;
  for(let i=0;i<9;i++)g.tick();
  assert(ghost.token.scale<size);assert(ghost.token.shade<opacity);
  for(let i=0;i<30;i++)g.tick();
  assert(!g.flow.ghosts.includes(ghost));
});

test('a zero-producing gate animates the character shrinking instead of deleting it at the sign',()=>{
  const g=game();g.e.lanes[2].operation=sub(4);
  g.e.createSeeds(1,2);const lineage=g.e.packets[0].lineage;
  g.tick();const token=trackFor(g,lineage).tokens[0];
  const f=until(g,f=>f.events.some(v=>v.type==='operate'&&v.count===0));
  assert.equal(f.plan.blue,0);assert(!trackFor(g,lineage));
  const ghost=g.flow.ghosts.find(x=>x.token===token);
  assert(ghost&&token.shade>0&&token.scale>.01);
  const list=new Instances(MAX_CROWD),waiting=new Instances(640);g.flow.fill(list,waiting);
  assert(list.count>0);for(let i=0;i<40;i++)g.tick();
  assert(!g.flow.ghosts.length);assert.equal(g.e.blue,0);
});

test('even when a slow frame passes a gate boundary the character retains its identity and its exit pose',()=>{
  const g=game();g.e.createSeeds(1,2);const lineage=g.e.packets[0].lineage;
  g.tick(.2);const parent=trackFor(g,lineage).tokens[0];
  let last={...parent},arrived=false;
  for(let i=0;i<15;i++){
    const f=g.tick(.20),track=trackFor(g,lineage);
    if(track){
      assert.equal(track.tokens[0],parent);
      assert(distance(parent,last)<=FLOW_SPEED*.20+1e-6);last={...parent};
    }else if(f.events.some(v=>v.type==='arrival')){
      const k=g.blue.originId.indexOf(parent.uid);
      assert(k>=0&&k<g.blue.count);
      assert(distance({x:g.blue.x[k],z:g.blue.z[k]},last)<=12*.20+1e-5);
      assert(g.blue.z[k]<worldZ(POS.shared+.12));arrived=true;break;
    }
  }
  assert(arrived);
});

test('queued characters survive even if unlock and a zero-producing gate occur in the same slow frame',()=>{
  const g=game();g.e.lanes[0].operation=sub(7);g.e.createSeeds(2,0);
  g.tick();const lineage=g.e.packets[0].lineage,first=trackFor(g,lineage).tokens[0];
  until(g,f=>f.events.some(v=>v.type==='barrier'));
  g.e.createSeeds(5,0);
  // First render shortly before the five new seeds hit the rope.
  g.tick(.63,.63);
  const f=g.tick(.5,.2);
  assert(f.events.some(v=>v.type==='unlock'));
  assert(f.events.some(v=>v.type==='operate'&&v.count===0));
  assert(g.flow.ghosts.some(v=>v.token===first));
  assert.equal(g.flow.releaseBank[0].length,0);
});

test('a million-unit wave transfers real portal poses and retains the exact shared display ratio',()=>{
  const g=game();g.e.createSeeds(103,1);const lineage=g.e.packets[0].lineage;
  g.tick();const uid=trackFor(g,lineage).tokens[0].uid;
  const f=until(g,f=>f.events.some(v=>v.type==='arrival'));
  assert.equal(g.e.stats.delivered,1_009_503);
  assert(f.sources.length>1000);
  assert(f.sources.some(x=>x.uid===uid));
  assert.equal(g.blue.count,f.plan.blueCount);
  assert(Math.abs(f.plan.blueCount/f.plan.visible-g.e.blue/(g.e.blue+g.e.red))<=1/f.plan.visible);
  assert(g.blue.count>f.sources.length);
  const k=g.blue.originId.indexOf(uid);assert(k>=0&&k<g.blue.count);
  const cloneIndex=f.sources.length,source=f.sources[0];
  assert(distance({x:g.blue.x[cloneIndex],z:g.blue.z[cloneIndex]},source)<=12*DT+.05);
  assert(g.blue.size[cloneIndex]<g.blue.size[k]);
  const b=new Instances(MAX_CROWD),j=new Instances(MAX_CROWD);
  g.blue.fill(b,f.plan.scale,j);
  assert.equal(b.count+j.count,f.plan.blueCount);assert(j.count>0);
});

test('the common density scale merges surplus exit representatives gradually instead of discarding the stream',()=>{
  const g=game();g.e.red=30_000_000;g.e.redInitial=g.e.red;
  g.e.lanes[2].operation=mul(16);g.e.shared.operation=mul(1);
  g.e.createSeeds(1,2);const lineage=g.e.packets[0].lineage;g.tick();
  const uid=trackFor(g,lineage).tokens[0].uid;
  const f=until(g,f=>f.events.some(v=>v.type==='arrival'));
  assert.equal(g.e.blue,16);assert.equal(f.plan.blueCount,1);assert.equal(f.sources.length,1);
  assert.equal(f.sources[0].uid,uid);assert(g.flow.ghosts.length>=15);
  const ghost=g.flow.ghosts[0],size=ghost.token.scale;
  g.tick();assert(ghost.token.scale<size&&ghost.token.shade>0);
  assert.equal(g.blue.count,1);
});

test('arriving characters still cross into the field while the net blue count is falling',()=>{
  const g=game();g.e.blue=50_000;g.e.engaged=g.e.blue;g.blue.reset(g.e);
  g.e.createSeeds(1,2);const lineage=g.e.packets[0].lineage;g.tick(.2);
  const uid=trackFor(g,lineage).tokens[0].uid;
  const f=until(g,f=>f.events.some(v=>v.type==='arrival'),30,.2);
  assert(f.plan.blueCount<=f.old,'the ongoing cancellation outweighs the new wave');
  assert(f.sources.length>0);
  const k=g.blue.originId.indexOf(uid);
  assert(k>=0&&k<g.blue.count&&g.blue.joining[k]);
  assert.equal(g.blue.count,f.plan.blueCount);
  assert(Math.hypot(g.blue.x[k]-f.sources[0].x,g.blue.z[k]-f.sources[0].z)<=12*.20+1e-5);
});
