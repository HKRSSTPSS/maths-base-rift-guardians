// Compact WebGL 2 toolkit: procedural geometry, hardware instancing, and soft light.
// No external network requests or per-character scene-graph objects.
export const TAU = Math.PI * 2;
export const rgb = hex => {
  if (Array.isArray(hex)) return hex;
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
export const tint = (c, f) => rgb(c).map(v => Math.min(1, Math.max(0,v*f)));
export const blend = (a,b,t) => rgb(a).map((v,i)=>v+(rgb(b)[i]-v)*t);
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const add = (a,b) => a.map((v,i)=>v+b[i]);
const mul = (a,b) => a.map(v=>v*b);
const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const normal = a => { const n=Math.hypot(...a)||1;return mul(a,1/n); };

export function perspective(fov, aspect, near=.2, far=140) {
  const f=1/Math.tan(fov/2), n=1/(near-far);
  return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*n,-1, 0,0,2*far*near*n,0]);
}
export function lookAt(eye,target) {
  const z=normal(sub(eye,target)),x=normal(cross([0,1,0],z)),y=cross(z,x);
  return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
}
export function multiplyMat(a,b) {
  const m=new Float32Array(16);
  for(let col=0;col<4;col++)for(let row=0;row<4;row++){let n=0;for(let k=0;k<4;k++)n+=a[k*4+row]*b[col*4+k];m[col*4+row]=n;}
  return m;
}
export function project(m,x,y,z,w,h) {
  const cw=m[3]*x+m[7]*y+m[11]*z+m[15];
  return {x:(.5+(m[0]*x+m[4]*y+m[8]*z+m[12])/(2*cw))*w,y:(.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/(2*cw))*h,depth:cw};
}

