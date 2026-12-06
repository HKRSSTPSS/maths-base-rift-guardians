import { Geometry, blend, tint, TAU } from './mini3d.js?v=5.0.0';
import { BOARD_START, BOARD_END, halfWidth, worldX, worldZ, lerp, seedRandom } from './crowd-motion.js?v=5.0.0';
import { POS, LANE_X } from './engine.js?v=5.0.0';

const palettes={
  foundation:['#ddbc8a','#bd9b69','#f4e4c7','#a47b59','#fff0c3','#b48550'],
  timing:['#a2bad7','#7997b9','#e1effe','#597aab','#f2dc9d','#71a1da'],
  arithmetic:['#b6d4c3','#8cbdad','#ecf5dd','#72978a','#ffe9af','#67bea5'],
  powers:['#b1a0d7','#8971bd','#e0cff8','#7460a6','#dac0ff','#9e79d2'],
  roots:['#c6e3eb','#98c2d2','#edfbff','#6fa2b6','#e2fcff','#82c6dc'],
  logarithms:['#9caad9','#7886bd','#d8e1f7','#5a6b9f','#ebd7ff','#8c9bd9'],
  factorials:['#e6c486','#c5a367','#fff0c0','#b18d4d','#ffebaa','#d9a842'],
  finale:['#c2c7e2','#9aa8d3','#e8f0ff','#788ab8','#ffe794','#b3acec']
};
const palette=w=>palettes[w.id]||palettes.foundation;
const ground=(x,y,height=0)=>[worldX(x,y),height,worldZ(y)];

