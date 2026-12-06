import { POS, LANE_X, clamp, formatNumber } from './engine.js?v=5.0.0';
import { GpuScene, Instances, perspective, lookAt, multiplyMat, project, TAU } from './mini3d.js?v=5.0.0';
import { CrowdMotion, crowdPlan, MAX_CROWD, PACKET_CAPACITY, CLOSE_CAPACITY, worldX, worldZ, halfWidth, lerp, seedRandom } from './crowd-motion.js?v=5.0.0';
import { PacketFlow } from './flow-motion.js?v=5.0.0';
import { terrainGeometry, routeGeometry, gateGeometry, ropePosts, ropeSegment, generatorModel } from './arena-models.js?v=5.0.0';
import { SpriteScene } from './sprite-scene.js?v=5.0.0';
import { ArenaRenderer as CanvasFallback } from './renderer.js?v=5.0.0';
import { gateLabel } from './operations.js?v=5.0.0';

const LABEL_FONT='"PingFang HK", "Noto Sans CJK HK", "Microsoft JhengHei", "Noto Sans CJK TC", system-ui, sans-serif';
const CLOSE_CAP=CLOSE_CAPACITY;

class WebGLArena {
  constructor(canvas,gl,labels,renderCanvas=canvas){
    this.canvas=canvas;this.renderCanvas=renderCanvas;this.gl=gl;this.labels=labels;this.labelCtx=labels.getContext('2d');this.device=gl?new GpuScene(gl,MAX_CROWD):null;this.software=gl?null:new SpriteScene(renderCanvas);
    this.redMotion=new CrowdMotion('red',MAX_CROWD);this.blueMotion=new CrowdMotion('blue',MAX_CROWD);this.flow=new PacketFlow(PACKET_CAPACITY);
    this.redBatch=new Instances(MAX_CROWD);this.blueBatch=new Instances(MAX_CROWD);this.joiningBatch=new Instances(MAX_CROWD);this.packetBatch=new Instances(PACKET_CAPACITY);this.closeBatch=new Instances(CLOSE_CAP);this.shadowBatch=new Instances(CLOSE_CAP+1);
    this.generatorBatch=new Instances(1);this.ropeBatch=new Instances(80);
    if(this.device){this.redAtlas=this.device.atlas('assets/glitch-3d-atlas-medium.webp?v=5.0.0');this.blueAtlas=this.device.atlas('assets/guardian-3d-atlas-medium.webp?v=5.0.0');
      this.generatorMesh=this.device.mesh(generatorModel(),1);this.ropeMesh=this.device.mesh(ropeSegment(),80);}
    this.worldMeshes=[];this.gates=[];this.routes=[];this.posts=[];this.worldId='';
    this.t=0;this.language='zh';this.quality=gl?.86:.75;this.frameAverage=.025;this.paintAverage=0;this.pixelRatio=1;this.resolution=1;this.ratioClock=0;this.frameClock=0;this.frames=0;
    this.emitter=LANE_X[2];this.cameraPan=0;this.camera=null;this.width=0;this.height=0;this.w=0;this.h=0;
    this.flashes=[0,0,0,0];this.ropeHit=[0,0,0];this.coreFlash=0;this.particles=[];this.popups=[];this.waves=[];this.lastClash=0;this.lastArrival=-3;
    this.canvas.dataset.renderer=gl?'webgl2':'sprite3d';
    if(gl){canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true;canvas.dataset.renderer='webgl2-lost';});canvas.addEventListener('webglcontextrestored',()=>{canvas.dataset.renderer='webgl2-restored';location.reload();});}
  }
  create(geometry){const mesh=this.device.mesh(geometry);this.worldMeshes.push(mesh);return mesh;}
  makeWorld(world){
    if(this.worldId===world.id)return;
    if(this.software){this.gates=this.software.setWorld(world);this.worldId=world.id;return;}
    for(const mesh of this.worldMeshes)this.device.remove(mesh);this.worldMeshes=[];
    this.terrain=this.create(terrainGeometry(world));
    this.routes=[0,1,2].map(i=>this.create(routeGeometry(world,i)));
    this.posts=[0,1,2].map(i=>this.create(ropePosts(i)));
    this.gates=[0,1,2,-1].map(i=>{const g=gateGeometry(i,world);return {...g.description,base:this.create(g.base),banner:this.create(g.banner),broken:this.create(g.broken)};});
    this.worldId=world.id;
  }
  reset(engine){
    this.t=0;this.emitter=engine.emitterX??LANE_X[engine.selected];this.cameraPan=0;this.flashes.fill(0);this.ropeHit.fill(0);this.coreFlash=0;this.particles=[];this.popups=[];this.waves=[];this.lastClash=0;this.lastArrival=-3;this.frameClock=0;this.frames=0;
    this.makeWorld(engine.world);this.plan=crowdPlan(engine);this.crowdScale=this.plan.scale;
    this.redMotion.reset(engine,this.plan);this.blueMotion.reset(engine,this.plan);this.flow.reset();
  }
  resize(){
    const rect=this.canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return false;
    this.w=rect.width;this.h=rect.height;this.aspect=this.w/this.h;
    this.pixelRatio=Math.max(.65,Math.min(window.devicePixelRatio||1,this.software?1.35:1.65)*this.resolution);
    const nw=Math.max(1,Math.round(this.w*this.pixelRatio)),nh=Math.max(1,Math.round(this.h*this.pixelRatio));
    if(nw!==this.width||nh!==this.height){this.width=nw;this.height=nh;this.renderCanvas.width=nw;this.renderCanvas.height=nh;}
    // The transparent text layer remains crisp even on a reduced-resolution 3D scene.
    const lr=Math.min(window.devicePixelRatio||1,2),lw=Math.round(this.w*lr),lh=Math.round(this.h*lr);
    if(this.labels.width!==lw||this.labels.height!==lh){this.labels.width=lw;this.labels.height=lh;}
    this.labelRatio=lr;return true;
  }
  setCamera(){
    // A steep, mildly perspective camera; the close deck is wider and the far
    // clearing sits deeper in the scene, as in the reference game.
    // A portrait-specific projection keeps the whole board tall and readable
    // instead of shrinking everything into a small square on narrow phones.
    const projectionAspect=Math.max(this.aspect,.79);this.horizontalScale=this.aspect/projectionAspect;
    const fov=37*Math.PI/180,tilt=55*Math.PI/180,dist=Math.max(46.2,36.7/projectionAspect),pan=this.software?0:this.cameraPan;
    const center=[pan*.40,0,2.3],eye=[pan*.50,Math.sin(tilt)*dist,2.3+Math.cos(tilt)*dist];
    this.camera=multiplyMat(perspective(fov,projectionAspect,.2,175),lookAt(eye,center));
  }
  project(x,y,z){return project(this.camera,x,y,z,this.w,this.h);}
  pointerLane(clientX){
    const rect=this.canvas.getBoundingClientRect();
    if(!this.camera||rect.width<1){const u=clamp((clientX-rect.left)/Math.max(1,rect.width)*2-1,-.90,.90);return {lane:u<-.333?0:u>.333?2:1,x:u};}
    const y=POS.core,z=worldZ(y),left=this.project(worldX(-.90,y),.5,z).x,right=this.project(worldX(.90,y),.5,z).x;
    const u=clamp(lerp(-.90,.90,(clientX-rect.left-left)/Math.max(1,right-left)),-.90,.90);return {lane:u<-.333?0:u>.333?2:1,x:u};
  }
  laneAt(clientX){return this.pointerLane(clientX).lane;}

  adapt(dt){
    if(dt<=0)return;this.frameAverage=lerp(this.frameAverage,dt,.055);this.ratioClock+=dt;this.frameClock+=dt;this.frames++;
    // Adjust scene resolution and sprite detail, never the team counts or
    // their common sampling scale. The ratio remains the same on an iPad.
    const slow=this.software?(this.paintAverage>13||(this.frameAverage>.044&&this.paintAverage>8)):this.frameAverage>.037;
    const fast=this.software?this.paintAverage<6.0:this.frameAverage<.023;
    if(slow)this.quality=Math.max(.30,this.quality-dt*.23);
    else if(fast)this.quality=Math.min(1,this.quality+dt*.065);
    if(this.ratioClock>2){
      this.ratioClock=0;
      const r=this.frameAverage>.075?.65:this.frameAverage>.047?.79:this.frameAverage>.032?.91:1;
      // A slow remote compositor is not a reason to blur a fast software
      // scene. Restore resolution automatically after a large wave ends.
      if(!this.software)this.resolution=r;
      else if(this.paintAverage>20)this.resolution=Math.max(.70,this.resolution-.1);
      else if(this.paintAverage<10)this.resolution=Math.min(1,this.resolution+.12);
    }
    if(this.frameClock>.9){this.canvas.dataset.fps=String(Math.round(this.frames/this.frameClock));this.canvas.dataset.visualQuality=this.quality.toFixed(2);this.canvas.dataset.paintMs=this.paintAverage.toFixed(1);this.frameClock=0;this.frames=0;}
  }
  ropeBow(g){return g.initial?clamp(1-g.remaining/g.initial,0,1)*.96:0;}

  burst(x,y,z,color,count=22,strength=1){
    for(let i=0;i<count;i++){
      const a=seedRandom(this.t*43+i*3.7+count)*TAU,r=(.6+seedRandom(i*18.2+this.t)*2.9)*strength;
      this.particles.push({x,y,z,vx:Math.cos(a)*r,vz:Math.sin(a)*r,vy:(1.1+seedRandom(i+9)*2.6)*strength,life:.35+seedRandom(i*4.1+7)*.75,max:1,color,size:.8+seedRandom(i*9.3)*2.4});
    }
    if(this.particles.length>260)this.particles.splice(0,this.particles.length-260);
  }
  popup(x,y,z,text,color='#fff',key=''){
    if(key)this.popups=this.popups.filter(p=>p.key!==key);this.popups.push({x,y,z,text,color,key,life:1.45,max:1.45});if(this.popups.length>9)this.popups.shift();
  }
  event(e,engine){
    this.flow.capture(e);
    const ix=e.lane===-1?3:e.lane;
    if(e.type==='seed')this.coreFlash=1;
    if(e.type==='barrier')this.ropeHit[e.lane]=1;
    if(e.type==='operate'){
      this.flashes[ix]=1;
      if(e.capped){
        const y=e.lane===-1?POS.shared:POS.gate,x=worldX(e.lane===-1?0:LANE_X[e.lane],y);
        this.popup(x,2.0,worldZ(y),'達到上限','#ffe4a4','cap-'+e.lane);
      }
    }
    if(e.type==='rotation'){
      for(let i=0;i<4;i++){
        const g=i===3?engine.shared:engine.lanes[i];
        if(!g.intact)continue;
        this.flashes[i]=1;
        const d=this.gates[i];this.burst(d.x,d.signY,d.signZ,'#ffdf8a',9,.65);
      }
    }
    if(e.type==='unlock'){
      const x=worldX(LANE_X[e.lane],POS.rope),z=worldZ(POS.rope)-.45;
      this.flashes[e.lane]=1;this.burst(x,.72,z,'#ffce73',34,1.1);this.popup(x,1.5,z,'傳送門解鎖！','#ffe6a0',`unlock-${e.lane}`);
    }
    if(e.type==='breach'){
      const y=e.lane===-1?POS.shared:POS.gate,x=worldX(e.lane===-1?0:LANE_X[e.lane],y),z=worldZ(y);
      this.burst(x,1.1,z,'#ff674e',44,1.4);this.popup(x,2,z,'傳送門損毀','#ff9c96',`breach-${e.lane}`);
    }
    if(e.type==='arrival'){
      const x=0,z=worldZ(POS.arrival);
      if(e.count>engine.mediumFlow*1.3||e.at-this.lastArrival>.9){this.burst(x,.55,z,'#6de7ff',Math.min(68,Math.max(9,Math.floor(7*Math.log2(e.count+1)))),1.25+Math.min(.7,Math.log10(e.count+1)*.12));this.lastArrival=e.at;}
      if(e.count>200){this.waves.push({life:.72,size:clamp(1.05+Math.log2(e.count+1)*.20,1.5,4.9)});if(this.waves.length>5)this.waves.shift();}
      if(e.count>=engine.mediumFlow*2.5)this.popup(0,1.53,z,`+${formatNumber(e.count)}`,'#b4edff','arrival');
    }
    if(e.type==='rune'){
      const x=worldX(engine.emitterX??LANE_X[e.lane],POS.core),z=worldZ(POS.core);
      this.burst(x,1.35,z,'#ffd77a',22);this.popup(x,2.2,z,`+${e.count} 火花`,'#ffe0a0','rune');
    }
  }
  renderRope(engine,index){
    const g=engine.lanes[index];if(!g.intact||!g.locked)return;
    const cx=worldX(LANE_X[index],POS.rope),z=worldZ(POS.rope),span=halfWidth(POS.rope)*.279,bow=this.ropeBow(g);
    const n=Math.ceil(span*2/.195);this.ropeBatch.clear();
    for(let k=0;k<n;k++){
      const a=k/n,b=(k+1)/n,x0=cx-span+span*2*a,x1=cx-span+span*2*b,z0=z-bow*Math.sin(a*Math.PI),z1=z-bow*Math.sin(b*Math.PI);
      this.ropeBatch.add((x0+x1)/2,(z0+z1)/2,Math.hypot(x1-x0,z1-z0)/.212,Math.atan2(-(z1-z0),x1-x0),0,0,1,.67+Math.sin((a+b)*Math.PI*.5)*.025);
    }
    const warned=g.remaining<Math.max(3,g.initial*.17),hit=this.ropeHit[index];
    this.device.draw(this.ropeMesh,this.ropeBatch,hit*.14,warned||hit>.5?[1.35,.65,.62]:[1,1,1]);
  }
  draw(engine,dt=0){
    const paintStart=performance.now();
    if(this.lost||!this.resize())return;this.adapt(dt);this.t+=dt;this.makeWorld(engine.world);
    const target=engine.emitterX??LANE_X[engine.selected];this.emitter=lerp(this.emitter,target,dt>0?1-Math.exp(-dt*15):1);this.cameraPan=lerp(this.cameraPan,worldX(this.emitter,POS.core)*.20,dt>0?1-Math.exp(-dt*4):1);this.setCamera();
    for(let i=0;i<4;i++)this.flashes[i]=Math.max(0,this.flashes[i]-dt*3.4);for(let i=0;i<3;i++)this.ropeHit[i]=Math.max(0,this.ropeHit[i]-dt*5);this.coreFlash=Math.max(0,this.coreFlash-dt*4.8);
    this.plan=crowdPlan(engine);
    this.crowdScale=lerp(this.crowdScale??this.plan.scale,this.plan.scale,dt>0?1-Math.exp(-dt*8):1);
    this.flow.update(engine,dt,this.plan);
    const arrived=this.flow.takeHandoff(this.blueMotion.arrivalCapacity(this.plan,this.flow.handoffRaw));
    this.redMotion.update(engine,dt,this.plan,{baseScale:this.crowdScale});
    this.blueMotion.update(engine,dt,this.plan,{baseScale:this.crowdScale,arrivals:arrived});
    this.redBatch.clear();this.blueBatch.clear();this.joiningBatch.clear();this.packetBatch.clear();this.closeBatch.clear();this.shadowBatch.clear();this.generatorBatch.clear();
    this.redMotion.fill(this.redBatch,this.crowdScale);this.blueMotion.fill(this.blueBatch,this.crowdScale,this.joiningBatch);this.flow.fill(this.packetBatch,this.closeBatch);
    this.generatorBatch.add(worldX(this.emitter,POS.core),worldZ(POS.core),1.04,0,0,0,1,0);
    if(this.software)this.software.render(this,engine);
    else {
      this.shadowBatch.append(this.generatorBatch);
      this.device.begin(this.camera,this.t,this.width,this.height);
      this.device.draw(this.terrain);this.device.draw(this.routes[engine.selected]);this.device.shadows(this.shadowBatch);
      this.device.sprites(this.redBatch,this.redAtlas,this.horizontalScale,[.94,.24,.37],false,this.pixelRatio);
      this.device.sprites(this.blueBatch,this.blueAtlas,this.horizontalScale,[.12,.58,1],false,this.pixelRatio);
      for(const i of [0,1,2,3]){const gate=i===3?engine.shared:engine.lanes[i],m=this.gates[i];if(gate.intact){this.device.draw(m.base);this.device.draw(m.banner,undefined,this.flashes[i]);if(i<3&&gate.initial>0)this.device.draw(this.posts[i]);}else this.device.draw(m.broken);}
      for(let i=0;i<3;i++)this.renderRope(engine,i);
      this.device.draw(this.generatorMesh,this.generatorBatch,this.coreFlash*.24,engine.core<30?[1.22,.81,.80]:[1,1,1]);
      // Portal traffic remains readable over the gate fascia. Its labels
      // are on a separate foreground layer and stay legible.
      this.device.sprites(this.joiningBatch,this.blueAtlas,this.horizontalScale,[.12,.58,1],true,this.pixelRatio);
      this.device.sprites(this.packetBatch,this.blueAtlas,this.horizontalScale,[.12,.58,1],true,this.pixelRatio);
      this.device.sprites(this.closeBatch,this.blueAtlas,this.horizontalScale,[.12,.58,1],true,this.pixelRatio);
    }
    this.drawLabels(engine,dt);
    if(dt>0)this.paintAverage=lerp(this.paintAverage,performance.now()-paintStart,.09);
    this.canvas.dataset.visualUnits=String(this.redBatch.count+this.blueBatch.count+this.joiningBatch.count+this.packetBatch.count+this.closeBatch.count);
    this.canvas.dataset.fieldBlue=String(this.blueBatch.count+this.joiningBatch.count);
    this.canvas.dataset.fieldRed=String(this.redBatch.count);
    this.canvas.dataset.fieldScale=this.plan.perMarker.toFixed(4);
    this.canvas.dataset.packetUnits=String(this.packetBatch.count+this.closeBatch.count);
    this.canvas.dataset.joiningUnits=String(this.joiningBatch.count);
    this.canvas.dataset.flowTracks=String(this.flow.tracks.size);
    this.canvas.dataset.flowHandoff=String(this.flow.lastTransfer);
  }

  label(ctx,text,p,size,color='#ffffff',outline='#223248',weight=900){
    ctx.font=`${weight} ${Math.round(size)}px ${LABEL_FONT}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=Math.max(2,size*.13);ctx.strokeStyle=outline;ctx.strokeText(text,p.x,p.y);ctx.fillStyle=color;ctx.fillText(text,p.x,p.y);
  }
  drawLabels(engine,dt){
    const c=this.labelCtx,ratio=this.labelRatio; c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,this.w,this.h);
    // A subtle, moving energy seam follows the proportional formations, not
    // the old compressed engine-front coordinate.
    if(this.plan?.blueCount&&this.plan.redCount&&engine.engaged>0){
      const y=this.plan.contactY;
      c.save();c.beginPath();
      for(let i=0;i<=26;i++){const u=-.965+i/26*1.93,yy=clamp(y+.0024*Math.sin(u*11+this.t*3.3),POS.top,.973),p=this.project(worldX(u,yy),.045,worldZ(yy));i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);}
      c.strokeStyle='rgba(255,244,208,.24)';c.lineWidth=3.2;c.stroke();c.strokeStyle='rgba(255,252,230,.55)';c.lineWidth=.85;c.stroke();c.restore();
    }
    // The actual gate-threat front stays explicit when it differs from the
    // drawn proportional bands; this prevents ambiguous breach animations.
    if(engine.front>.405&&engine.red>0){
      const y=clamp(engine.front,POS.top,.971),a=this.project(worldX(-.95,y),.08,worldZ(y)),b=this.project(worldX(.95,y),.08,worldZ(y));
      c.save();c.setLineDash([6,5]);c.lineDashOffset=-this.t*18;c.strokeStyle='rgba(255,82,102,.78)';c.lineWidth=2;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();c.restore();
    }
    this.waves=this.waves.filter(w=>{
      w.life-=dt;if(w.life<=0)return false;const t=1-w.life/.72,rad=.18+w.size*t,center=this.project(0,.06,worldZ(POS.arrival)),right=this.project(rad,.06,worldZ(POS.arrival)),up=this.project(0,.06,worldZ(POS.arrival)-rad);
      c.save();c.strokeStyle=`rgba(104,229,255,${w.life*.85})`;c.lineWidth=1.5+2*w.life;c.beginPath();c.ellipse(center.x,center.y,Math.max(1,right.x-center.x),Math.max(1,Math.abs(up.y-center.y)),0,0,TAU);c.stroke();c.restore();return true;
    });
    // Labels are projected from exact 3D world geometry. Unlike HTML panels they
    // follow the moving camera and never jump independently of the gates.
    for(let i=0;i<4;i++){
      const g=i===3?engine.shared:engine.lanes[i],d=this.gates[i];
      const center=this.project(d.x,d.signY+.07,d.signZ+.14),a=this.project(d.x-d.span,d.signY,d.signZ),b=this.project(d.x+d.span,d.signY,d.signZ);
      const hh=(d.shared?1.10:.96)/2,upper=this.project(d.x,d.signY+hh*Math.cos(d.pitch),d.signZ+hh*Math.sin(d.pitch)),lower=this.project(d.x,d.signY-hh*Math.cos(d.pitch),d.signZ-hh*Math.sin(d.pitch));
      const size=clamp(Math.min((b.x-a.x)*.225,Math.abs(lower.y-upper.y)*.98+1.5),15,29);
      if(g.intact){
        const label=gateLabel(g.operation);c.font=`900 ${Math.round(size)}px ${LABEL_FONT}`;
        const fit=Math.min(size,size*(b.x-a.x)*.90/Math.max(1,c.measureText(label).width));
        this.label(c,label,center,Math.max(11,fit),'#ffffff',i===1||i===3?'#43288b':'#15538b');
        if(i===3){const name=this.project(0,d.signY+.59,d.signZ-.24);this.label(c,'共振之門',{x:name.x,y:name.y-6},clamp(size*.48,12,17),'#fff5dc','#493c61',800);}
      }else{
        const p=this.project(d.x,.34,d.z);this.label(c,'已損毀',p,clamp(size*.49,12,16),'#ffddd7','#782e39',800);
      }
    }
    for(let i=0;i<3;i++){
      const g=engine.lanes[i];if(!g.intact)continue;const x=worldX(LANE_X[i],POS.rope),z=worldZ(POS.rope)-this.ropeBow(g),p=this.project(x,.73,z),hit=this.ropeHit[i];
      if(g.locked){const size=clamp(this.h*.039,18,31);this.label(c,String(g.remaining),{x:p.x,y:p.y-size*.52},size+hit*1.6,hit>.25?'#ffe397':g.remaining<=3?'#ffc3b2':'#fffaf0','#453425');}
      else{this.label(c,'已開啟',{x:p.x,y:p.y+9},clamp(this.h*.019,11,15),'#d5ffde','#345e52',700);}
    }
    // A small glowing ring is anchored around the actual crystal cart.
    const coreX=worldX(this.emitter,POS.core),coreZ=worldZ(POS.core),p=this.project(coreX,1.23,coreZ),p0=this.project(coreX-.43,1.23,coreZ),rr=Math.max(7,p.x-p0.x),pulse=.55+.2*Math.sin(this.t*4);
    c.save();c.strokeStyle=`rgba(106,230,255,${pulse+.16*this.coreFlash})`;c.lineWidth=1.5;c.beginPath();c.ellipse(p.x,p.y,rr*(1.15+this.coreFlash*.28),rr*.38,Math.sin(this.t*1.5)*.25,0,TAU);c.stroke();c.restore();
    const bottom=this.project(0,.11,worldZ(.956));this.label(c,'左右拖曳召喚核心',{x:bottom.x,y:bottom.y+3},clamp(this.h*.019,10,15),'#fff5df','#544638',800);
    if(dt>0&&engine.blue>0&&engine.red>0&&this.t-this.lastClash>.075){
      this.lastClash=this.t;const y=this.plan?.contactY??engine.front,u=seedRandom(this.t*19.91)*1.90-.95;
      this.burst(worldX(u,y),.34,worldZ(y),'#fff9d2',4,.5);
    }
    this.particles=this.particles.filter(a=>{a.life-=dt;if(a.life<=0)return false;a.x+=a.vx*dt;a.z+=a.vz*dt;a.y+=a.vy*dt;a.vy-=dt*6;const p=this.project(a.x,Math.max(.06,a.y),a.z);c.globalAlpha=clamp(a.life*1.5,0,.94);c.fillStyle=a.color;c.beginPath();c.moveTo(p.x,p.y-a.size*1.7);c.lineTo(p.x+a.size,p.y);c.lineTo(p.x,p.y+a.size*1.7);c.lineTo(p.x-a.size,p.y);c.closePath();c.fill();return true;});c.globalAlpha=1;
    this.popups=this.popups.filter(o=>{o.life-=dt;if(o.life<=0)return false;const p=this.project(o.x,o.y+(o.max-o.life)*1.3,o.z);c.globalAlpha=Math.min(1,o.life*2.6);this.label(c,o.text,p,clamp(this.h*.032,17,26),o.color,'#403249');return true;});c.globalAlpha=1;
    if(engine.front>.405&&engine.red>0){const p={x:this.w/2,y:24};const msg=engine.shared.intact?'共振之門告急':'召喚核心告急';c.save();c.font=`800 13px ${LABEL_FONT}`;const width=c.measureText(msg).width+28;c.fillStyle='rgba(109,32,47,.93)';c.beginPath();c.roundRect(p.x-width/2,p.y-13,width,27,6);c.fill();this.label(c,msg,p,13,'#ffe7d7','#7c3540',800);c.restore();}
  }
}

// Graceful fallback for devices that explicitly lack WebGL 2. The same controls,
// game clock and arithmetic still work on the 2D drawing surface.
export class ArenaRenderer {
  constructor(canvas){
    this.canvas=canvas;const labels=document.getElementById('arenaLabels');let gl=null;
    try{gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:true,premultipliedAlpha:false,powerPreference:'high-performance',stencil:false});if(!gl)throw new Error('WebGL 2 unavailable');this.impl=new WebGLArena(canvas,gl,labels);this.mode='webgl2';}
    catch(err){
      console.info('Using the 3D sprite renderer:',err.message);let target=canvas;
      if(gl){target=document.createElement('canvas');target.className='arena-fallback';target.setAttribute('aria-hidden','true');canvas.parentElement.insertBefore(target,canvas);canvas.style.opacity='0';}
      try{this.impl=new WebGLArena(canvas,null,labels,target);this.mode='sprite3d';}
      catch(error){console.warn('3D sprite renderer unavailable:',error.message);labels.hidden=true;this.impl=new CanvasFallback(target);this.mode='canvas';canvas.dataset.renderer='canvas';}
    }
  }
  set language(value){this.impl.language=value;}get language(){return this.impl.language;}
  reset(e){this.impl.reset(e);}draw(e,dt){this.impl.draw(e,dt);}event(e,engine){this.impl.event(e,engine);}
  laneAt(x){return this.impl.laneAt(x);}
  pointerLane(x){if(this.impl.pointerLane)return this.impl.pointerLane(x);const lane=this.impl.laneAt(x);return {lane,x:LANE_X[lane]};}
}
