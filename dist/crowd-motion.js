import { POS, clamp } from './engine.js?v=5.0.0';

export const BOARD_START=.032, BOARD_END=.978;
const curve=[[BOARD_START,10.5],[.075,12.2],[.17,13.2],[.28,13.2],[.37,12.1],[.432,9.3],[.485,5.75],[.515,3.73],[.557,6.25],[.62,8.65],[.74,9.15],[.88,9.23],[.944,8.91],[BOARD_END,7.69]];
const smooth=t=>t*t*(3-2*t), frac=x=>x-Math.floor(x);
export const lerp=(a,b,t)=>a+(b-a)*t;
export const worldZ=y=>(y-.5)*34;

function rawWidth(y){
  if(y<=curve[0][0])return curve[0][1];
  for(let i=1;i<curve.length;i++)if(y<=curve[i][0]){const a=curve[i-1],b=curve[i];return lerp(a[1],b[1],smooth((y-a[0])/(b[0]-a[0])));}
  return curve.at(-1)[1];
}
const widthLUT=new Float32Array(2049);for(let i=0;i<widthLUT.length;i++)widthLUT[i]=rawWidth(i/2048);
export function halfWidth(y){const a=clamp(y,0,1)*2048,i=Math.floor(a);return lerp(widthLUT[i],widthLUT[Math.min(2048,i+1)],a-i);}
export const worldX=(u,y)=>u*halfWidth(y);
export function seedRandom(i){return frac(Math.sin(i*12.9898+78.233)*43758.5453123);}

// Every side is sampled by ONE scale. For ordinary crowds every logical
// unit has its own animated marker. Larger crowds use progressively denser
// representations rather than independent, saturating caps.
export const EXACT_CROWD = 16000;
export const MAX_CROWD = 42000;
export const PACKET_CAPACITY = 32768;
export const CLOSE_CAPACITY = 640;
const REF_DISTANCE=46.2;
const DEPTH_SLOPE=Math.cos(55*Math.PI/180);
const depthAt=y=>REF_DISTANCE-DEPTH_SLOPE*(worldZ(y)-2.3);
export function perspectiveCompensation(y){return depthAt(y)/REF_DISTANCE;}

// Equal projected areas, rather than equal vertical spans, have the same
// screen-space capacity. This corrects the compressed far-away red band.
const AREA_STEPS=4096, areaTable=new Float64Array(AREA_STEPS+1);
function areaWeight(y){return 2*halfWidth(y)*34/Math.pow(perspectiveCompensation(y),3);}
for(let i=1;i<=AREA_STEPS;i++)areaTable[i]=areaTable[i-1]+(areaWeight((i-1)/AREA_STEPS)+areaWeight(i/AREA_STEPS))*.5/AREA_STEPS;
const AREA_MAX=areaTable[AREA_STEPS], reverseArea=new Float32Array(AREA_STEPS+1);
let cursor=0;
for(let i=0;i<=AREA_STEPS;i++){
  const a=AREA_MAX*i/AREA_STEPS;while(cursor<AREA_STEPS-1&&areaTable[cursor+1]<a)cursor++;
  reverseArea[i]=(cursor+(a-areaTable[cursor])/Math.max(1e-8,areaTable[cursor+1]-areaTable[cursor]))/AREA_STEPS;
}
export function projectedAreaAt(y){const f=clamp(y,0,1)*AREA_STEPS,i=Math.min(AREA_STEPS-1,Math.floor(f));return lerp(areaTable[i],areaTable[i+1],f-i);}
export function yAtProjectedArea(area){const f=clamp(area/AREA_MAX,0,1)*AREA_STEPS,i=Math.min(AREA_STEPS-1,Math.floor(f));return lerp(reverseArea[i],reverseArea[i+1],f-i);}

export function representativeTotal(count, maximum=MAX_CROWD){
  const n=Math.max(0,Math.round(count)),exact=Math.min(EXACT_CROWD,maximum);
  if(n<=exact)return n;
  if(exact===maximum)return maximum;
  // Continuous growth: even million-unit releases add more visible markers.
  return Math.min(n,maximum,Math.floor(exact+2450*Math.log2(n/exact)));
}