export function terrainGeometry(world){
  const g=new Geometry(),[floor,seam,wall,side,rim,track]=palette(world);
  // One continuous, thick floating platform. Its hourglass profile is close to the reference arena.
  const segments=100;
  for(let k=0;k<segments;k++){
    const y0=lerp(BOARD_START,BOARD_END,k/segments),y1=lerp(BOARD_START,BOARD_END,(k+1)/segments);
    const z0=worldZ(y0),z1=worldZ(y1),w0=halfWidth(y0),w1=halfWidth(y1);
    g.quad([-w0,0,z0],[w0,0,z0],[w1,0,z1],[-w1,0,z1],blend(floor,seam,.11),[0,0,0],[0,1,0]);
    for(const s of [-1,1]){
      const a=s*w0,b=s*w1,oa=s*(w0+.17),ob=s*(w1+.17),ia=s*(w0-.14),ib=s*(w1-.14);
      // Pale top edge, sculpted vertical cliff and shadowed foundation.
      const cf=.93+.10*seedRandom(k*3.3+s);
      g.quad([a,0,z0],[a,-.88,z0],[b,-.88,z1],[b,0,z1],tint(wall,cf),[0,0,0],[s,.08,0]);
      g.quad([a,-.88,z0],[s*(w0-.23),-1.25,z0],[s*(w1-.23),-1.25,z1],[b,-.88,z1],tint(side,.83),[0,0,0],[s,-.45,0]);
      g.quad([ia,.21,z0],[oa,.21,z0],[ob,.21,z1],[ib,.21,z1],rim,[0,0,0],[0,1,0]);
      g.quad([ia,0,z0],[ia,.21,z0],[ib,.21,z1],[ib,0,z1],tint(wall,.85),[0,0,0],[-s,0,0]);
      g.quad([oa,.21,z0],[oa,-.12,z0],[ob,-.12,z1],[ob,.21,z1],wall,[0,0,0],[s,0,0]);
    }
  }
  // Inlaid stone panels and delicate geometric tracery give the gathering
  // areas depth without reducing contrast against small animated familiars.
  const joint=blend(floor,seam,.35),inlay=blend(floor,track,.20);
  for(let y=.082;y<.945;y+=.064){
    const y0=y-.0017,y1=y+.0017;
    g.quad(ground(-.972,y0,.008),ground(.972,y0,.008),ground(.972,y1,.008),ground(-.972,y1,.008),joint,[0,0,0],[0,1,0]);
  }
  for(let i=0;i<13;i++){
    const y0=.074+i*.064,y1=Math.min(.938,y0+.064);
    for(const u of (i%2?[-.72,-.24,.24,.72]:[-.48,0,.48])){
      g.quad(ground(u-.0027,y0,.009),ground(u+.0027,y0,.009),ground(u+.0027,y1,.009),ground(u-.0027,y1,.009),joint,[0,0,0],[0,1,0]);
    }
  }
  for(const radius of [2.65,5.2]){
    for(let k=0;k<48;k++){
      const a=k*TAU/48,b=(k+1)*TAU/48,z=worldZ(.26),th=.035;
      g.quad([(radius-th)*Math.cos(a),.014,z+(radius-th)*Math.sin(a)],[(radius+th)*Math.cos(a),.014,z+(radius+th)*Math.sin(a)],[(radius+th)*Math.cos(b),.014,z+(radius+th)*Math.sin(b)],[(radius-th)*Math.cos(b),.014,z+(radius-th)*Math.sin(b)],inlay,[0,0,0],[0,1,0]);
    }
  }
  for(const y of [BOARD_START,BOARD_END]){
    const z=worldZ(y),h=halfWidth(y),s=y===BOARD_START?-1:1;
    g.quad([-h,0,z],[-h,-.88,z],[h,-.88,z],[h,0,z],wall,[0,0,0],[0,0,s]);
    g.box([0,.10,z],[h*2+.08,.20,.24],rim);
    g.quad([-h,-.88,z],[-h+.15,-1.25,z],[h-.15,-1.25,z],[h,-.88,z],side,[0,0,0],[0,-.45,s]);
  }
  // Continuous matte sandstone/light stone, so the moving crowds stand out.
  // Low, raised lane dividers and a dark recessed slider rail, like the filmed game.
  for(const u of [-.331,.331]){
    for(let i=0;i<17;i++){
      const a=lerp(.605,.814,i/17),b=lerp(.605,.814,(i+1)/17),p=ground(u,a,.13),q=ground(u,b,.13);
      g.cylinder(p,q,.10,.10,5,tint(side,.70));g.cylinder([p[0],.19,p[2]],[q[0],.19,q[2]],.045,.045,5,tint(rim,.83));
    }
    for(const y of [.62,.81]){const x=worldX(u,y),z=worldZ(y);g.box([x,.16,z],[.31,.32,.31],tint(side,.77));g.box([x,.32,z],[.34,.08,.34],rim);}
  }
  const h=halfWidth(POS.core);
  g.box([0,.035,worldZ(.938)],[h*1.82,.07,.43],tint(side,.59));
  g.box([0,.10,worldZ(.938)-.14],[h*1.82,.10,.045],rim);
  g.box([0,.10,worldZ(.938)+.14],[h*1.82,.10,.045],rim);
  for(let i=-8;i<=8;i++)g.box([i*h*.105,.067,worldZ(.938)],[.065,.025,.30],tint(track,.74));
  // Small stone plinths and crystals add dimensional context while keeping the playing surface clear.
  for(const y of [.108,.23,.365,.438,.574,.68,.82,.91])for(const s of [-1,1]){
    const x=s*(halfWidth(y)+.20),z=worldZ(y),w=y<.55?.34:.43;
    g.box([x,.16,z],[w,.32,w],tint(side,.89));g.box([x,.35,z],[w*1.1,.12,w*1.1],rim);
    if(y===.108||y===.438||y===.91)g.diamond([x,.65,z],w*.30,.27,w*.30,world.colors.accent);
  }
  return g;
}

export function routeGeometry(world,lane){
  const g=new Geometry(),u=LANE_X[lane],track=palette(world)[5];
  for(let k=0;k<35;k++){
    const y0=lerp(.902,POS.shared,k/35),y1=lerp(.902,POS.shared,(k+1)/35);
    function center(y){const t=y>=POS.gate?1:Math.max(0,(y-POS.shared)/(POS.gate-POS.shared));return worldX(u*t,y);}
    const a=center(y0),b=center(y1),z0=worldZ(y0),z1=worldZ(y1),w=.055;
    g.quad([a-w,.031,z0],[a+w,.031,z0],[b+w,.031,z1],[b-w,.031,z1],blend(track,'#b3f4ff',.58),[0,0,0],[0,1,0]);
  }
  // Footprint markers show travel direction on the launch track without dominating the scene.
  for(const y of [.875,.85,.825,.80]){
    const x=worldX(u,y),z=worldZ(y),co=blend(track,'#a9f0ff',.45);
    g.triangle([x-.17,.034,z+.15],[x+.17,.034,z+.15],[x,.034,z-.13],co,[0,0,0],[0,1,0]);
  }
  return g;
}

