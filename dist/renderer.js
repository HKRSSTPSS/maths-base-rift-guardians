import { POS, LANE_X, clamp, formatNumber } from './engine.js?v=5.0.0';
import { gateLabel } from './operations.js?v=5.0.0';
import { CrowdMotion, crowdPlan, yAtProjectedArea, halfWidth, MAX_CROWD, PACKET_CAPACITY, CLOSE_CAPACITY } from './crowd-motion.js?v=5.0.0';
import { PacketFlow } from './flow-motion.js?v=5.0.0';
import { Instances } from './mini3d.js?v=5.0.0';

const W = 680, H = 960;
const shape = [[.055,.36],[.12,.435],[.27,.463],[.37,.439],[.43,.36],[.485,.26],[.515,.185],[.555,.31],[.62,.44],[.83,.455],[.93,.455],[.973,.405]];
const smooth = t => t * t * (3 - 2 * t);
const mix = (a,b,t) => a + (b-a)*t;
const hash = n => { const v = Math.sin(n * 127.1 + 31.71) * 43758.5453; return v - Math.floor(v); };
const short = n => n > 9999 ? formatNumber(n) : Math.round(n).toLocaleString('en-US');

function half(y) {
  if (y <= shape[0][0]) return W*shape[0][1];
  for (let i=1;i<shape.length;i++) if(y<=shape[i][0]) {
    const a=shape[i-1],b=shape[i]; return W*mix(a[1],b[1],smooth((y-a[0])/(b[0]-a[0])));
  }
  return W*shape.at(-1)[1];
}
function point(x,y) { return {x:W/2+half(y)*x, y:35+(H-67)*y}; }
function polygon(ctx, coords) { ctx.beginPath(); coords.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y)); ctx.closePath(); }
function round(ctx,x,y,w,h,r=8) {
  ctx.beginPath(); ctx.roundRect(x,y,w,h,Math.min(r,w/2,h/2));
}
function boardPath(ctx, dy=0) {
  ctx.beginPath();
  const a=point(-1,.055); ctx.moveTo(a.x,a.y+dy);
  for(let y=.06;y<.973;y+=.008){const p=point(-1,y);ctx.lineTo(p.x,p.y+dy);}
  const b=point(-1,.973),c=point(1,.973);ctx.lineTo(b.x,b.y+dy);ctx.lineTo(c.x,c.y+dy);
  for(let y=.973;y>.055;y-=.008){const p=point(1,y);ctx.lineTo(p.x,p.y+dy);}
  const end=point(1,.055);ctx.lineTo(end.x,end.y+dy);ctx.closePath();
}
function txt(ctx,text,x,y,size=18,color='#fff',align='center',weight=800) {
  ctx.fillStyle=color; ctx.textAlign=align; ctx.textBaseline='middle';
  ctx.font=`${weight} ${size}px "PingFang HK", "Noto Sans CJK HK", "Microsoft JhengHei", "Noto Sans CJK TC", system-ui, sans-serif`;
  ctx.fillText(text,x,y);
}

