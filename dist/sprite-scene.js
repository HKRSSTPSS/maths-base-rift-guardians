// A cached, perspective-correct software renderer for browsers with WebGL disabled.
// The scenery is projected from the same 3D models; the marching characters are
// baked from those meshes into an antialiased 8-direction / 16-frame atlas.
import { POS, LANE_X, clamp } from './engine.js?v=5.0.0';
import { project, TAU } from './mini3d.js?v=5.0.0';
import { worldX, worldZ, halfWidth, MAX_CROWD, PACKET_CAPACITY, CLOSE_CAPACITY } from './crowd-motion.js?v=5.0.0';
import { terrainGeometry, gateGeometry, routeGeometry, ropePosts } from './arena-models.js?v=5.0.0';

const SUN=[-.45,.84,.45],RIM=[.65,.42,-.78],norm=v=>{const d=Math.hypot(...v)||1;return v.map(x=>x/d);};
const light=norm(SUN),rim=norm(RIM),focal=1/Math.tan(37*Math.PI/360);
const col=(n,c)=>{
  const d=Math.hypot(...n)||1,x=n[0]/d,y=n[1]/d,z=n[2]/d;
  const sun=Math.max(0,x*light[0]+y*light[1]+z*light[2]),r=Math.max(0,x*rim[0]+y*rim[1]+z*rim[2]),m=.67+.46*sun+.07*Math.max(0,y);
  return `rgb(${Math.round(clamp(c[0]*m+.075*r,0,1)*255)},${Math.round(clamp(c[1]*m+.09*r,0,1)*255)},${Math.round(clamp(c[2]*m+.11*r,0,1)*255)})`;
};
function projectionTriangles(geometry,matrix,w,h){
  const result=[];
  for(const shape of geometry){const data=shape.data;
    for(let p=0;p<data.length;p+=36){
      const a=project(matrix,data[p],data[p+1],data[p+2],w,h),b=project(matrix,data[p+12],data[p+13],data[p+14],w,h),c=project(matrix,data[p+24],data[p+25],data[p+26],w,h);
      if(a.depth<=0||b.depth<=0||c.depth<=0)continue;
      if(Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))<.02)continue;
      const depth=(a.depth+b.depth+c.depth)/3;
      result.push({a,b,c,depth,color:col(data.slice(p+3,p+6),data.slice(p+6,p+9))});
    }
  }
  result.sort((a,b)=>b.depth-a.depth);return result;
}
function rasterGeometry(geometry,matrix,w,h,ratio,crop=false){
  const triangles=projectionTriangles(geometry,matrix,w,h);let x0=0,y0=0,x1=w,y1=h;
  if(crop&&triangles.length){x0=w;y0=h;x1=0;y1=0;for(const t of triangles)for(const p of [t.a,t.b,t.c]){x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);}x0=Math.floor(x0-3);y0=Math.floor(y0-3);x1=Math.ceil(x1+3);y1=Math.ceil(y1+3);}
  const ww=Math.max(1,x1-x0),hh=Math.max(1,y1-y0),canvas=document.createElement('canvas');canvas.width=Math.ceil(ww*ratio);canvas.height=Math.ceil(hh*ratio);const c=canvas.getContext('2d');
  c.setTransform(ratio,0,0,ratio,-x0*ratio,-y0*ratio);
  // Overlapping antialiased edges are filled with the same material colour so
  // coplanar stone slabs remain crisp rather than exposing hairline cracks.
  c.lineJoin='round';c.lineWidth=.42;
  for(const t of triangles){c.fillStyle=t.color;c.strokeStyle=t.color;c.beginPath();c.moveTo(t.a.x,t.a.y);c.lineTo(t.b.x,t.b.y);c.lineTo(t.c.x,t.c.y);c.closePath();c.fill();c.stroke();}
  return {canvas,x:x0,y:y0,w:ww,h:hh};
}
function asset(name){const image=new Image();image.decoding='async';image.src=`assets/${name}?v=5.0.0`;return image;}
function atlasSet(name){
  return [
    {image:asset(name+'-3d-atlas-small.webp'),w:24,h:28},
    {image:asset(name+'-3d-atlas-medium.webp'),w:48,h:56},
    {image:asset(name+'-3d-atlas.webp'),w:96,h:112}
  ];
}
const loaded = a => a.image.complete && a.image.naturalWidth;
// Pre-filtered crystal tokens for formations whose full chibi sprite would
// cover fewer than a handful of pixels. They remain individual, animated
// markers and match the colours and apparent footprint of both teams.
function microStamp(red){
  const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
  const c=canvas.getContext('2d'),gradient=c.createLinearGradient(3,2,12,14);
  gradient.addColorStop(0,red?'#ffbdbe':'#b7f5ff');gradient.addColorStop(.36,red?'#ff526e':'#44baff');gradient.addColorStop(1,red?'#b62655':'#166acb');
  c.fillStyle=red?'#81213f40':'#104d9140';c.beginPath();c.ellipse(8,13,6.7,2.3,0,0,TAU);c.fill();
  c.beginPath();c.moveTo(8,.6);c.lineTo(14.4,4);c.lineTo(14.9,9.8);c.lineTo(8,14);c.lineTo(1.1,9.8);c.lineTo(1.6,4);c.closePath();c.fillStyle=gradient;c.fill();
  c.fillStyle=red?'#ffe1d9':'#e5ffff';c.beginPath();c.moveTo(7.8,2.0);c.lineTo(4,4.4);c.lineTo(7.3,5.6);c.lineTo(10.7,3.9);c.closePath();c.fill();
  return canvas;
}