export function gateDetails(index){
  const shared=index<0,y=shared?POS.shared:POS.gate,u=shared?0:LANE_X[index],x=worldX(u,y),z=worldZ(y),span=halfWidth(y)*(shared?.91:.292);
  return {index,shared,x,z,span,y,top:shared?2.03:1.87,pitch:-.54,signY:shared?1.67:1.53,signZ:z+.14,signWidth:span*2+.05};
}
export function gateGeometry(index,world){
  const d=gateDetails(index),strong=index<0||index===1;
  const color=strong?'#7253dc':'#177fcf',highlight=strong?'#d3bbff':'#83e4ff',dark=strong?'#42308e':'#164b88',metal='#bd9a64';
  const base=new Geometry(),banner=new Geometry(),broken=new Geometry();
  const {x,z,span,top,signY,pitch,signZ,signWidth}=d;
  for(const s of [-1,1]){
    const p=x+s*span;
    base.box([p,.105,z],[.48,.21,.48],'#826746');base.box([p,.26,z],[.33,.14,.33],'#e9d4a2');
    base.cylinder([p,.29,z],[p,top+.16,z],.12,.095,8,metal);
    base.cylinder([p,.36,z],[p,.52,z],.145,.12,8,'#e4c78a');
    base.cylinder([p,top-.05,z],[p,top+.18,z],.13,.12,7,highlight);
    base.box([p,top+.17,z],[.24,.12,.24],'#ecca88');
    base.diamond([p,top+.33,z],.108,.17,.108,highlight);
    broken.box([p,.10,z],[.43,.20,.43],'#6d7384');broken.cylinder([p,.22,z],[p,.51,z],.095,.07,6,'#87909e');
  }
  const h=d.shared?1.10:.96,w=signWidth;
  const panel=(vertical,forward)=>[x,signY+vertical*Math.cos(pitch)-forward*Math.sin(pitch),signZ+vertical*Math.sin(pitch)+forward*Math.cos(pitch)];
  banner.box(panel(0,0),[w+.09,h+.07,.19],'#997644',[0,0,0],pitch);
  banner.box(panel(0,.036),[w+.025,h,.12],dark,[0,0,0],pitch);
  banner.box(panel(0,.10),[w-.14,h-.12,.055],color,[0,0,0],pitch);
  banner.box(panel(h*.39,.146),[w-.16,.055,.032],highlight,[0,0,0],pitch);
  banner.box(panel(-h*.40,.146),[w-.16,.047,.032],dark,[0,0,0],pitch);
  for(const s of [-1,1]){
    const c=panel(0,.14);c[0]=x+s*(w/2-.09);banner.box(c,[.075,h*.82,.04],highlight,[0,0,0],pitch);
  }
  // Shards remain visibly broken when the red crowd has overrun a gate.
  for(let i=0;i<5;i++){
    const xx=x+lerp(-span*.87,span*.87,(i+.5)/5),zz=z+.19+(seedRandom(i+index*9)-.5)*.47;
    broken.box([xx,.13,zz],[w*.15,.19,.36],i%2?dark:color,[0,0,0],.14,seedRandom(i*4.29)*.7-.35);
  }
  return {base,banner,broken,description:d};
}
export function ropePosts(index){
  const g=new Geometry(),x=worldX(LANE_X[index],POS.rope),z=worldZ(POS.rope),span=halfWidth(POS.rope)*.279;
  for(const s of [-1,1]){
    const p=x+span*s;g.box([p,.12,z],[.36,.24,.36],'#5d6474');g.cylinder([p,.22,z],[p,.75,z],.10,.086,7,'#8996a8');g.box([p,.76,z],[.24,.10,.24],'#c6a270');
  }
  return g;
}
export function ropeSegment(){
  const g=new Geometry();g.cylinder([-.108,0,0],[.108,0,0],.075,.075,7,'#8c552c');
  g.cylinder([-.074,0,0],[-.035,0,0],.081,.081,7,'#b98040');g.cylinder([.04,0,0],[.079,0,0],.081,.081,7,'#c79554');return g;
}