export class Geometry {
  constructor(){this.data=[];}
  triangle(a,b,c,color,bone=[0,0,0],norm=null){
    const n=norm||normal(cross(sub(b,a),sub(c,a))),co=rgb(color);
    for(const p of [a,b,c])this.data.push(p[0],p[1],p[2],n[0],n[1],n[2],co[0],co[1],co[2],bone[0],bone[1],bone[2]);
  }
  quad(a,b,c,d,color,bone=[0,0,0],norm=null){this.triangle(a,b,c,color,bone,norm);this.triangle(a,c,d,color,bone,norm);}
  box(center,size,color,bone=[0,0,0],rx=0,ry=0){
    const [dx,dy,dz]=size.map(x=>x/2),cs=Math.cos(rx),sn=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry);
    const vertices=[[-dx,-dy,-dz],[dx,-dy,-dz],[dx,dy,-dz],[-dx,dy,-dz],[-dx,-dy,dz],[dx,-dy,dz],[dx,dy,dz],[-dx,dy,dz]].map(p=>{
      const q=[p[0],p[1]*cs-p[2]*sn,p[1]*sn+p[2]*cs];return [center[0]+q[0]*cy+q[2]*sy,center[1]+q[1],center[2]-q[0]*sy+q[2]*cy];
    });
    for(const f of [[1,0,3,2],[4,5,6,7],[0,4,7,3],[5,1,2,6],[3,7,6,2],[0,1,5,4]])this.quad(...f.map(i=>vertices[i]),color,bone);
  }
  beveledBox(center,size,color,bone=[0,0,0],bevel=.032){
    const [dx,dy,dz]=size.map(v=>v/2),b=Math.min(bevel,dx*.45,dy*.48,dz*.45),[cx,cy,cz]=center;
    const ring=(y,x,z,corner)=>[[-x+corner,-z],[x-corner,-z],[x,-z+corner],[x,z-corner],[x-corner,z],[-x+corner,z],[-x,z-corner],[-x,-z+corner]].map(p=>[cx+p[0],cy+y,cz+p[1]]);
    const rings=[ring(-dy,dx-b*.58,dz-b*.58,b*.55),ring(-dy+b,dx,dz,b),ring(dy-b,dx,dz,b),ring(dy,dx-b*.58,dz-b*.58,b*.55)];
    for(let j=0;j<3;j++)for(let i=0;i<8;i++){const k=(i+1)%8;this.quad(rings[j][k],rings[j][i],rings[j+1][i],rings[j+1][k],color,bone);}
    for(let i=0;i<8;i++){const k=(i+1)%8;this.triangle([cx,cy-dy,cz],rings[0][i],rings[0][k],color,bone,[0,-1,0]);this.triangle([cx,cy+dy,cz],rings[3][k],rings[3][i],color,bone,[0,1,0]);}
  }
  ellipsoid(center,radii,color,bone=[0,0,0],slices=7,stacks=4,start=0,end=Math.PI){
    const point=(theta,phi)=>[center[0]+radii[0]*Math.sin(theta)*Math.cos(phi),center[1]+radii[1]*Math.cos(theta),center[2]+radii[2]*Math.sin(theta)*Math.sin(phi)];
    const outward=(...points)=>normal(points.reduce((out,p)=>out.map((n,i)=>n+(p[i]-center[i])/(radii[i]*radii[i])),[0,0,0]));
    for(let i=0;i<stacks;i++)for(let j=0;j<slices;j++){
      const t0=start+(end-start)*i/stacks,t1=start+(end-start)*(i+1)/stacks,p0=TAU*j/slices,p1=TAU*(j+1)/slices;
      const a=point(t0,p0),b=point(t0,p1),c=point(t1,p1),d=point(t1,p0);
      if(t0>.0001)this.triangle(a,b,c,color,bone,outward(a,b,c));
      if(t1<Math.PI-.0001)this.triangle(a,c,d,color,bone,outward(a,c,d));
    }
  }
  cylinder(a,b,r1,r2,sides,color,bone=[0,0,0]){
    const axis=normal(sub(b,a)),u=normal(cross(axis,Math.abs(axis[1])>.91?[1,0,0]:[0,1,0])),v=cross(axis,u);
    for(let i=0;i<sides;i++){
      const f=TAU*i/sides,g=TAU*(i+1)/sides,rr=ang=>add(mul(u,Math.cos(ang)),mul(v,Math.sin(ang)));
      const n0=rr(f),n1=rr(g),p=add(a,mul(n0,r1)),q=add(a,mul(n1,r1)),r=add(b,mul(n1,r2)),s=add(b,mul(n0,r2));
      this.quad(p,q,r,s,color,bone,normal(add(n0,n1)));
      if(r1>.0001)this.triangle(a,q,p,color,bone,mul(axis,-1));if(r2>.0001)this.triangle(b,s,r,color,bone,axis);
    }
  }
  diamond(center,rx,ry,rz,color){
    const [x,y,z]=center,top=[x,y+ry,z],bottom=[x,y-ry,z],ring=[[x+rx,y,z],[x,y,z+rz],[x-rx,y,z],[x,y,z-rz]];
    for(let i=0;i<4;i++){let a=ring[i],b=ring[(i+1)%4];this.triangle(top,b,a,tint(color,1.02-i*.065));this.triangle(bottom,a,b,tint(color,.78+i*.035));}
  }
  array(){return new Float32Array(this.data);}
}

export class Instances {
  constructor(capacity){this.capacity=capacity;this.data=new Float32Array(capacity*8);this.count=0;}
  clear(){this.count=0;}
  add(x,z,scale=1,yaw=0,phase=0,gait=0,shade=1,lift=0){
    if(this.count>=this.capacity||scale<=.007)return false;const i=this.count++*8;const a=this.data;
    a[i]=x;a[i+1]=z;a[i+2]=scale;a[i+3]=yaw;a[i+4]=phase;a[i+5]=gait;a[i+6]=shade;a[i+7]=lift;return true;
  }
  append(other){const n=Math.min(other.count,this.capacity-this.count);if(n>0){this.data.set(other.data.subarray(0,n*8),this.count*8);this.count+=n;}}
}

const modelVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec3 aBone;
layout(location=4) in vec4 aInstance;
layout(location=5) in vec4 aMotion;
uniform mat4 uVP;
uniform float uTime;
uniform vec3 uTint;
out vec3 vNormal;
out vec3 vColor;
out float vGround;
void main(){
  vec3 p=aPosition,n=aNormal;
  float stepCycle=sin(uTime*(7.8+0.6*sin(aMotion.x))+aMotion.x);
  if(aBone.x>0.5){
    float signValue=(aBone.x<1.5||(aBone.x>3.5&&aBone.x<4.5))?1.0:-1.0;
    float angle=stepCycle*aMotion.y*signValue*(aBone.x<2.5?0.56:0.40);
    float c=cos(angle),s=sin(angle);
    vec2 v=p.yz-aBone.yz;
    p.yz=vec2(c*v.x-s*v.y,s*v.x+c*v.y)+aBone.yz;
    n.yz=vec2(c*n.y-s*n.z,s*n.y+c*n.z);
  }
  p.y+=abs(stepCycle)*0.026*aMotion.y;
  float c=cos(aInstance.w),s=sin(aInstance.w);
  vec3 w=vec3((c*p.x+s*p.z)*aInstance.z+aInstance.x,p.y*aInstance.z+aMotion.w,(-s*p.x+c*p.z)*aInstance.z+aInstance.y);
  vNormal=normalize(vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z));
  vColor=aColor*aMotion.z*uTint;
  vGround=w.y;
  gl_Position=uVP*vec4(w,1.0);
}`;
const modelFragment=`#version 300 es
precision mediump float;
in vec3 vNormal;
in vec3 vColor;
in float vGround;
uniform float uFlash;
out vec4 frag;
void main(){
  vec3 n=normalize(vNormal);
  float sun=max(0.0,dot(n,normalize(vec3(-0.45,0.84,0.45))));
  float sky=max(0.0,n.y);
  float rim=max(0.0,dot(n,normalize(vec3(0.65,0.42,-0.78))));
  vec3 col=vColor*(0.67+0.46*sun+0.07*sky)+vec3(0.075,0.09,0.11)*rim;
  col=mix(col,min(vec3(1.0),col*0.68+vec3(0.46,0.60,0.69)),uFlash*0.7);
  frag=vec4(clamp(col,0.0,1.0),1.0);
}`;
const shadowVertex=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=4) in vec4 aInstance;
uniform mat4 uVP;
out vec2 vUV;
void main(){
  float s=aInstance.z;
  vec3 p=vec3(aInstance.x+(aCorner.x*0.38+0.14)*s,0.022,aInstance.y+(aCorner.y*0.28-0.09)*s);
  vUV=aCorner;
  gl_Position=uVP*vec4(p,1.0);
}`;
const shadowFragment=`#version 300 es
precision mediump float;
in vec2 vUV;
out vec4 frag;
void main(){float r=dot(vUV,vUV);if(r>=1.0)discard;frag=vec4(0.06,0.075,0.12,0.31*(1.0-r)*(1.0-r));}`;