export function crowdPlan(engine, maximum=MAX_CROWD){
  const blue=Math.max(0,Math.round(engine.blue)),red=Math.max(0,Math.round(engine.red)),total=blue+red;
  const visible=representativeTotal(total,maximum),bluePart=total?blue/total:0,redPart=total?red/total:0;
  const blueCount=blue===0?0:red===0?visible:clamp(Math.round(visible*bluePart),1,visible-1),redCount=visible-blueCount;
  const top=POS.top-.015,front=clamp(engine.front,top+.013,.966);
  // In the ordinary arena, even the last unengaged formation is beyond
  // the exit. Otherwise an arriving character walks BACK toward the gate
  // while waiting to engage, creating an apparent break in the stream.
  const bottom=clamp(Math.max(POS.arrival-.025,front+.040),POS.arrival-.025,.973);
  const startArea=projectedAreaAt(top),endArea=projectedAreaAt(bottom),capacity=endArea-startArea;
  const physicalArea=projectedAreaAt(front)-startArea;
  // When the forces are comparable, expand the formations into the bowl,
  // instead of squeezing the red side into the engine's retreat limit.
  const balanced=smooth(clamp(2*Math.min(bluePart,redPart)/.60,0,1));
  const requested=redPart>0?physicalArea/redPart:capacity;
  const occupied=total?Math.min(capacity,Math.max(requested,capacity*balanced,visible*.0055)):0;
  const redArea=occupied*redPart,blueArea=occupied*bluePart;
  const redEnd=startArea+redArea;
  // The proportional blue formation is its eventual destination, not a
  // thin holding stripe near the entrance. Each new member physically
  // marches toward it from its transferred portal pose (see joining).
  const blueStart=redEnd;
  const scale=visible?clamp(Math.sqrt(occupied/visible)*1.53,.085,.94):.94;
  return {
    blue,red,total,visible,blueCount,redCount,bluePart,redPart,
    perMarker:visible?total/visible:1,scale,occupied,contactY:yAtProjectedArea(redEnd),
    redRange:{start:startArea,end:redEnd,area:redArea},
    blueRange:{start:blueStart,end:blueStart+blueArea,area:blueArea}
  };
}

// The delivery animation is independent of the arena sample. Large packets
// continue blooming through both gates; they never hit the old 85/150 cap.
export function visualPacketCount(count,phase=3){
  const n=Math.max(0,Math.round(count));if(n<=48)return n;
  if(phase===0||phase===1)return Math.min(n,Math.floor(48+24*Math.log2(n/48)));
  return Math.min(n,920,Math.floor(48+47*Math.log2(n/48)));
}