// Original chibi crystal familiars, matching the game's illustrated cast.
// The same model drives both GPU-assisted running and the baked 3D atlas.
function familiar(detail, red) {
  const g=new Geometry(),c=red?{
    body:'#ce345e',head:'#f04469',deep:'#8d234b',face:'#972047',light:'#ff9c94',gem:'#ffdb8f',foot:'#972846'
  }:{
    body:'#146ac7',head:'#2c9df5',deep:'#184887',face:'#1b609d',light:'#84e9ff',gem:'#c8ffff',foot:'#214d80'
  };
  const ll=[1,.245,.015],rr=[2,.245,.015],la=[3,.435,.006],ra=[4,.435,.006];
  const globe=(center,radii,color,bone=[0,0,0],s=8,k=4)=>g.ellipsoid(center,radii,color,bone,detail?s:Math.min(s,6),detail?k:Math.min(k,3));
  // A rounded jacket-shaped body, large head, stubby moving legs and flippers.
  globe([0,.32,.005],[.178,.177,.158],c.body,[0,0,0],10,5);
  for(const [s,leg,arm] of [[-1,ll,la],[1,rr,ra]]){
    globe([s*.086,.154,.017],[.074,.119,.080],c.deep,leg,6,3);
    globe([s*.086,.065,-.031],[.101,.066,.125],c.foot,leg,8,3);
    globe([s*.187,.32,.003],[.073,.128,.083],c.body,arm,8,4);
    if(detail)globe([s*.192,.239,-.014],[.071,.052,.075],c.light,arm,7,3);
  }
  globe([0,.59,.006],[.247,.231,.225],c.head,[0,0,0],detail?16:8,detail?7:4);
  if(detail){
    globe([0,.571,-.169],[.198,.151,.080],c.face,[0,0,0],12,5);
    // Large, expressive luminous eyes and secondary glossy reflections.
    for(const s of [-1,1]){
      globe([s*.091,.596,-.227],[.052,.062,.025],c.deep,[0,0,0],9,4);
      globe([s*.092,.603,-.250],[.036,.042,.013],c.gem,[0,0,0],8,4);
      globe([s*.102,.620,-.264],[.013,.015,.007],'#ffffff',[0,0,0],5,3);
      g.box([s*.138,.518,-.211],[.044,.017,.012],red?'#ff9794':'#85dfff');
    }
    g.box([0,.52,-.242],[.044,.013,.012],c.light);
    // School-team colours and a faceted energy emblem.
    g.box([0,.327,-.159],[.075,.108,.023],red?'#742749':'#eaf8ff');
    g.diamond([0,.369,-.173],.052,.073,.028,c.gem);
    g.box([0,.305,.153],[.196,.037,.022],c.light);
    g.diamond([0,.379,.165],.058,.073,.029,c.gem);
  } else {
    for(const s of [-1,1])g.box([s*.092,.594,-.212],[.075,.083,.020],c.gem);
    g.diamond([0,.359,.159],.073,.081,.021,c.light);
  }
  // Distinctive faceted crystal ears make the silhouettes recognisable from
  // either direction. The red variants use warm crystal crowns.
  for(const s of [-1,1]){
    const base=[s*.151,.734,.022],tip=[s*.238,red?.898:.956,.011];
    g.cylinder(base,tip,.095,.003,5,c.head);
    g.cylinder([s*.156,.755,-.009],[s*.229,red?.864:.914,-.004],.05,.002,4,c.light);
  }
  if(detail)g.diamond([0,.775,.014],.049,.076,.041,c.gem);
  // Tiny rear fin: follows the body while the four limbs are articulated.
  g.cylinder([0,.249,.137],[0,.368,.243],.064,.006,5,c.light);
  return g;
}
export const guardianModel = (detail=false) => familiar(detail,false);
export const glitchModel = (detail=false) => familiar(detail,true);

export function generatorModel(){
  const g=new Geometry();
  // A miniature travelling summoning cart with a luminous, faceted crystal.
  g.box([0,.27,0],[1.22,.37,1.18],'#775b3f');g.box([0,.46,0],[1.29,.12,1.26],'#e6b766');
  g.box([0,.56,0],[1.00,.16,.98],'#243f64');
  for(const x of [-.59,.59])for(const z of [-.55,.55])g.box([x,.28,z],[.09,.33,.09],'#f2cc7d');
  for(const x of [-.65,.65])for(const z of [-.37,.38]){
    g.cylinder([x-.075,.21,z],[x+.075,.21,z],.238,.238,10,'#253141');
    g.cylinder([x-.097,.21,z],[x+.097,.21,z],.13,.13,8,'#c09861');
    for(let i=0;i<6;i++){const a=TAU*i/6;g.cylinder([x-.105,.21,z],[x-.105,.21+Math.sin(a)*.171,z+Math.cos(a)*.171],.025,.025,4,'#cda775');}
  }
  g.cylinder([0,.59,0],[0,.79,0],.44,.38,8,'#607fad');g.cylinder([0,.76,0],[0,.86,0],.40,.33,8,'#4ce3fa');
  g.diamond([0,1.34,0],.39,.55,.37,'#2cc9ff');g.diamond([0,1.34,0],.25,.38,.24,'#95f4ff');
  g.box([0,.52,-.54],[.58,.13,.07],'#57c6f5');return g;
}