// World-anchored, animated atlas quads. Six vertices per familiar instead
// of hundreds of mesh triangles make tens of thousands of units practical.
const swarmVertex=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=4) in vec4 aInstance;
layout(location=5) in vec4 aMotion;
uniform mat4 uVP;
uniform vec2 uViewport;
uniform float uFocal;
uniform float uHorizontal;
uniform float uTime;
uniform float uPixelRatio;
out vec2 vUV;
flat out vec2 vFrame;
flat out float vMicro;
flat out float vPulse;
flat out float vOpacity;
void main(){
  vec4 p=uVP*vec4(aInstance.x,aMotion.w,aInstance.y,1.0);
  float s=aInstance.z*uViewport.y*uFocal/(2.0*max(p.w,0.01)*106.0);
  float fullWidth=96.0*s*uHorizontal;
  vUV=aCorner;
  float direction=mod(floor(aInstance.w/6.2831853*8.0+0.5)+8.0,8.0);
  float phase=fract(aMotion.x/6.2831853);
  vFrame=vec2(direction,floor(phase*16.0));
  vPulse=0.5+0.5*sin(uTime*5.7+aMotion.x);
  vMicro=fullWidth<10.3*uPixelRatio?1.0:0.0;
  vOpacity=clamp(aMotion.z/.90,0.0,1.0);
  vec2 offset;
  if(vMicro>0.5){
    float diameter=max(1.8,fullWidth*0.68);
    offset=vec2((aCorner.x-0.5)*diameter,(0.64-aCorner.y)*diameter)+vec2(0.0,vPulse*diameter*0.11);
  }else{
    offset=vec2((aCorner.x-0.5)*fullWidth,(82.0-aCorner.y*112.0)*s);
  }
  gl_Position=p+vec4(offset*2.0/uViewport*p.w,0.0,0.0);
}`;
const swarmFragment=`#version 300 es
precision mediump float;
in vec2 vUV;
flat in vec2 vFrame;
flat in float vMicro;
flat in float vPulse;
flat in float vOpacity;
uniform sampler2D uAtlas;
uniform float uReady;
uniform vec3 uColor;
out vec4 frag;
void main(){
  if(vOpacity<0.02)discard;
  if(vMicro>0.5||uReady<0.5){
    vec2 d=abs(vUV-0.5);
    float edge=max(d.x*0.77+d.y,d.x+d.y*0.77);
    float alpha=1.0-smoothstep(0.40,0.53,edge);
    if(alpha<0.08)discard;
    float glint=max(0.0,1.0-length(vUV-vec2(0.35,0.30))*2.15);
    vec3 color=mix(uColor*0.74,min(vec3(1.0),uColor*1.38+vec3(0.15)),glint*0.72+vPulse*0.13);
    frag=vec4(color,alpha*vOpacity);
  }else{
    vec2 uv=(vFrame+clamp(vUV,vec2(0.021),vec2(0.979)))/vec2(8.0,16.0);
    vec4 color=texture(uAtlas,uv);
    if(color.a<0.075)discard;
    frag=vec4(color.rgb,color.a*vOpacity);
  }
}`;

function shader(gl,type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(s);gl.deleteShader(s);throw new Error(error);}return s;}
function program(gl,vs,fs,uniforms){const p=gl.createProgram(),a=shader(gl,gl.VERTEX_SHADER,vs),b=shader(gl,gl.FRAGMENT_SHADER,fs);gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);gl.deleteShader(a);gl.deleteShader(b);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));const loc={};for(const u of uniforms)loc[u]=gl.getUniformLocation(p,u);return{p,loc};}

export class GpuScene {
  constructor(gl,spriteCapacity=42000){
    this.gl=gl;this.main=program(gl,modelVertex,modelFragment,['uVP','uTime','uTint','uFlash']);this.shadowProgram=program(gl,shadowVertex,shadowFragment,['uVP']);
    this.swarmProgram=program(gl,swarmVertex,swarmFragment,['uVP','uViewport','uFocal','uHorizontal','uTime','uAtlas','uReady','uColor','uPixelRatio']);
    this.identity=new Instances(1);this.identity.add(0,0);
    this.shadowVAO=gl.createVertexArray();this.shadowVertices=gl.createBuffer();this.shadowInstances=gl.createBuffer();
    gl.bindVertexArray(this.shadowVAO);gl.bindBuffer(gl.ARRAY_BUFFER,this.shadowVertices);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,1,1, -1,-1,1,1,-1,1]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,8,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.shadowInstances);gl.bufferData(gl.ARRAY_BUFFER,10000*8*4,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(4);gl.vertexAttribPointer(4,4,gl.FLOAT,false,32,0);gl.vertexAttribDivisor(4,1);gl.bindVertexArray(null);
    this.spriteCapacity=spriteCapacity;this.spriteVAO=gl.createVertexArray();this.spriteVertices=gl.createBuffer();this.spriteInstances=gl.createBuffer();
    gl.bindVertexArray(this.spriteVAO);gl.bindBuffer(gl.ARRAY_BUFFER,this.spriteVertices);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,1,1,0,0,1,1,0,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,8,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.spriteInstances);gl.bufferData(gl.ARRAY_BUFFER,spriteCapacity*32,gl.DYNAMIC_DRAW);
    for(let i=4;i<6;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-4)*16);gl.vertexAttribDivisor(i,1);}
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
  }
  mesh(geometry,capacity=1){
    const gl=this.gl,vao=gl.createVertexArray(),verts=gl.createBuffer(),instances=gl.createBuffer(),array=geometry.array();
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,verts);gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW);
    for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,48,i*12);}
    gl.bindBuffer(gl.ARRAY_BUFFER,instances);gl.bufferData(gl.ARRAY_BUFFER,capacity*8*4,gl.DYNAMIC_DRAW);
    for(let i=4;i<6;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-4)*16);gl.vertexAttribDivisor(i,1);}
    gl.bindVertexArray(null);return {vao,verts,instances,vertices:array.length/12,capacity};
  }
  remove(m){if(!m)return;const gl=this.gl;gl.deleteVertexArray(m.vao);gl.deleteBuffer(m.verts);gl.deleteBuffer(m.instances);}
  atlas(url){
    const gl=this.gl,texture=gl.createTexture(),asset={texture,ready:false};
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,0]));
    const image=new Image();image.decoding='async';
    image.onload=()=>{if(gl.isContextLost())return;gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);asset.ready=true;};
    image.src=url;return asset;
  }
  begin(vp,time,width,height){const gl=this.gl;this.vp=vp;this.time=time;this.width=width;this.height=height;gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);}
  sprites(list,atlas,horizontal=1,color=[.12,.60,1],overlay=false,pixelRatio=1){
    if(!list.count)return;
    const gl=this.gl,p=this.swarmProgram,n=Math.min(list.count,this.spriteCapacity);
    gl.useProgram(p.p);gl.uniformMatrix4fv(p.loc.uVP,false,this.vp);gl.uniform2f(p.loc.uViewport,this.width,this.height);gl.uniform1f(p.loc.uFocal,1/Math.tan(37*Math.PI/360));
    gl.uniform1f(p.loc.uHorizontal,horizontal);gl.uniform1f(p.loc.uTime,this.time);gl.uniform3f(p.loc.uColor,color[0],color[1],color[2]);gl.uniform1f(p.loc.uReady,atlas.ready?1:0);gl.uniform1f(p.loc.uPixelRatio,pixelRatio);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,atlas.texture);gl.uniform1i(p.loc.uAtlas,0);
    gl.bindVertexArray(this.spriteVAO);gl.bindBuffer(gl.ARRAY_BUFFER,this.spriteInstances);gl.bufferSubData(gl.ARRAY_BUFFER,0,list.data.subarray(0,n*8));
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(!overlay);
    if(overlay)gl.disable(gl.DEPTH_TEST);
    gl.drawArraysInstanced(gl.TRIANGLES,0,6,n);
    if(overlay){gl.enable(gl.DEPTH_TEST);gl.depthMask(true);}
    gl.disable(gl.BLEND);gl.bindVertexArray(null);
  }
  draw(mesh,list=this.identity,flash=0,mult=[1,1,1]){
    if(!mesh||!list.count)return;const gl=this.gl,p=this.main,n=Math.min(mesh.capacity,list.count);gl.useProgram(p.p);gl.uniformMatrix4fv(p.loc.uVP,false,this.vp);gl.uniform1f(p.loc.uTime,this.time);gl.uniform1f(p.loc.uFlash,flash);gl.uniform3f(p.loc.uTint,mult[0],mult[1],mult[2]);
    gl.bindVertexArray(mesh.vao);gl.bindBuffer(gl.ARRAY_BUFFER,mesh.instances);gl.bufferSubData(gl.ARRAY_BUFFER,0,list.data.subarray(0,n*8));gl.drawArraysInstanced(gl.TRIANGLES,0,mesh.vertices,n);gl.bindVertexArray(null);
  }
  shadows(list){
    if(!list.count)return;const gl=this.gl,p=this.shadowProgram;gl.useProgram(p.p);gl.uniformMatrix4fv(p.loc.uVP,false,this.vp);gl.bindVertexArray(this.shadowVAO);gl.bindBuffer(gl.ARRAY_BUFFER,this.shadowInstances);gl.bufferSubData(gl.ARRAY_BUFFER,0,list.data.subarray(0,list.count*8));gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.drawArraysInstanced(gl.TRIANGLES,0,6,list.count);gl.depthMask(true);gl.disable(gl.BLEND);gl.bindVertexArray(null);
  }
}
