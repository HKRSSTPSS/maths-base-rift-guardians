// Stateful, continuous character motion for the entire gate journey.
// Logical packets may change phase/id/count in one simulation step; their
// visible members retain their identity, pose, and position across it.
import { POS, LANE_X, clamp } from './engine.js?v=5.0.0';
import { crowdPlan, visualPacketCount, PACKET_CAPACITY, worldX, worldZ, halfWidth, lerp, seedRandom, perspectiveCompensation } from './crowd-motion.js?v=5.0.0';

const TAU=Math.PI*2;
const smooth=t=>t*t*(3-2*t);
const frac=x=>x-Math.floor(x);
const MAX_POST_GATE=1800;
export const FLOW_SPEED=26;

export function packetCenter(p,t=clamp(p.age/p.duration,0,1)){
  const u=LANE_X[p.lane];let y,x=u,yaw=0;
  if(p.phase===0){
    y=lerp(POS.core-.019,POS.rope+.012,t);x=lerp(p.originX??u,u,smooth(t));
    yaw=clamp(-Math.atan2((u-(p.originX??u))*halfWidth(y),5),-1,1);
  }else if(p.phase===1)y=lerp(POS.rope+.012,POS.gate,t);
  else if(p.phase===2){y=lerp(POS.gate,POS.shared,t);x=u*(1-smooth(t));yaw=Math.sign(u)*.48*Math.sin(Math.PI*t);}
  else{y=lerp(POS.shared,POS.arrival,t);x=0;}
  return {x:worldX(x,y),z:worldZ(y),y,yaw};
}

export function queueSlot(lane,g,i){
  const col=[0,-1,1,-2,2,-3,3][i%7],row=Math.floor(i/7),cx=worldX(LANE_X[lane],POS.rope),off=col*.37+(seedRandom(i*7.9+lane)-.5)*.08;
  const bow=g.initial?clamp(1-g.remaining/g.initial,0,1)*.96:0;
  const bend=bow*Math.cos(clamp(off/(halfWidth(POS.rope)*.28),-.97,.97)*Math.PI*.5);
  return {x:cx+off,z:worldZ(POS.rope)-bend+.38+row*.30+(seedRandom(i*11.1+2)-.5)*.09,yaw:0,scale:.81,gait:.23};
}

function packShape(p,n,fieldScale){
  const t=clamp(p.age/p.duration,0,1),center=packetCenter(p,t);
  const base=clamp(.91/Math.pow(Math.max(1,n/16),.27),.16,.91);
  const span=Math.sqrt(n)*base*.72;
  let width,depth;
  if(p.phase===0){width=Math.min(1.25,.25+Math.sqrt(n)*.19);depth=.28+Math.min(.65,Math.sqrt(n)*.10);}
  else if(p.phase===1){width=p.released?lerp(2.65,1.22,smooth(t)):Math.min(1.55,.35+Math.sqrt(n)*.19);depth=p.released?lerp(2.6,.60,smooth(t)):.55;}
  else if(p.phase===2){width=lerp(clamp(span,.72,3.55),clamp(span*1.15,1.05,4.25),smooth(t));depth=clamp(span*.87,.48,2.55);}
  else{width=lerp(clamp(span*.46,1,2.7),clamp(span*1.36,3.3,7.0),smooth(t));depth=lerp(.72,clamp(span*.74,1.25,2.8),smooth(t));}
  // Stay recognisable as the stream crosses the upper gate. The field
  // handoff will ease into its common scale while the characters march.
  const size=p.phase===3?lerp(base,Math.max(fieldScale*1.18,base*.95),smooth(t)):base;
  return {center,width,depth,size,t};
}

function poseAt(shape,token,n){
  const c=shape.center;
  return {x:c.x+(n===1?0:token.offsetX*shape.width),z:c.z+(n===1?0:token.offsetZ*shape.depth),yaw:c.yaw,scale:shape.size*token.variation,gait:1};
}

function move(token,target,dt,rate=25,maxSpeed=FLOW_SPEED){
  if(dt<=0)return;
  const dx=target.x-token.x,dz=target.z-token.z,d=Math.sqrt(dx*dx+dz*dz);
  const f=Math.min(1-Math.exp(-dt*rate),maxSpeed*dt/Math.max(.001,d));
  token.x+=dx*f;token.z+=dz*f;
  token.scale=lerp(token.scale,target.scale,1-Math.exp(-dt*8.0));
  token.yaw=lerp(token.yaw,target.yaw??0,1-Math.exp(-dt*14));
  token.gait=lerp(token.gait,target.gait??1,1-Math.exp(-dt*10));
  // Integrate the walk cycle with time. Changing stride speed at a gate
  // never jumps to a different animation frame.
  token.phase=(token.phase+dt*(.65+token.gait*.66)*TAU)%TAU;
}