function makeSprite(side,frame=0) {
  const c=document.createElement('canvas');c.width=48;c.height=56;
  const g=c.getContext('2d');g.scale(1.5,1.5);
  const blue=side==='blue', mid=blue?'#258bea':'#e6465e', deep=blue?'#1761bc':'#ab1837', dark=blue?'#203a65':'#6b1c32', stride=Math.sin(frame/6*Math.PI*2)*3.4;
  g.fillStyle='rgba(0,0,20,.33)';g.beginPath();g.ellipse(17,33,11,3.6,0,0,Math.PI*2);g.fill();
  g.lineCap='round';g.strokeStyle=dark;g.lineWidth=5;for(const s of [-1,1]){g.beginPath();g.moveTo(16+s*3.2,25);g.lineTo(16+s*3.2+s*stride*.28,32+s*stride*.55);g.stroke();g.strokeStyle=blue?'#17263b':'#7a142c';g.lineWidth=4;g.beginPath();g.moveTo(16+s*3.2+s*stride*.28,32+s*stride*.55);g.lineTo(16+s*3.2+s*stride*.28,34+s*stride*.55);g.stroke();g.strokeStyle=dark;g.lineWidth=5;}
  const body=g.createLinearGradient(8,16,23,28);body.addColorStop(0,mid);body.addColorStop(.58,deep);body.addColorStop(1,dark);g.fillStyle=body;round(g,9,15,14,13.5,3);g.fill();
  g.strokeStyle=blue?'#1e62b7':'#ba2343';g.lineWidth=4.7;for(const s of [-1,1]){g.beginPath();g.moveTo(16+s*7,17);g.lineTo(16+s*10,25-s*stride*.55);g.stroke();}
  const hd=g.createRadialGradient(12,6,1,16,11,10);hd.addColorStop(0,blue?'#ffdfbc':'#ff967e');hd.addColorStop(.7,blue?'#d9a07d':'#e55059');hd.addColorStop(1,blue?'#aa725e':'#92203d');g.fillStyle=hd;g.beginPath();g.ellipse(16,10.8,8,8.8,0,0,Math.PI*2);g.fill();
  g.fillStyle=blue?'#2a2631':'#ad2240';g.beginPath();g.ellipse(16,7.8,8.3,6.7,0,Math.PI,Math.PI*3);g.fill();
  if(blue){g.fillStyle='#282530';round(g,9,6.7,14,10,4);g.fill();g.strokeStyle='#a5d4ff';g.lineWidth=1.05;g.beginPath();g.moveTo(10,18);g.lineTo(22,18);g.stroke();}
  else{g.fillStyle='#ffe27d';g.fillRect(11.5,11,3,2.6);g.fillRect(17.5,11,3,2.6);polygon(g,[[8,7],[5,1],[12,6]]);g.fillStyle='#8a2140';g.fill();polygon(g,[[24,7],[27,1],[20,6]]);g.fill();}
  return c;
}

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:true});
    this.blueFrames=Array.from({length:6},(_,i)=>makeSprite('blue',i));this.redFrames=Array.from({length:6},(_,i)=>makeSprite('red',i));this.blueSprite=this.blueFrames[0];this.redSprite=this.redFrames[0];
    this.particles=[];this.popups=[];this.flashes=[0,0,0,0];this.ropeHit=[0,0,0];
    this.coreFlash=0;this.generatorX=LANE_X[2];this.t=0;this.language='zh';this.lastArrival=-3;this.lastClash=0;
    this.quality=1;this.frameAverage=.02;
    this.width=0;this.height=0;this.scale=1;this.offsetX=0;this.offsetY=0;
    this.floorCache=null;this.floorKey='';
    this.redMotion=new CrowdMotion('red');this.blueMotion=new CrowdMotion('blue');this.flow=new PacketFlow();
    this.redBatch=new Instances(MAX_CROWD);this.blueBatch=new Instances(MAX_CROWD);this.joiningBatch=new Instances(MAX_CROWD);
    this.packetBatch=new Instances(PACKET_CAPACITY);this.closeBatch=new Instances(CLOSE_CAPACITY);
  }
  reset(engine) { this.particles=[];this.popups=[];this.flashes=[0,0,0,0];this.ropeHit=[0,0,0];this.coreFlash=0;this.generatorX=LANE_X[engine.selected];this.t=0;this.lastArrival=-3;this.lastClash=0;
    this.plan=crowdPlan(engine);this.crowdScale=this.plan.scale;this.redMotion.reset(engine,this.plan);this.blueMotion.reset(engine,this.plan);this.flow.reset(); }
  resize() {
    const rect=this.canvas.getBoundingClientRect(); if(rect.width<1||rect.height<1)return false;
    // Keep rendering smooth on high-DPI tablets with large crowds.
    const ratio=Math.min(window.devicePixelRatio || 1,1.7);
    const nw=Math.round(rect.width*ratio),nh=Math.round(rect.height*ratio);
    if(nw!==this.width||nh!==this.height){this.width=nw;this.height=nh;this.canvas.width=nw;this.canvas.height=nh;}
    this.scale=Math.min(nw/W,nh/H);this.offsetX=(nw-W*this.scale)/2;this.offsetY=(nh-H*this.scale)/2;
    this.cssScale=this.scale/ratio;this.cssOffsetX=this.offsetX/ratio;
    return true;
  }
  laneAt(clientX) {
    const rect=this.canvas.getBoundingClientRect();
    const vx=(clientX-rect.left-(this.cssOffsetX||0))/(this.cssScale||1);
    return vx<W*.34?0:vx>W*.66?2:1;
  }
  pointerLane(clientX){const rect=this.canvas.getBoundingClientRect(),vx=(clientX-rect.left-(this.cssOffsetX||0))/(this.cssScale||1),x=clamp((vx-W*.5)/(W*.455),-.90,.90);return {lane:x<-.333?0:x>.333?2:1,x};}
  addBurst(x,y,color,n=16,strength=1) {
    for(let i=0;i<n;i++) {
      const a=hash(this.t*17+i*9.39+n)*Math.PI*2,r=18+hash(i*13.58+this.t)*88;
      this.particles.push({x,y,vx:Math.cos(a)*r*strength,vy:Math.sin(a)*r*strength-15,life:.36+hash(i*7.71)*.65,max:1,color,size:1.8+hash(i+3)*3.4});
    }
    if(this.particles.length>220)this.particles.splice(0,this.particles.length-220);
  }
  popup(x,y,text,color='#fff',large=false,key='') {
    if(key)this.popups=this.popups.filter(p=>p.key!==key);
    this.popups.push({x,y,text,color,life:large?1.6:1.0,max:large?1.6:1.0,large,key});if(this.popups.length>8)this.popups.shift();
  }
  event(e, engine) {
    this.flow.capture(e);
    const ix=e.lane===-1?3:e.lane;
    if(e.type==='seed') {this.coreFlash=1;}
    if(e.type==='barrier'){this.ropeHit[e.lane]=1;}
    if(e.type==='operate'){this.flashes[ix]=1;}
    if(e.type==='rotation'){
      for(let i=0;i<4;i++){
        const gate=i===3?engine.shared:engine.lanes[i];
        if(!gate.intact)continue;
        this.flashes[i]=1;const p=point(i===3?0:LANE_X[i],i===3?POS.shared:POS.gate);this.addBurst(p.x,p.y-30,'#ffdd8a',8,.65);
      }
    }
    if(e.type==='unlock'){
      const p=point(LANE_X[e.lane],POS.rope);this.addBurst(p.x,p.y-10,'#ffdd72',30,1.45);this.flashes[e.lane]=1;
      this.popup(p.x,p.y-46,this.language==='zh'?'解鎖！':'UNLOCKED!','#ffe49a',true);
    }
    if(e.type==='breach'){
      const p=point(e.lane===-1?0:LANE_X[e.lane],e.lane===-1?POS.shared:POS.gate);
      this.addBurst(p.x,p.y-25,'#ff7853',35,1.2);this.popup(p.x,p.y-55,this.language==='zh'?'傳送門損毀':'GATE BREACHED','#ff9293',true);
    }
    if(e.type==='arrival'&&(e.at-this.lastArrival>1.35||e.count>engine.mediumFlow*4)){
      const p=point(0,POS.arrival);this.addBurst(p.x,p.y,'#65e9ff',Math.min(25,5+Math.floor(Math.sqrt(e.count)/6)),1.1);
      if(e.count>=engine.mediumFlow*1.3){this.popup(p.x,p.y-24,`+${short(e.count)}`,'#b9faff',true);this.lastArrival=e.at;}
    }
    if(e.type==='rune'){const p=point(LANE_X[e.lane],POS.core);this.addBurst(p.x,p.y-40,'#ffdf76',28);this.popup(p.x,p.y-78,`+${e.count} ${this.language==='zh'?'火花':'SPARKS'}`,'#ffe49a',true,'rune');}
  }
  makeFloor(world) {
    const key=world.id;
    if(this.floorKey===key&&this.floorCache)return;
    const canvas=document.createElement('canvas');canvas.width=W*2;canvas.height=H*2;const c=canvas.getContext('2d');c.scale(2,2);
    const colors=world.colors;
    // Warm/sapphire dimensional territory suspended above the illustrated world.
    boardPath(c,15);c.fillStyle='#07121f';c.fill();c.lineWidth=3;c.strokeStyle=colors.edge+'65';c.stroke();
    boardPath(c,8);c.fillStyle='#141d31';c.fill();c.lineWidth=5;c.strokeStyle='#06101d';c.stroke();
    boardPath(c);const floor=c.createLinearGradient(100,50,530,930);floor.addColorStop(0,colors.tile);floor.addColorStop(.48,colors.tile2);floor.addColorStop(1,colors.tile);c.fillStyle=floor;c.fill();
    c.save();boardPath(c);c.clip();
    const haze=c.createRadialGradient(W/2,350,10,W/2,350,400);haze.addColorStop(0,colors.edge+'14');haze.addColorStop(1,'#06121b26');c.fillStyle=haze;c.fillRect(0,0,W,H);
    // Individual stone/circuit panels so the floor feels like a place, not a diagram.
    for(let y=.07;y<.97;y+=.042){
      const row=Math.round(y/.042);const y2=Math.min(.973,y+.0415);
      for(let x=-1.02;x<1;x+=.17){
        const a=point(x,y),b=point(x+.167,y),d=point(x,y2),e=point(x+.167,y2);
        polygon(c,[[a.x,a.y],[b.x,b.y],[e.x,e.y],[d.x,d.y]]);
        c.fillStyle=hash(row*53+x*71)>.48?'#caffff08':'#030b180b';c.fill();
        c.strokeStyle=world.id==='indices'?'#bf6dff20':'#789bc411';c.lineWidth=1;c.stroke();
      }
    }
    // Engraved concentric sigils in the wide upper clearing.
    const origin=point(0,.277);c.save();c.translate(origin.x,origin.y);c.scale(1,.74);c.strokeStyle=colors.accent+'24';c.lineWidth=1.3;
    for(const r of [80,139,217,249]){c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.stroke();}
    for(let i=0;i<12;i++){const a=i*Math.PI/6;c.beginPath();c.moveTo(Math.cos(a)*221,Math.sin(a)*221);c.lineTo(Math.cos(a)*245,Math.sin(a)*245);c.stroke();}c.restore();
    // Three slender conduits converge at the nexus gate.
    for(let i=0;i<3;i++){
      const x=LANE_X[i],a=point(x,.918),b=point(x,.65),c1=point(x*.68,.58),d=point(0,.515);
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.quadraticCurveTo(c1.x,c1.y,d.x,d.y);c.strokeStyle='#0b1427';c.lineWidth=12;c.stroke();c.strokeStyle=colors.edge+'52';c.lineWidth=2;c.stroke();
    }
    // Outlined lower deck and rail switch-track.
    const a=point(-.88,POS.core+.025),b=point(.88,POS.core+.025);c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.strokeStyle='#091121';c.lineWidth=19;c.stroke();c.strokeStyle=colors.accent+'55';c.lineWidth=2;c.stroke();
    c.restore();
    boardPath(c);c.strokeStyle='#07121c';c.lineWidth=8;c.stroke();c.strokeStyle=colors.edge+'c0';c.lineWidth=3;c.stroke();c.strokeStyle='#d4f2ff3a';c.lineWidth=1;c.stroke();
    // Segment pillars frame the upper terrain and the narrow convergence bridge.
    for(const y of [.105,.21,.35,.43,.568,.65,.78,.90]) for(const s of [-1,1]){
      const p=point(s*.987,y);const z= y<.49?7:10;
      c.fillStyle='#101b2d';round(c,p.x-z,p.y-14,z*2,25,3);c.fill();c.strokeStyle=colors.edge+'78';c.lineWidth=1.2;c.stroke();
      c.fillStyle=colors.accent+'b0';round(c,p.x-3,p.y-11,6,4,1);c.fill();
    }
    this.floorCache=canvas;this.floorKey=key;
  }

  draw(engine,dt=0) {
    if(!this.resize())return;
    if(dt>0){this.frameAverage=mix(this.frameAverage,dt,.06);if(this.frameAverage>.046)this.quality=Math.max(.50,this.quality-.018);else if(this.frameAverage<.027)this.quality=Math.min(1,this.quality+.006);}
    this.makeFloor(engine.world);
    this.t+=dt;this.generatorX=mix(this.generatorX,engine.emitterX??LANE_X[engine.selected],dt>0?1-Math.exp(-dt*13):1);
    this.plan=crowdPlan(engine);this.crowdScale=mix(this.crowdScale??this.plan.scale,this.plan.scale,dt>0?1-Math.exp(-dt*8):1);
    this.flow.update(engine,dt,this.plan);
    const arrivals=this.flow.takeHandoff(this.blueMotion.arrivalCapacity(this.plan,this.flow.handoffRaw));
    this.redMotion.update(engine,dt,this.plan,{baseScale:this.crowdScale});this.blueMotion.update(engine,dt,this.plan,{baseScale:this.crowdScale,arrivals});
    for(const batch of [this.redBatch,this.blueBatch,this.joiningBatch,this.packetBatch,this.closeBatch])batch.clear();
    this.redMotion.fill(this.redBatch,this.crowdScale);this.blueMotion.fill(this.blueBatch,this.crowdScale,this.joiningBatch);this.flow.fill(this.packetBatch,this.closeBatch);
    this.canvas.dataset.fieldBlue=String(this.blueBatch.count+this.joiningBatch.count);this.canvas.dataset.fieldRed=String(this.redBatch.count);
    this.canvas.dataset.fieldScale=this.plan.perMarker.toFixed(4);this.canvas.dataset.packetUnits=String(this.packetBatch.count+this.closeBatch.count);
    this.canvas.dataset.joiningUnits=String(this.joiningBatch.count);this.canvas.dataset.flowTracks=String(this.flow.tracks.size);this.canvas.dataset.flowHandoff=String(this.flow.lastTransfer);
    this.canvas.dataset.visualUnits=String(this.redBatch.count+this.blueBatch.count+this.joiningBatch.count+this.packetBatch.count+this.closeBatch.count);
    this.coreFlash=Math.max(0,this.coreFlash-dt*5);for(let i=0;i<4;i++)this.flashes[i]=Math.max(0,this.flashes[i]-dt*3.3);for(let i=0;i<3;i++)this.ropeHit[i]=Math.max(0,this.ropeHit[i]-dt*5);
    const ctx=this.ctx;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.width,this.height);ctx.setTransform(this.scale,0,0,this.scale,this.offsetX,this.offsetY);
    const color=engine.world.colors;
    // Floating atmosphere behind the platform, with art rendered by the scene layer.
    const ambient=ctx.createRadialGradient(340,430,50,340,480,550);ambient.addColorStop(0,color.haze+'08');ambient.addColorStop(1,'#07101bc0');ctx.fillStyle=ambient;ctx.fillRect(0,0,W,H);
    for(let i=0;i<34;i++){const x=hash(i*16.1)*W,y=((hash(i*31.7)*H-this.t*(7+hash(i)*8))%H+H)%H;ctx.fillStyle=(i%3===0?color.accent:'#94c6ee')+'60';ctx.beginPath();ctx.arc(x,y,.45+hash(i*9)*1.3,0,Math.PI*2);ctx.fill();}
    ctx.drawImage(this.floorCache,0,0,W,H);
    this.drawRoutes(ctx,engine);
    this.drawCrowds(ctx,engine);
    this.drawRails(ctx,engine);
    for(let i=0;i<3;i++)this.drawGate(ctx,engine,engine.lanes[i],POS.gate,LANE_X[i],.292,this.flashes[i]);
    this.drawGate(ctx,engine,engine.shared,POS.shared,0,.89,this.flashes[3],true);
    for(let i=0;i<3;i++)this.drawRope(ctx,engine.lanes[i],i,engine);
    this.drawGenerator(ctx,engine);
    this.drawBatch(ctx,this.joiningBatch,'blue');
    this.drawBatch(ctx,this.packetBatch,'blue');
    this.drawBatch(ctx,this.closeBatch,'blue');
    this.drawEffects(ctx,engine,dt);
    this.drawFrontLabel(ctx,engine);
  }

  drawRoutes(ctx,e) {
    const x=LANE_X[e.selected],l=e.lanes[e.selected],a=point(x,.898),b=point(x,.733),c=point(x,.64),d=point(0,.518);
    ctx.save();boardPath(ctx);ctx.clip();ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.quadraticCurveTo(point(x*.6,.555).x,point(x*.6,.555).y,d.x,d.y);
    ctx.strokeStyle='#55dcff14';ctx.lineWidth=42;ctx.stroke();ctx.strokeStyle='#53d9ff36';ctx.lineWidth=20;ctx.stroke();ctx.strokeStyle='#8af4ff88';ctx.lineWidth=2;ctx.setLineDash([7,13]);ctx.lineDashOffset=this.t*30;ctx.stroke();ctx.setLineDash([]);
    // A row of tiny arrows shows direction of travel.
    for(let i=0;i<4;i++) {const y=.86-i*.024,p=point(x,y);ctx.beginPath();ctx.moveTo(p.x-7,p.y+5);ctx.lineTo(p.x,p.y-3);ctx.lineTo(p.x+7,p.y+5);ctx.strokeStyle='#8ff2ff50';ctx.lineWidth=2;ctx.stroke();}
    ctx.restore();
  }

  drawRails(ctx,e) {
    // Low physical lane dividers; the familiars merge only beyond the three gates.
    for(const x of [-.332,.332]){
      const a=point(x,.807),b=point(x,.665),d=point(x*.68,.566);
      ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a.x,a.y+3);ctx.lineTo(b.x,b.y+3);ctx.lineTo(d.x,d.y+3);ctx.strokeStyle='#070e1eb0';ctx.lineWidth=9;ctx.stroke();
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(d.x,d.y);ctx.strokeStyle='#62728c';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle=e.world.colors.edge+'70';ctx.lineWidth=1.5;ctx.stroke();
      ctx.lineCap='butt';
    }
  }

  drawCrowds(ctx,e) {
    const plan=this.plan,redN=plan.redCount,blueN=plan.blueCount,front=plan.contactY;
    const top=yAtProjectedArea(plan.redRange.start),redEnd=yAtProjectedArea(plan.redRange.end);
    const blueStart=yAtProjectedArea(plan.blueRange.start),blueEnd=yAtProjectedArea(plan.blueRange.end);
    ctx.save();boardPath(ctx);ctx.clip();
    // Very subtle pooled light defines each crowd silhouette.
    if(redN>0)this.regionGlow(ctx,top,redEnd,'#f43d5820');
    if(blueN>0)this.regionGlow(ctx,blueStart,blueEnd,'#1c9fff25');
    this.drawBatch(ctx,this.redBatch,'red');this.drawBatch(ctx,this.blueBatch,'blue');
    // The meeting point is a moving, luminous seam, slightly wavy rather than a flat bar.
    if(redN&&blueN){
      ctx.beginPath();for(let i=0;i<=42;i++){const x=-.98+i/42*1.96,y=front+.004*Math.sin(x*15+this.t*3)+.002*Math.sin(x*27-this.t*5);const p=point(x,y);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);}
      ctx.lineWidth=4;ctx.strokeStyle='#eef9ff35';ctx.stroke();ctx.lineWidth=1.8;ctx.strokeStyle='#fff4ce85';ctx.stroke();
    }
    ctx.restore();
  }

  regionGlow(ctx,from,to,fill) {
    ctx.beginPath();const p=point(-1,from);ctx.moveTo(p.x,p.y);for(let y=from;y<to;y+=.009){const a=point(-1,y);ctx.lineTo(a.x,a.y);}const a=point(-1,to),b=point(1,to);ctx.lineTo(a.x,a.y);ctx.lineTo(b.x,b.y);for(let y=to;y>from;y-=.009){const a=point(1,y);ctx.lineTo(a.x,a.y);}const z=point(1,from);ctx.lineTo(z.x,z.y);ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  }
  drawBatch(ctx,batch,side) {
    const frames=side==='blue'?this.blueFrames:this.redFrames,d=batch.data;
    ctx.fillStyle=side==='blue'?'#279ff1':'#ed4763';
    for(let i=0;i<batch.count;i++){
      const j=i*8,y=d[j+1]/34+.5,p=point(clamp(d[j]/halfWidth(y),-.99,.99),y),height=22*d[j+2];
      const opacity=Math.min(1,d[j+6]/.9),bob=Math.sin(this.t*9+d[j+4])*height*.08*d[j+5];
      if(opacity<.015)continue;
      ctx.globalAlpha=opacity;
      if(height<6)ctx.fillRect(p.x-height*.29,p.y-height*.52+bob,Math.max(.8,height*.58),Math.max(.8,height*.54));
      else ctx.drawImage(frames[Math.floor(((d[j+4]/(Math.PI*2))%1+1)%1*6)],p.x-height*.40,p.y-height*.83+bob,height*.86,height);
    }
    ctx.globalAlpha=1;
  }

  drawGate(ctx,e,g,y,x,span,flash,shared=false) {
    const a=point(x-span,y),b=point(x+span,y),cy=a.y,cx=(a.x+b.x)/2,width=b.x-a.x;
    const strong=shared||g.index===1, hue=strong?'#b77dff':'#53c6ff', edge=strong?'#7352e5':'#237bab';
    const broken=!g.intact, height=shared?51:43;
    for(const p of [a,b]){
      ctx.fillStyle='#060b1690';ctx.beginPath();ctx.ellipse(p.x+4,cy+3,13,6,0,0,Math.PI*2);ctx.fill();
      const pole=ctx.createLinearGradient(p.x-5,0,p.x+6,0);pole.addColorStop(0,'#455570');pole.addColorStop(.42,'#9bb4c8');pole.addColorStop(1,'#263249');ctx.fillStyle=pole;
      round(ctx,p.x-5,cy-(broken?14:height+10),10,broken?15:height+15,2);ctx.fill();ctx.fillStyle='#11192b';round(ctx,p.x-9,cy-3,18,9,2);ctx.fill();
    }
    if(broken){
      // Broken shards sit near the empty posts: no blue multiplication effect survives.
      ctx.save();ctx.translate(cx,cy-7);ctx.rotate(-.055);polygon(ctx,[[-width*.40,-10],[-width*.04,-5],[-width*.15,9],[-width*.38,5]]);ctx.fillStyle='#695264';ctx.fill();polygon(ctx,[[width*.02,-7],[width*.38,-12],[width*.31,7],[width*.12,10]]);ctx.fillStyle='#43364c';ctx.fill();ctx.restore();
      txt(ctx,this.language==='zh'?'損毀':'BREACHED',cx,cy+19,13,'#ff9ea0');return;
    }
    const by=cy-height-6, bh=shared?37:34;
    ctx.fillStyle='#070d1e95';round(ctx,a.x-4,by+4,width+8,bh+4,5);ctx.fill();
    ctx.save();ctx.shadowColor=hue;ctx.shadowBlur=flash>0?20:6;round(ctx,a.x-3,by,width+6,bh,5);const grad=ctx.createLinearGradient(cx,by,cx,by+bh);grad.addColorStop(0,flash>.3?'#d9f9ff':hue);grad.addColorStop(.23,strong?'#6d43cd':'#166fbc');grad.addColorStop(1,strong?'#47258e':'#163d79');ctx.fillStyle=grad;ctx.fill();ctx.restore();
    ctx.lineWidth=1.8;ctx.strokeStyle=flash>.2?'#e6ffff':hue;round(ctx,a.x-3,by,width+6,bh,5);ctx.stroke();
    ctx.fillStyle='#e6f9ff55';ctx.fillRect(a.x+4,by+3,Math.max(2,width-8),1.6);
    const opText=gateLabel(g.operation),fontSize=shared?30:27;
    ctx.font=`900 ${fontSize}px "Trebuchet MS", system-ui, sans-serif`;
    const fit=Math.min(fontSize,fontSize*width*.90/Math.max(1,ctx.measureText(opText).width));
    ctx.font=`900 ${Math.max(14,fit)}px "Trebuchet MS", system-ui, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=3.4;ctx.strokeStyle='#102043b0';ctx.strokeText(opText,cx,by+bh/2+1);ctx.fillStyle='#f5fcff';ctx.fillText(opText,cx,by+bh/2+1);
    if(shared){txt(ctx,this.language==='zh'?'共振之門':'NEXUS MULTIPLIER',cx,by-13,18,'#dfc9ff', 'center',800);}
    // Open portals project a modest glow across their floor threshold.
    ctx.fillStyle=hue+'17';ctx.fillRect(a.x,cy-7,width,10);ctx.beginPath();ctx.moveTo(a.x,cy);ctx.lineTo(b.x,cy);ctx.lineWidth=2;ctx.strokeStyle=hue+'cc';ctx.stroke();
  }

  drawRope(ctx,g,i,e) {
    const x=LANE_X[i],a=point(x-.285,POS.rope),b=point(x+.285,POS.rope),cx=(a.x+b.x)/2,y=a.y;
    if(!g.intact||!g.locked){
      if(g.intact){ctx.save();ctx.strokeStyle='#55f4c896';ctx.lineWidth=2;ctx.setLineDash([5,5]);ctx.beginPath();ctx.moveTo(a.x+8,y+1);ctx.lineTo(b.x-8,y+1);ctx.stroke();ctx.restore();txt(ctx,this.language==='zh'?'已開啟':'OPEN',cx,y+16,16,'#a3f7cf');}
      return;
    }
    const progress=1-(g.remaining/g.initial),bow=3+32*progress,hit=this.ropeHit[i],danger=g.remaining<=Math.max(3,g.initial*.17);
    for(const p of [a,b]){
      ctx.fillStyle='#070d18bb';ctx.beginPath();ctx.ellipse(p.x+3,y+5,12,5,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#3b475e';round(ctx,p.x-6,y-14,12,21,3);ctx.fill();ctx.strokeStyle='#9bb6c878';ctx.lineWidth=1.1;ctx.stroke();ctx.fillStyle='#daa770';round(ctx,p.x-6,y-14,12,4,1);ctx.fill();
    }
    const midY=y-bow;
    ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a.x,y);ctx.quadraticCurveTo(cx,midY,b.x,y);ctx.strokeStyle='#1c1721';ctx.lineWidth=12;ctx.stroke();
    ctx.beginPath();ctx.moveTo(a.x,y);ctx.quadraticCurveTo(cx,midY,b.x,y);ctx.strokeStyle=danger||hit>.5?'#fb715c':'#b78950';ctx.lineWidth=7.8;ctx.stroke();
    for(let k=0;k<Math.ceil((b.x-a.x)/6);k++){
      const v=k*6/(b.x-a.x);const px=mix(a.x,b.x,v),py=(1-v)*(1-v)*y+2*v*(1-v)*midY+v*v*y;
      ctx.beginPath();ctx.moveTo(px-2,py-3);ctx.lineTo(px+2,py+3);ctx.strokeStyle=danger?'#ffd2a4a0':'#ffe5a694';ctx.lineWidth=1.2;ctx.stroke();
    }
    ctx.lineCap='butt';
    const labelY=y-bow*.5-20;ctx.font=`900 ${29+hit*3}px "Trebuchet MS", system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.strokeStyle='#071321';ctx.lineWidth=5;ctx.strokeText(String(g.remaining),cx,labelY);ctx.fillStyle=hit>.25?'#ffdc89':danger?'#ffabb0':'#fff5df';ctx.fillText(String(g.remaining),cx,labelY);
    if(!g.waiting)txt(ctx,this.language==='zh'?'解鎖所需火花':'SPARKS TO OPEN',cx,y+17,15,'#b8c8dc','center',700);
  }

  drawGenerator(ctx,e) {
    const p=point(this.generatorX,POS.core),health=e.core/100;
    ctx.save();ctx.translate(p.x,p.y);
    const pulse=.5+.5*Math.sin(this.t*5.2);
    ctx.fillStyle='#050e1e9c';ctx.beginPath();ctx.ellipse(0,17,41,11,0,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#5cdfff38';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(0,6,44+this.coreFlash*7,15+this.coreFlash*2,0,0,Math.PI*2);ctx.stroke();
    const base=ctx.createLinearGradient(-33,-12,33,13);base.addColorStop(0,'#9ac6df');base.addColorStop(.23,'#264a73');base.addColorStop(.6,'#213d67');base.addColorStop(1,'#13223d');polygon(ctx,[[-38,-3],[-25,-17],[25,-17],[38,-3],[33,12],[-33,12]]);ctx.fillStyle=base;ctx.fill();ctx.strokeStyle='#77b9ed';ctx.lineWidth=1.7;ctx.stroke();
    ctx.fillStyle=health<.5?'#ff8490':'#69eeff';ctx.fillRect(-22,7,44*health,3.3);
    const gem=ctx.createLinearGradient(-18,-55,20,-10);gem.addColorStop(0,'#f0feff');gem.addColorStop(.4,'#68e4ff');gem.addColorStop(.66,'#1b8ff2');gem.addColorStop(1,'#2542ae');
    ctx.shadowColor=health<.5?'#ff7484':'#37daff';ctx.shadowBlur=14+this.coreFlash*13;
    polygon(ctx,[[0,-62],[-19,-39],[0,-12],[19,-39]]);ctx.fillStyle=gem;ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#b4f9ff';ctx.lineWidth=1.9;ctx.stroke();polygon(ctx,[[0,-62],[0,-12],[19,-39]]);ctx.fillStyle='#2476d5a8';ctx.fill();ctx.strokeStyle='#9cf4ff';ctx.lineWidth=1;ctx.stroke();
    ctx.strokeStyle='#75eaff9e';ctx.lineWidth=1.7;ctx.beginPath();ctx.ellipse(0,-35,28+this.coreFlash*5,10,Math.sin(this.t*1.8)*.2,0,Math.PI*2);ctx.stroke();
    if(health<.5){ctx.beginPath();ctx.arc(0,-35,29+pulse*4,0,Math.PI*2);ctx.strokeStyle='#ff718b';ctx.lineWidth=2;ctx.stroke();}
    ctx.restore();
    const label=point(0,.958);txt(ctx,this.language==='zh'?'召喚核心 · 左右拖曳':'SUMMONING CORE  ·  DRAG TO MOVE',label.x,label.y,18,'#b8d4ef','center',800);
  }
  drawEffects(ctx,e,dt) {
    if(dt&&e.blue>1&&e.red>1&&this.t-this.lastClash>.11){this.lastClash=this.t;const p=point(hash(this.t*8.8)*1.9-.95,e.front);this.addBurst(p.x,p.y,'#ffedbf',3,.52);}
    const list=[];
    for(const p of this.particles){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=105*dt;if(p.life<=0)continue;ctx.globalAlpha=clamp(p.life*1.7,0,1);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,p.size,p.size*1.8);list.push(p);}ctx.globalAlpha=1;this.particles=list;
    this.popups=this.popups.filter(p=>{p.life-=dt;if(p.life<=0)return false;p.y-=dt*(p.large?36:24);ctx.globalAlpha=clamp(p.life*2.8,0,1);ctx.font=`900 ${p.large?27:20}px "PingFang HK", "Noto Sans CJK HK", "Microsoft JhengHei", "Noto Sans CJK TC", system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=4;ctx.strokeStyle='#090f22cc';ctx.strokeText(p.text,p.x,p.y);ctx.fillStyle=p.color;ctx.fillText(p.text,p.x,p.y);ctx.globalAlpha=1;return true;});
  }
  drawFrontLabel(ctx,e) {
    if(e.front>.39&&e.red>0){
      const p=point(0,POS.top+.004),pulse=.7+.3*Math.sin(this.t*6);const label=e.shared.intact?(this.language==='zh'?'共振之門告急':'NEXUS AT RISK'):(this.language==='zh'?'核心警報':'CORE WARNING');
      ctx.save();ctx.globalAlpha=pulse;round(ctx,W/2-112,p.y-21,224,28,6);ctx.fillStyle='#4a1635';ctx.fill();ctx.strokeStyle='#ff6682';ctx.lineWidth=1;ctx.stroke();txt(ctx,label,W/2,p.y-7,14,'#ffdbe3');ctx.restore();
    }
  }
}