// Dense formations use a single transparent pixel layer. A tiny crystal stamp
// is written into that layer for each logical representative, eliminating
// tens of thousands of individual Canvas draw calls. Colours have the same
// luminance/footprint and a softly lit crystal facet on both teams.
class MicroField {
  constructor(){
    this.canvas=document.createElement('canvas');this.ctx=this.canvas.getContext('2d',{alpha:true});
    this.width=0;this.height=0;this.count=0;
    this.stamps=[[],[]];
    for(let team=0;team<2;team++)for(let size=2;size<=12;size++){
      const data=[],base=team===0?[235,56,92]:[31,148,245];
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const u=(x+.5)/size,v=(y+.5)/size,dx=Math.abs(u-.5),dy=Math.abs(v-.5);
        const edge=Math.max(dx*.70+dy,dx+dy*.70),alpha=size<=2?235:Math.round(clamp((.57-edge)*size*1.15,0,1)*255);
        if(alpha<18)continue;
        const glint=Math.max(0,1-Math.hypot(u-.33,v-.27)*1.9),light=.79+.40*glint;
        const rr=Math.min(255,Math.round(base[0]*light+glint*27)),gg=Math.min(255,Math.round(base[1]*light+glint*34)),bb=Math.min(255,Math.round(base[2]*light+glint*42));
        data.push(x,y,(rr|(gg<<8)|(bb<<16)|(alpha<<24))>>>0);
      }
      this.stamps[team][size]=new Uint32Array(data);
    }
  }
  begin(width,height){
    if(this.width!==width||this.height!==height){
      this.width=width;this.height=height;this.canvas.width=width;this.canvas.height=height;
      this.image=this.ctx.createImageData(width,height);this.pixels=new Uint32Array(this.image.data.buffer);
    }else this.pixels.fill(0);
    this.count=0;
  }
  add(x,y,diameter,team,pulse,opacity=1){
    const size=clamp(Math.round(diameter),2,12),stamp=this.stamps[team][size];
    const ox=Math.round(x-size*.5),oy=Math.round(y-size*.64-pulse*size*.11),w=this.width,h=this.height;
    if(ox>=w||oy>=h||ox+size<0||oy+size<0)return;
    if(ox>=0&&oy>=0&&ox+size<w&&oy+size<h){
      let index=oy*w+ox;
      if(opacity>=.999){for(let i=0;i<stamp.length;i+=3)this.pixels[index+stamp[i]+stamp[i+1]*w]=stamp[i+2];}
      else for(let i=0;i<stamp.length;i+=3){const color=stamp[i+2],at=index+stamp[i]+stamp[i+1]*w,a=Math.round((color>>>24)*opacity);if(a>=(this.pixels[at]>>>24))this.pixels[at]=(color&0x00ffffff)|(a<<24);}
    }else{
      for(let i=0;i<stamp.length;i+=3){const px=ox+stamp[i],py=oy+stamp[i+1],color=stamp[i+2];if(px>=0&&px<w&&py>=0&&py<h){const at=py*w+px,a=Math.round((color>>>24)*opacity);if(a>=(this.pixels[at]>>>24))this.pixels[at]=(color&0x00ffffff)|(a<<24);}}
    }
    this.count++;
  }
  paint(ctx,w,h){
    if(!this.count)return;
    this.ctx.putImageData(this.image,0,0);ctx.drawImage(this.canvas,0,0,w,h);
  }
}