// Use the predicted common arena sample for the exit stream. Before the
// common gate, seeds and small products are still shown individually.
export function exitRepresentatives(p,engine,plan,previous=0,previousRaw=p.previousCount??p.count){
  const future=crowdPlan({...engine,blue:engine.blue+p.count});
  let target=Math.max(1,future.blueCount-plan.blueCount);
  // A multiplying gate must never visually thin its stream at the bar.
  if(p.count>=previousRaw&&previous)target=Math.max(target,previous+(p.count>previousRaw?Math.max(1,Math.ceil(previous*.14)):0));
  if(p.count<previousRaw&&previous)target=Math.min(target,previous);
  return Math.max(1,Math.min(MAX_POST_GATE,p.count,target));
}

export class PacketFlow {
  constructor(capacity=PACKET_CAPACITY){this.capacity=capacity;this.reset();}
  reset(){
    this.tracks=new Map();this.waiting=[[],[],[]];this.releaseBank=[[],[],[]];
    this.completed=new Map();this.ghosts=[];this.handoff=[];this.handoffRaw=0;this.serial=0;this.active=0;this.lastTransfer=0;
  }
  capture(event){
    if(event.lineage==null)return;
    if(event.type==='barrier'||event.type==='arrival'||(event.type==='operate'&&event.count===0))
      this.completed.set(event.lineage,{...event,kind:event.type});
  }
  token(lineage,index,origin,small=false){
    const j=lineage*31.73+index*9.37,uid=++this.serial;
    return {uid,originId:uid,lineage,index,
      offsetX:frac(seedRandom(lineage*8.13+.18)+index*.7548776662466927+(seedRandom(j)-.5)*.06)-.5,
      offsetZ:frac(seedRandom(lineage*2.13+3.1)+index*.5698402909980532+(seedRandom(j*3.7)-.5)*.06)-.5,
      variation:.94+seedRandom(j+17.4)*.12,
      x:origin.x,z:origin.z,yaw:origin.yaw??0,
      scale:small?Math.max(.042,(origin.scale??.88)*.30):(origin.scale??.88),
      phase:origin.phase!=null?origin.phase+(small?seedRandom(j*3.7)*.72:0):seedRandom(j*3.7)*TAU,gait:origin.gait??1,shade:.95+seedRandom(j*7.1)*.11};
  }
  detach(track){
    if(!track)return [];
    this.tracks.delete(track.lineage);this.active-=track.tokens.length;
    return track.tokens;
  }
  retire(token,target=null,duration=.53){
    // These are short shrink/merge animations, not additional arena units.
    if(this.ghosts.length>=this.capacity)return;
    this.ghosts.push({token,age:0,duration,startScale:token.scale,x:target?.x??token.x,z:target?.z??token.z-.8});
  }
  completeEvents(engine,plan){
    this.handoff=[];this.handoffRaw=0;
    for(const [lineage,e] of this.completed){
      const track=this.tracks.get(lineage);
      let tokens=this.detach(track);
      // At a very slow frame a just-unlocked packet may have already
      // reached a zero-producing first gate. Preserve the queued tokens
      // even when there was no intervening frame to create its track.
      if(!tokens.length&&e.packet?.released){
        const lane=e.packet.lane,bank=this.releaseBank[lane];
        if(bank.length)tokens=bank.splice(0);
        else if(this.waiting[lane].length)tokens=this.waiting[lane].splice(0);
      }
      if(!tokens.length&&e.packet){
        const p=e.packet,base=packetCenter(p,1),n=e.kind==='barrier'?Math.min(e.count,160):
          e.kind==='arrival'?Math.min(MAX_POST_GATE,Math.max(1,Math.round(e.count/Math.max(1,plan.perMarker)))):Math.max(1,Math.min(80,visualPacketCount(p.count,p.phase)));
        const scale=clamp(.89/Math.pow(Math.max(1,n/12),.3),.18,.89);
        for(let i=0;i<n;i++)tokens.push(this.token(lineage,i,{...base,scale}));
      }
      if(e.kind==='barrier')this.waiting[e.lane].push(...tokens);
      else if(e.kind==='arrival'){this.handoff.push(...tokens);this.handoffRaw+=e.count;}
      else for(const token of tokens)this.retire(token,{x:token.x,z:token.z-.65},.45);
    }
    this.completed.clear();
  }
  syncWaiting(engine,dt){
    for(let lane=0;lane<3;lane++){
      const g=engine.lanes[lane],tokens=this.waiting[lane],wants=g.locked?g.waiting:0;
      if(!g.locked&&tokens.length){this.releaseBank[lane]=tokens.splice(0);continue;}
      if(tokens.length>wants){for(const token of tokens.splice(wants))this.retire(token);}
      for(let i=tokens.length;i<wants;i++){
        const pose=queueSlot(lane,g,i);tokens.push(this.token(-1-lane,i,pose));
      }
      for(let i=0;i<tokens.length;i++)move(tokens[i],queueSlot(lane,g,i),dt,16,12);
    }
  }
  resizeTrack(track,p,engine,plan){
    const old=track.tokens.length,oldRaw=track.raw??p.previousCount??p.count;
    const target=p.phase===3?exitRepresentatives(p,engine,plan,old,oldRaw):visualPacketCount(p.count,p.phase);
    // Reserve enough space for the other active packets. Existing positive
    // streams never get dropped simply because another group has spawned.
    const n=Math.max(1,Math.min(target,Math.max(old,this.capacity-this.active+old)));
    const previous=track.tokens.slice();
    if(n<old){
      const surplus=track.tokens.splice(n);
      for(let i=0;i<surplus.length;i++){
        const parent=track.tokens[i%n];
        this.retire(surplus[i],{x:parent.x,z:Math.min(parent.z,surplus[i].z)-.72},.43);
      }
    }
    const shape=packShape(p,n,plan.scale);
    for(let i=track.tokens.length;i<n;i++){
      // Children peel away from an actual parent instead of appearing at a
      // new random slot. The parent itself is never rebuilt.
      const parent=previous.length?previous[i%previous.length]:null;
      const token=this.token(track.lineage,i,parent??{...shape.center,scale:shape.size},!!parent);
      track.tokens.push(token);
    }
    this.active+=track.tokens.length-old;track.phase=p.phase;track.raw=p.count;track.packetId=p.id;
  }
  newTrack(p,engine,plan){
    const lineage=p.lineage??p.id,track={lineage,lane:p.lane,phase:-1,raw:p.previousCount??p.count,tokens:[],packetId:-1};
    const bank=p.released?this.releaseBank[p.lane]:null;
    if(bank?.length){
      // The queued familiars are the very same objects released by the rope.
      track.tokens=bank.splice(0);
      for(let i=0;i<track.tokens.length;i++){
        const v=track.tokens[i];v.lineage=lineage;v.index=i;
        v.offsetX=seedRandom(lineage*7.1+i*3.7)-.5;v.offsetZ=seedRandom(lineage*2.3+i*5.1)-.5;
      }
      this.active+=track.tokens.length;
    }
    this.tracks.set(lineage,track);this.resizeTrack(track,p,engine,plan);
    return track;
  }
  update(engine,dt,plan=crowdPlan(engine)){
    this.completeEvents(engine,plan);this.syncWaiting(engine,dt);
    const live=new Set();
    for(const p of engine.packets){
      const lineage=p.lineage??p.id;live.add(lineage);
      let track=this.tracks.get(lineage);
      if(!track)track=this.newTrack(p,engine,plan);
      else if(track.packetId!==p.id||track.phase!==p.phase||track.raw!==p.count)this.resizeTrack(track,p,engine,plan);
      const shape=packShape(p,track.tokens.length,plan.scale);
      for(const token of track.tokens)move(token,poseAt(shape,token,track.tokens.length),dt);
    }
    for(const [lineage,track] of this.tracks)if(!live.has(lineage)){
      for(const token of this.detach(track))this.retire(token);
    }
    this.updateGhosts(dt);
  }
  // Take actual exit poses, uniformly if the common scale requires fewer
  // slots. Remaining representatives travel and shrink into the formation.
  takeHandoff(wants){
    const sources=this.handoff;this.handoff=[];
    const n=Math.max(0,Math.floor(wants));this.lastTransfer=Math.min(n,sources.length);
    if(!sources.length)return [];
    if(n>=sources.length)return sources;
    const used=new Uint8Array(sources.length),chosen=[];
    for(let i=0;i<n;i++){const ix=Math.floor(i*sources.length/n);used[ix]=1;chosen.push(sources[ix]);}
    for(let i=0;i<sources.length;i++)if(!used[i]){
      const parent=chosen.length?chosen[Math.min(chosen.length-1,Math.floor(i*chosen.length/sources.length))]:null,t=sources[i];
      this.retire(t,{x:parent?lerp(t.x,parent.x,.65):t.x*.70,z:Math.min(t.z-1.15,worldZ(POS.arrival-.024))},.62);
    }
    return chosen;
  }
  updateGhosts(dt){
    if(dt<=0)return;
    let write=0;
    for(const g of this.ghosts){
      g.age+=dt;if(g.age>=g.duration)continue;const p=clamp(g.age/g.duration,0,1),t=g.token;
      const f=1-Math.exp(-dt*8);t.x=lerp(t.x,g.x,f);t.z=lerp(t.z,g.z,f);
      t.scale=Math.max(.009,g.startScale*(1-smooth(p)));t.gait=1;t.shade=.95*(1-smooth(p));
      t.phase=(t.phase+dt*1.31*TAU)%TAU;
      this.ghosts[write++]=g;
    }
    this.ghosts.length=write;
  }
  fill(moving,waiting){
    const add=(batch,t)=>batch.add(t.x,t.z,t.scale,t.yaw,t.phase,t.gait,t.shade,0);
    for(const track of this.tracks.values())for(const t of track.tokens)add(moving,t);
    for(const lane of this.waiting)for(const t of lane)add(waiting,t);
    for(const g of this.ghosts)add(moving,g.token);
  }
}