// Persistent jittered low-discrepancy anchors prevent row re-indexing and
// remove the previous conspicuous diagonal lattice. Motion is interpolated
// using time, not frames, and each marker keeps its own pose and identity.
export class CrowdMotion {
  constructor(side,capacity=MAX_CROWD){
    this.side=side;this.capacity=capacity;this.clock=0;this.upper=0;this.count=0;
    this.u=new Float32Array(capacity);this.v=new Float32Array(capacity);this.phase=new Float32Array(capacity);this.variation=new Float32Array(capacity);
    this.x=new Float32Array(capacity);this.z=new Float32Array(capacity);this.fade=new Float32Array(capacity);this.yaw=new Float32Array(capacity);this.gait=new Float32Array(capacity);
    this.sinPhase=new Float32Array(capacity);this.cosPhase=new Float32Array(capacity);this.depthScale=new Float32Array(capacity);
    this.size=new Float32Array(capacity);this.joining=new Uint8Array(capacity);this.joinAge=new Float32Array(capacity);this.originId=new Float64Array(capacity);this.replaced=new Uint8Array(capacity);
    const seed=side==='blue'?22.3:9.7;
    for(let i=0;i<capacity;i++){
      const j=i+seed;
      this.u[i]=frac(.5+j*.7548776662466927+(seedRandom(j*1.73)-.5)*.092)*1.91-.955;
      this.v[i]=frac(.3+j*.5698402909980532+(seedRandom(j*5.19+4)-.5)*.086);
      this.phase[i]=seedRandom(j)*Math.PI*2;
      this.sinPhase[i]=Math.sin(this.phase[i]);this.cosPhase[i]=Math.cos(this.phase[i]);
      // Equal appearance for red and blue; only a small symmetric variation.
      this.variation[i]=.96+seedRandom(i*2.13+seed)*.08;
      this.yaw[i]=side==='red'?Math.PI:0;this.depthScale[i]=1;
    }
  }
  range(plan){return this.side==='blue'?plan.blueRange:plan.redRange;}
  desired(engine,plan=crowdPlan(engine,this.capacity)){
    return Math.min(this.capacity,this.side==='blue'?plan.blueCount:plan.redCount);
  }
  arrivalCapacity(plan,logicalArrivals=0){
    const next=Math.min(this.capacity,plan.blueCount),added=Math.max(0,next-this.count);
    if(this.side!=='blue'||!logicalArrivals||!next)return added;
    // New arrivals are still visible when simultaneous cancellation means
    // the net army has NOT grown. Reuse settled contact-line slots, not
    // the characters already travelling into the field.
    const arriving=Math.min(next,Math.max(1,Math.round(logicalArrivals/plan.perMarker)));
    const extra=Math.max(0,arriving-added);
    let available=0;
    for(let i=0;i<Math.min(this.count,next)&&available<extra;i++)if(!this.joining[i])available++;
    return Math.min(next,added+available);
  }
  target(i,range){
    const y=yAtProjectedArea(lerp(range.start,range.end,this.v[i]));
    return [worldX(this.u[i],y),worldZ(y)];
  }
  reset(engine,plan=crowdPlan(engine,this.capacity)){
    this.clock=0;this.fade.fill(0);this.joining.fill(0);this.joinAge.fill(0);this.originId.fill(0);this.count=this.desired(engine,plan);this.upper=this.count;
    const range=this.range(plan);
    for(let i=0;i<this.count;i++){
      const [x,z]=this.target(i,range);
      this.x[i]=x;this.z[i]=z;this.fade[i]=1;this.yaw[i]=this.side==='blue'?0:Math.PI;this.gait[i]=.62;
      this.depthScale[i]=perspectiveCompensation(z/34+.5);
      this.size[i]=plan.scale*this.variation[i]*this.depthScale[i];
    }
  }
  update(engine,dt,plan=crowdPlan(engine,this.capacity),options={}){
    if(dt<=0)return;
    this.clock+=dt;const wants=this.desired(engine,plan),old=this.count,range=this.range(plan),blue=this.side==='blue';
    const arrivals=options.arrivals??[],baseScale=options.baseScale??plan.scale;
    const added=Math.max(0,wants-old);let replacementCount=blue?Math.max(0,arrivals.length-added):0,replacementIndex=0;
    if(replacementCount){
      this.replaced.fill(0,0,wants);
      // Prefer the front contact line where old energies are cancelled.
      for(let pass=0;pass<2&&replacementCount;pass++)for(let i=Math.min(old,wants)-1;i>=0&&replacementCount;i--){
        if(this.joining[i]||this.replaced[i]||(pass===0&&this.v[i]>.27))continue;
        this.replaced[i]=1;replacementCount--;replacementIndex++;
      }
    }
    const replacing=replacementIndex;replacementIndex=0;
    const response=1-Math.exp(-dt*(blue?4.3:4.0)),turn=1-Math.exp(-dt*6),grow=dt*4.6;
    const sizeEase=1-Math.exp(-dt*5.4),joinSizeEase=1-Math.exp(-dt*1.35),cycleStep=dt*Math.PI*2;
    const sw=Math.sin(this.clock*3.1),cw=Math.cos(this.clock*3.1),baseYaw=blue?0:Math.PI;
    for(let i=0;i<wants;i++){
      const sway=sw*this.cosPhase[i]+cw*this.sinPhase[i];
      const y=yAtProjectedArea(lerp(range.start,range.end,this.v[i]));
      let tx=worldX(clamp(this.u[i]+sway*.006,-.975,.975),y),tz=worldZ(y)+sway*.027;
      if(i>=old||(replacing&&this.replaced[i])){
        const offset=i>=old?i-old:added+replacementIndex++,source=blue&&arrivals.length?arrivals[offset%arrivals.length]:null;
        this.joining[i]=0;this.joinAge[i]=0;this.originId[i]=0;
        if(source){
          // Handoff is a pose transfer, not a fresh spawn. The same
          // character crosses the shared gate and then joins its slot.
          const clone=offset>=arrivals.length;
          const jitter=clone?.035:0;
          this.x[i]=source.x+(seedRandom(i*.73)-.5)*jitter;
          this.z[i]=source.z+(seedRandom(i*1.31)-.5)*jitter;
          this.size[i]=Math.max(.035,source.scale*(clone?.35:1));
          this.yaw[i]=source.yaw??baseYaw;this.phase[i]=(source.phase??this.phase[i])+(clone?seedRandom(i*1.9)*.65:0);
          this.sinPhase[i]=Math.sin(this.phase[i]);this.cosPhase[i]=Math.cos(this.phase[i]);
          this.gait[i]=source.gait??1;this.fade[i]=1;this.joining[i]=1;this.originId[i]=source.uid??source.originId??0;
        }else if(blue&&old>0){
          // A change in the common sampling scale is density refinement,
          // not a new wave appearing at the gate.
          const parent=Math.min(old-1,Math.floor(seedRandom(i*3.71+1)*old));
          this.x[i]=this.x[parent];this.z[i]=this.z[parent];this.size[i]=Math.max(.035,this.size[parent]*.44);
          this.yaw[i]=this.yaw[parent];this.fade[i]=.55;
        }else if(blue){
          this.x[i]=this.u[i]*halfWidth(POS.arrival)*.76;this.z[i]=worldZ(POS.arrival+.020*this.v[i]);
          this.size[i]=Math.max(.035,baseScale*.65);this.fade[i]=.55;this.yaw[i]=baseYaw;this.joining[i]=1;
        }else{
          this.x[i]=tx;this.z[i]=tz;this.size[i]=Math.max(.035,baseScale*.65);this.fade[i]=.55;this.yaw[i]=baseYaw;
        }
      }
      this.fade[i]=Math.min(1,this.fade[i]+grow);
      if(blue&&this.joining[i]){
        this.joinAge[i]+=dt;
        // Even when a slow frame skips the logical boundary, the transferred
        // pose must move through the visible portal before spreading.
        if(this.z[i]>worldZ(POS.arrival+.013)){
          tx=clamp(this.x[i],-halfWidth(POS.shared)*.70,halfWidth(POS.shared)*.70);
          tz=worldZ(POS.arrival-.012);
        }
        // Preserve the recognizable travelling sprite until it has had
        // time to march into the field. Release gradually, not at the
        // shared-gate coordinate. The route also works if the enemy front
        // has already advanced into the deck.
        if(this.joinAge[i]>Math.max(.86,.26+Math.max(0,POS.arrival-engine.front)*4.5)&&
          (this.z[i]<=worldZ(POS.shared-.014)||engine.front>=POS.arrival))this.joining[i]=0;
      }
      const dx=tx-this.x[i],dz=tz-this.z[i],dist=Math.sqrt(dx*dx+dz*dz);
      const step=Math.min(response,(blue?12:8)*dt/Math.max(.001,dist));
      this.x[i]+=dx*step;this.z[i]+=dz*step;
      const heading=baseYaw+(blue?-1:1)*clamp(dx/Math.max(.7,Math.abs(dz)), -.68,.68);
      this.yaw[i]+=(heading-this.yaw[i])*turn;this.gait[i]=.54+Math.min(.46,dist*.17);
      this.phase[i]=(this.phase[i]+cycleStep*(.65+this.gait[i]*.66))%(Math.PI*2);
      this.depthScale[i]=perspectiveCompensation(this.z[i]/34+.5);
      const targetSize=baseScale*this.variation[i]*this.depthScale[i];
      this.size[i]=lerp(this.size[i],targetSize,this.joining[i]?joinSizeEase:sizeEase);
    }
    // Counts are exact at each frame; removed markers no longer count as
    // soldiers. Selection and existing positions do not jump or reflow.
    this.count=wants;this.upper=wants;
  }
  fill(instances,scale=.60,joiningBatch=null){
    for(let i=0;i<this.count;i++){
      const size=this.size[i]||scale*this.variation[i]*this.depthScale[i];
      const batch=joiningBatch&&this.joining[i]?joiningBatch:instances;
      batch.add(this.x[i],this.z[i],size,this.yaw[i],this.phase[i],this.gait[i],.97+this.variation[i]*.03,0);
    }
  }
}