export class SpriteScene {
  constructor(canvas){
    this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:true,desynchronized:true});if(!this.ctx)throw new Error('Canvas 2D unavailable');
    this.guardian=atlasSet('guardian');this.glitch=atlasSet('glitch');this.generator=asset('generator-3d.webp');
    this.micro=[microStamp(true),microStamp(false)];this.microField=new MicroField();
    const capacity=MAX_CROWD+PACKET_CAPACITY+CLOSE_CAPACITY;
    this.cacheKey='';this.worldId='';this.bins=new Int32Array(128);this.next=new Int32Array(capacity);this.which=new Uint8Array(capacity);this.indices=new Uint32Array(capacity);
    this.screenX=new Float32Array(capacity);this.screenY=new Float32Array(capacity);this.screenS=new Float32Array(capacity);this.fps=0;
  }
  setWorld(world){
    if(world.id===this.worldId)return this.descriptions;
    this.worldId=world.id;this.cacheKey='';this.terrainGeo=terrainGeometry(world);this.routeGeo=[0,1,2].map(i=>routeGeometry(world,i));
    this.gateGeo=[0,1,2,-1].map(i=>{const g=gateGeometry(i,world),posts=i>=0&&world.costs[i]>0?[ropePosts(i)]:[];return {active:[g.base,g.banner,...posts],broken:[g.broken],description:g.description};});
    this.descriptions=this.gateGeo.map(g=>g.description);return this.descriptions;
  }
  prepare(renderer){
    const w=renderer.w,h=renderer.h,r=renderer.pixelRatio,m=renderer.camera,key=`${this.worldId}:${renderer.width}:${renderer.height}`;
    if(key===this.cacheKey)return;
    this.terrain=rasterGeometry([this.terrainGeo],m,w,h,r);this.routes=this.routeGeo.map(g=>rasterGeometry([g],m,w,h,r,true));
    this.gates=this.gateGeo.map(g=>({active:rasterGeometry(g.active,m,w,h,r,true),broken:rasterGeometry(g.broken,m,w,h,r,true)}));this.cacheKey=key;
  }
  paintImage(c,layer){c.drawImage(layer.canvas,layer.x,layer.y,layer.w,layer.h);}
  drawFlock(c,renderer,foreground=false){
    const lists=foreground?[renderer.joiningBatch,renderer.packetBatch,renderer.closeBatch]:[renderer.redBatch,renderer.blueBatch];
    if(!lists.some(list=>list.count))return 0;
    const atlases=foreground?[this.guardian,this.guardian,this.guardian]:[this.glitch,this.guardian];
    const m=renderer.camera,w=renderer.w,h=renderer.h,clock=renderer.t,ratio=renderer.pixelRatio,hs=renderer.horizontalScale||1;
    // The same screen-space detail threshold applies before, at, and
    // after a gate; reassigning a token to the field cannot change its art.
    const detailCut=10.3*ratio;
    this.microField.begin(renderer.width,renderer.height);
    this.bins.fill(-1);let total=0;
    for(let group=0;group<lists.length;group++){
      const list=lists[group],data=list.data;
      for(let i=0;i<list.count;i++){
        const p=i*8,x=data[p],z=data[p+1],scale=data[p+2],phase=data[p+4],lift=data[p+7],opacity=Math.min(1,data[p+6]/.90),team=!foreground&&group===0?0:1;
        const cw=m[3]*x+m[7]*lift+m[11]*z+m[15],sx=(.5+(m[0]*x+m[4]*lift+m[8]*z+m[12])/(cw*2))*w,sy=(.5-(m[1]*x+m[5]*lift+m[9]*z+m[13])/(cw*2))*h;
        const s=scale*h*focal/(2*cw*106),pixels=96*s*hs*ratio;
        if(s<=0||opacity<.015||sx<-30||sx>w+30||sy<-40||sy>h+35)continue;
        if(pixels<detailCut){
          const pulse=.5+.5*Math.sin(clock*5.7+phase);
          this.microField.add(sx*ratio,sy*ratio,Math.max(1.8,pixels*.68),team,pulse,opacity);
          continue;
        }
        const bin=clamp(Math.floor((z+17.8)/35.6*128),0,127);
        this.screenX[total]=sx;this.screenY[total]=sy;this.screenS[total]=s;
        this.indices[total]=i;this.which[total]=group;this.next[total]=this.bins[bin];this.bins[bin]=total++;
      }
    }
    this.microField.paint(c,w,h);const micros=this.microField.count;
    let alpha=1;
    for(let bin=0;bin<128;bin++)for(let index=this.bins[bin];index>=0;index=this.next[index]){
      const group=this.which[index],a=lists[group].data,p=this.indices[index]*8,yaw=a[p+3],phase=a[p+4],gait=a[p+5];
      const sx=this.screenX[index],sy=this.screenY[index],s=this.screenS[index],xs=s*hs;
      const set=atlases[group],pixels=96*xs*ratio,team=!foreground&&group===0?0:1,opacity=Math.min(1,a[p+6]/.90);
      if(opacity!==alpha){c.globalAlpha=opacity;alpha=opacity;}
      let atlas=set[pixels<31?0:pixels<61?1:2];
      if(!loaded(atlas))atlas=loaded(set[0])?set[0]:loaded(set[1])?set[1]:set[2];
      const direction=((Math.round(yaw/TAU*8)%8)+8)%8,cycle=phase/TAU,frame=Math.floor((cycle-Math.floor(cycle))*16);
      if(loaded(atlas)){c.drawImage(atlas.image,direction*atlas.w,frame*atlas.h,atlas.w,atlas.h,sx-48*xs,sy-82*s,96*xs,112*s);}
      else{const diameter=48*xs;c.drawImage(this.micro[team],sx-diameter*.5,sy-diameter*.7,diameter,diameter);}
    }
    if(alpha!==1)c.globalAlpha=1;
    return micros;
  }
  drawRope(c,renderer,engine,lane){
    const g=engine.lanes[lane];if(!g.intact||!g.locked)return;
    const x=worldX(LANE_X[lane],POS.rope),z=worldZ(POS.rope),span=halfWidth(POS.rope)*.279,bow=renderer.ropeBow(g),points=[];
    for(let k=0;k<=32;k++){const a=k/32;points.push(renderer.project(x-span+span*2*a,.67+Math.sin(a*Math.PI)*.025,z-bow*Math.sin(a*Math.PI)));}
    const trace=()=>{c.beginPath();for(let i=0;i<points.length;i++){const p=points[i];i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);}};
    const thickness=clamp(renderer.h*.009,3.6,6.4);c.save();c.lineCap='round';trace();c.strokeStyle='#493220';c.lineWidth=thickness+2.4;c.stroke();trace();c.lineWidth=thickness;c.strokeStyle=g.remaining<=Math.max(3,g.initial*.17)||renderer.ropeHit[lane]>.5?'#da6349':'#b78244';c.stroke();
    for(let i=1;i<points.length;i++){const p=points[i];c.beginPath();c.moveTo(p.x-1.7,p.y-thickness*.42);c.lineTo(p.x+1.7,p.y+thickness*.4);c.lineWidth=1.1;c.strokeStyle='#f1cc92aa';c.stroke();}c.restore();
  }
  drawGateShadows(c,renderer,engine){
    c.save();c.lineCap='round';
    for(let i=0;i<4;i++){
      const g=i===3?engine.shared:engine.lanes[i];if(!g.intact)continue;const d=renderer.gates[i];
      const a=renderer.project(d.x-d.span+.7,0,d.z-.62),b=renderer.project(d.x+d.span+.7,0,d.z-.62);
      c.strokeStyle='rgba(48,43,54,.13)';c.lineWidth=6.7;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
      for(const s of [-1,1]){const p=renderer.project(d.x+s*d.span,0,d.z),q=renderer.project(d.x+s*d.span+.74,0,d.z-.66);c.strokeStyle='rgba(48,43,54,.19)';c.lineWidth=2.9;c.beginPath();c.moveTo(p.x,p.y);c.lineTo(q.x,q.y);c.stroke();}
    }
    c.restore();
  }
  render(renderer,engine){
    this.prepare(renderer);const c=this.ctx,m=renderer.camera,w=renderer.w,h=renderer.h,ratio=renderer.pixelRatio;
    // The pre-filtered image levels retain the crystalline outlines without
    // asking the CPU to shrink thousands of full-size images every frame.
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,renderer.width,renderer.height);c.setTransform(ratio,0,0,ratio,0,0);c.imageSmoothingEnabled=true;c.imageSmoothingQuality='low';
    this.paintImage(c,this.terrain);this.paintImage(c,this.routes[engine.selected]);this.drawGateShadows(c,renderer,engine);
    const fieldMicros=this.drawFlock(c,renderer);
    for(let i=0;i<4;i++){const g=i===3?engine.shared:engine.lanes[i];this.paintImage(c,g.intact?this.gates[i].active:this.gates[i].broken);
      if(g.intact&&renderer.flashes[i]>.15){const d=renderer.gates[i],p=renderer.project(d.x,d.signY+.07,d.signZ+.14),a=renderer.project(d.x-d.span,d.signY,d.signZ),b=renderer.project(d.x+d.span,d.signY,d.signZ);c.fillStyle=`rgba(176,235,255,${renderer.flashes[i]*.23})`;c.beginPath();c.roundRect(a.x,p.y-7,b.x-a.x,14,3);c.fill();}
    }
    for(let i=0;i<3;i++)this.drawRope(c,renderer,engine,i);
    const x=worldX(renderer.emitter,POS.core),z=worldZ(POS.core),p=renderer.project(x,0,z),scale=1.04*h*focal/(p.depth*2*76),xs=scale*(renderer.horizontalScale||1);
    if(this.generator.complete&&this.generator.naturalWidth)c.drawImage(this.generator,p.x-96*xs,p.y-142*scale,192*xs,192*scale);
    else {c.fillStyle='#4ad9f8';c.beginPath();c.ellipse(p.x,p.y-26,12,19,0,0,TAU);c.fill();}
    // Draw the continuous portal stream over the fascia so that crossing
    // the raised sign never blanks out the travelling familiar.
    const flowMicros=this.drawFlock(c,renderer,true);
    renderer.canvas.dataset.microUnits=String(fieldMicros+flowMicros);
  }
}
