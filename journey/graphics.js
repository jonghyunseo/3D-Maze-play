import {createFootprints} from './footprints.js';
// All scenery shading, sky layers and explorer geometry are generated locally.
// The same light direction drives sky, diffuse shading and the shadow projection.
const atmosphere = `
uniform vec2 environment;
vec3 regionColor(vec3 dunes,vec3 canyon,vec3 alpine) {
  return dunes+(canyon-dunes)*environment.x+(alpine-dunes)*environment.y;
}
vec3 lightDirection() {
  return normalize(regionColor(vec3(-.53,.48,.70),vec3(.56,.27,.78),vec3(-.46,.76,.39)));
}`;
const sun = 'lightDirection()';
const skyVertex = `#version 300 es
out vec2 plane;
void main() {
  plane=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
  gl_Position=vec4(plane,1.,1.);
}`;

const skyFragment = `#version 300 es
precision highp float;
in vec2 plane;
uniform vec3 forward,right,up;
uniform vec2 lens;
${atmosphere}
out vec4 result;
float ridge(vec2 p) {
  return sin(p.x*4.1+p.y*2.7)*.039+sin(p.x*17.-p.y*9.)*.021
    +abs(sin(p.x*26.+p.y*14.))*.013+sin(p.x*60.+p.y*29.)*.003;
}
vec3 skyGradient(float elevation) {
  // Linear sky stops in normalized view elevation. Each palette belongs to the public map.
  vec3 horizon=regionColor(vec3(.99,.79,.59),vec3(.99,.66,.47),vec3(.86,.91,.95));
  vec3 lower=regionColor(vec3(.94,.76,.62),vec3(.91,.60,.51),vec3(.77,.86,.93));
  vec3 middle=regionColor(vec3(.63,.74,.75),vec3(.73,.52,.58),vec3(.55,.71,.85));
  vec3 upper=regionColor(vec3(.35,.64,.73),vec3(.53,.43,.58),vec3(.35,.52,.71));
  vec3 crown=regionColor(vec3(.21,.45,.61),vec3(.37,.32,.49),vec3(.22,.37,.58));
  float y=clamp(elevation,0.,1.);
  if(y<.11)return mix(horizon,lower,y/.11);
  if(y<.30)return mix(lower,middle,(y-.11)/.19);
  if(y<.56)return mix(middle,upper,(y-.30)/.26);
  return mix(upper,crown,(y-.56)/.44);
}
void main() {
  vec3 ray=normalize(forward+right*plane.x/lens.x+up*plane.y/lens.y);
  vec2 dir=normalize(ray.xz+vec2(.0001));
  float h=ray.y, solar=max(dot(ray,${sun}),0.);
  vec3 c=skyGradient(h);
  c+=vec3(.20,.15,.07)*pow(solar,14.);
  float rim=fwidth(solar)+.00001;
  c=mix(c,vec3(1.,.97,.78),smoothstep(.99943-rim,.99943+rim,solar));
  float farLine=.062+ridge(dir);
  float nearLine=-.012+ridge(dir.yx*1.68)*.69;
  float mesa=smoothstep(-.3,.52,sin(dir.x*12.+dir.y*9.));
  float peak=1.-abs(sin(dir.x*7.9-dir.y*5.8));
  farLine+=environment.x*(.06+.09*mesa)+environment.y*(.12+.19*peak);
  nearLine+=environment.x*(.025+.07*mesa)+environment.y*.07;
  float edge=max(fwidth(h),.0001);
  vec3 farRock=regionColor(vec3(.79,.66,.58),vec3(.68,.45,.43),vec3(.45,.58,.70));
  float cap=smoothstep(.16,.25,h+ridge(dir*1.3));
  farRock=mix(farRock,vec3(.87,.91,.94),cap*environment.y);
  c=mix(c,farRock,1.-smoothstep(farLine-edge,farLine+edge,h));
  c=mix(c,regionColor(vec3(.73,.55,.46),vec3(.55,.33,.34),vec3(.48,.57,.64)),1.-smoothstep(nearLine-edge,nearLine+edge,h));
  result=vec4(c,1.);
}`;

const surfaceVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 tint;
layout(location=3) in float part;
uniform vec3 eye,forward,right,up,player;
uniform vec2 lens;
uniform float heading,phase,pace,clock;
uniform bool explorer,shadowPass;
${atmosphere}
out vec3 pos,norm,color,lightPos;
void main() {
  pos=position; norm=normal; color=tint;
  if(explorer) {
    if(part==1. || part==2.) {
      float swing=sin(phase+(part==1.?0.:3.14159))*pace;
      float weight=clamp((.72-pos.y)/.6,0.,1.);
      pos.z+=swing*.25*weight; pos.y+=max(0.,swing)*.09*weight;
    } else if(part==3.) {
      float hem=clamp((1.45-pos.y)/.75,0.,1.);
      pos.z-=hem*(.035+.065*pace);
      pos.x+=sin(clock*3.4+pos.z*4.)*.028*hem;
    } else if(part==4.) {
      float end=clamp((-pos.z-.17)*1.55,0.,1.);
      pos.x+=end*sin(clock*4.8+pos.z*7.)*.085;
      pos.y+=end*sin(clock*4.+pos.z*6.)*.075;
    }
    pos.y+=.023*pace*abs(cos(phase));
    mat2 spin=mat2(cos(heading),-sin(heading),sin(heading),cos(heading));
    pos.xz=spin*pos.xz; norm.xz=spin*norm.xz; pos+=player;
  }
  vec3 S=${sun}, axis=normalize(cross(S,vec3(0.,1.,0.)));
  vec3 delta=pos-player;
  lightPos=vec3(dot(delta,axis)/46.,dot(delta,cross(axis,S))/46.,dot(delta,-S)/100.);
  if(shadowPass) gl_Position=vec4(lightPos,1.);
  else {
    vec3 rel=pos-eye; float z=dot(rel,forward);
    gl_Position=vec4(dot(rel,right)*lens.x,dot(rel,up)*lens.y,z*1.0001-.12,z);
  }
}`;
const surfaceFragment = `#version 300 es
precision highp float;
in vec3 pos,norm,color,lightPos;
uniform vec3 eye,player,wave;
uniform bool detailed;
uniform int surface;
uniform sampler2D shade;
${atmosphere}
out vec4 result;
float hash(vec2 p) { return fract(sin(dot(p,vec2(27.31,91.73)))*4375.83); }
float fogFactor(float cameraY,float sampleY,float rayLength) {
  // Integrate a density ramp under its ceiling along the camera-to-surface segment.
  vec3 layer=regionColor(vec3(0.,92.,425.),vec3(4.,105.,245.),vec3(20.,158.,265.));
  float nearDistance=dot(vec3(12.,5.,6.),vec3(1.-environment.x-environment.y,environment));
  float lower=min(cameraY,sampleY),upper=max(cameraY,sampleY)+.5;
  float low=min(lower,layer.y),high=min(upper,layer.y);
  float density=(high-low)*(layer.y-.5*(high+low))/((layer.y-layer.x)*(upper-lower));
  float depth=clamp((rayLength*density-nearDistance)/(layer.z-nearDistance),0.,1.);
  return depth*depth;
}
float occlusion(vec3 n) {
  vec3 q=lightPos*.5+.5;
  if(any(greaterThan(abs(lightPos),vec3(.985))))return 0.;
  float bias=.00065+.00065*(1.-max(0.,dot(n,${sun})));
  vec2 texel=1./vec2(textureSize(shade,0));
  float s=0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++)
    s+=step(texture(shade,q.xy+vec2(i,j)*texel).r+bias,q.z);
  return s/9.*(1.-smoothstep(.75,.98,max(abs(lightPos.x),abs(lightPos.y))));
}
void main() {
  vec3 S=${sun},n=normalize(norm),v=normalize(eye-pos),base=color;
  float spec=0.,dist=length(eye-pos);
  if(surface==0) {
    float ribbon=dot(pos.xz,vec2(2.1,5.3))+2.*sin(pos.x*.38+pos.z*.21);
    float closeFade=1.-smoothstep(11.,42.,dist);
    base*=1.+.033*sin(ribbon)*closeFade;
    if(detailed) {
      float fine=dot(pos.xz,vec2(12.,16.))+2.*sin(ribbon*.34);
      float fineFade=1.-smoothstep(.5,2.7,fwidth(fine));
      n=normalize(n+vec3(.047*sin(ribbon),0.,.08*cos(fine)*fineFade)*closeFade);
      float grain=hash(floor(pos.xz*72.));
      float grainFade=1.-smoothstep(.35,1.3,length(fwidth(pos.xz)*72.));
      base*=1.+(grain-.5)*.10*grainFade;
      spec=.14*pow(max(0.,dot(n,normalize(v+S))),17.)
           +.22*step(.978,grain)*grainFade;
    }
  } else if(surface==1 && detailed) {
    float strata=sin(pos.y*15.+sin(pos.x*.61+pos.z*.43)*1.8);
    base*=1.+.045*strata*(1.-smoothstep(.3,2.,fwidth(pos.y*15.)));
  }
  float shadow=detailed?occlusion(n):0.;
  float diffuse=max(0.,dot(n,S))*(1.-shadow*.83);
  vec3 ambient=mix(vec3(.49,.46,.51),vec3(.64,.69,.73),clamp(.5+.5*n.y,0.,1.));
  ambient*=regionColor(vec3(1.),vec3(.99,.83,.90),vec3(.83,.94,1.13));
  vec3 directLight=regionColor(vec3(.62,.49,.32),vec3(.80,.43,.27),vec3(.54,.57,.59));
  vec3 glint=regionColor(vec3(1.,.82,.52),vec3(.96,.62,.45),vec3(.83,.93,1.));
  vec3 c=base*(ambient+directLight*diffuse)+glint*spec*(1.-shadow);
  if(surface==0) {
    float footprint=length((pos.xz-player.xz)*vec2(1.,.84));
    float above=max(player.y-pos.y,0.);
    c*=1.-.23*exp(-4.*footprint*footprint)/(1.+above*above);
    if(wave.z>=0. && wave.z<2.) {
      float r=length(pos.xz-wave.xy);
      c+=vec3(.51,.39,.19)*(1.-smoothstep(.025,.19,abs(r-wave.z*8.)))*(1.-wave.z*.5);
    }
  }
  float mist=fogFactor(eye.y,pos.y,dist);
  vec3 closeFog=regionColor(vec3(.80,.65,.51),vec3(.66,.41,.39),vec3(.66,.77,.84));
  vec3 farFog=regionColor(vec3(.93,.75,.57),vec3(.83,.54,.45),vec3(.80,.88,.94));
  c=mix(c,mix(closeFog,farFog,mist),mist*mix(.60,.94,mist));
  result=vec4(c,1.);
}`;

function normalized(v) {
  const length=Math.hypot(...v)||1;
  return v.map(x=>x/length);
}
function cross(a,b) {
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
}

function makeScout() {
  const data=[];
  const teal=[.09,.48,.45],dark=[.09,.22,.25],gold=[.92,.62,.27];
  const linen=[.89,.79,.57],leather=[.44,.25,.16];
  function triangle(a,b,c,color,part) {
    const n=normalized(cross(b.map((v,i)=>v-a[i]),c.map((v,i)=>v-a[i])));
    for(const v of [a,b,c])data.push(...v,...n,...color,part);
  }
  // Elliptical rings are ordered bottom to top. Independent panels keep their facets.
  function body(cx,cz,rings,pal,part=0,sides=12) {
    function point(r,k) {
      const a=Math.PI*2*k/sides;
      return [cx+Math.cos(a)*r[1],r[0],cz+Math.sin(a)*r[2]];
    }
    for(let j=1;j<rings.length;j++)for(let k=0;k<sides;k++) {
      const a=point(rings[j-1],k),b=point(rings[j],k);
      const c=point(rings[j],k+1),d=point(rings[j-1],k+1);
      triangle(a,b,c,pal[j-1],part);triangle(a,c,d,pal[j-1],part);
    }
  }
  for(const [side,part] of [[-1,1],[1,2]]) {
    body(side*.115,.035,[[.025,.096,.146],[.17,.106,.135],[.26,.085,.083],[.73,.102,.10]],
      [leather,gold,dark],part,8);
  }
  body(0,0,[[.53,.225,.17],[.79,.245,.17],[1.22,.21,.15],[1.38,.15,.12]],
    [dark,teal,dark]);
  body(0,0,[[.65,.36,.268],[.69,.35,.26],[.72,.345,.258],[.76,.337,.25],
    [1.11,.31,.23],[1.30,.355,.19],[1.45,.125,.115]],
    [gold,dark,linen,teal,teal,[.18,.60,.54]],3,14);
  // Broad reed hat, contrasting crown band and travel satchel.
  body(0,.015,[[1.34,.11,.10],[1.46,.16,.14],[1.65,.15,.14],[1.69,.08,.08]],
    [dark,[.49,.32,.22],dark]);
  body(0,0,[[1.59,.14,.13],[1.566,.365,.32],[1.60,.37,.325],[1.65,.21,.18],
    [1.68,.19,.16],[1.72,.18,.15],[1.80,.12,.104],[1.81,0,0]],
    [leather,gold,linen,linen,teal,linen,linen],0,18);
  body(-.19,-.12,[[.84,.10,.066],[.90,.135,.083],[1.13,.124,.073],[1.16,.10,.07]],
    [leather,[.54,.31,.17],gold],0,8);
  const pennant=[[.04,1.4,-.1],[.05,1.34,-.32],[.12,1.13,-.54],[.17,1.07,-.79]];
  for(let i=1;i<pennant.length;i++) {
    const a=pennant[i-1],b=pennant[i],w=i===3?.022:.073;
    const c=[b[0]+w,b[1]-.03,b[2]],d=[a[0]+.073,a[1]-.03,a[2]];
    triangle(a,b,c,gold,4);triangle(a,c,d,gold,4);
  }
  return new Float32Array(data);
}

function program(gl,vs,fs) {
  const p=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
    const sh=gl.createShader(type);
    gl.shaderSource(sh,source);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p,sh);gl.deleteShader(sh);
  }
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
  const u={};
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++) {
    const name=gl.getActiveUniform(p,i).name;u[name]=gl.getUniformLocation(p,name);
  }
  return {p,u};
}

export function createRenderer(canvas,terrain,scenery) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'high-performance'});
  if(!gl)throw Error('이 브라우저에서 WebGL 2를 사용할 수 없습니다.');
  const footprints=createFootprints(gl);
  const surface=program(gl,surfaceVertex,surfaceFragment);
  const sky=program(gl,skyVertex,skyFragment);
  const depth=program(gl,surfaceVertex,'#version 300 es\nprecision highp float;void main(){}');
  const skyVao=gl.createVertexArray();
  function mesh(vertices,indices,stride=9) {
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    for(let i=0;i<(stride===10?4:3);i++) {
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===3?1:3,gl.FLOAT,false,stride*4,i*12);
    }
    if(indices) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    }
    return {vao,count:indices?indices.length:vertices.length/stride,indices};
  }
  const objects=[mesh(terrain.vertices,terrain.indices),mesh(scenery),mesh(makeScout(),null,10)];
  let shadows,quality='low';
  function makeShadows() {
    const texture=gl.createTexture(),fb=gl.createFramebuffer(),size=1024;
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size);
    for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.NEAREST);
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('그림자 버퍼를 초기화할 수 없습니다.');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);
    return {texture,fb,size};
  }
  function setQuality(value) {
    if(value==='high' && !shadows)shadows=makeShadows();
    quality=value;
  }
  function draw({eye,target,player,heading=0,phase=0,speed=0,grounded=true,time=0,callWave=[0,0,-10],fov=62,environment=[0,0]}) {
    const high=quality==='high',ratio=high?Math.min(1.65,devicePixelRatio||1):Math.min(.85,devicePixelRatio||1);
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const f=normalized(target.map((v,i)=>v-eye[i])),r=normalized(cross(f,[0,1,0])),up=cross(r,f);
    const lens=1/Math.tan(fov*Math.PI/360);
    function camera(u) {
      gl.uniform3fv(u.forward,f);gl.uniform3fv(u.right,r);gl.uniform3fv(u.up,up);
      gl.uniform2f(u.lens,lens*h/w,lens);
    }
    function drawObjects({p,u},shadow) {
      gl.useProgram(p);gl.uniform1i(u.shadowPass,shadow);
      gl.uniform2fv(u.environment,environment);
      gl.uniform3fv(u.player,player);gl.uniform1f(u.heading,heading);gl.uniform1f(u.phase,phase);
      gl.uniform1f(u.clock,time);gl.uniform1f(u.pace,grounded?Math.min(1,speed/5):.16);
      if(!shadow) {
        camera(u);gl.uniform3fv(u.eye,eye);gl.uniform1i(u.detailed,high);
        gl.uniform3f(u.wave,callWave[0],callWave[1],time-callWave[2]);
        gl.uniform1i(u.shade,0);gl.bindTexture(gl.TEXTURE_2D,shadows?.texture||null);
      }
      objects.forEach((o,i)=>{
        gl.uniform1i(u.explorer,i===2);if(!shadow)gl.uniform1i(u.surface,i);
        gl.bindVertexArray(o.vao);
        if(o.indices)gl.drawElements(gl.TRIANGLES,o.count,o.indices instanceof Uint16Array?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT,0);
        else gl.drawArrays(gl.TRIANGLES,0,o.count);
      });
    }
    gl.enable(gl.DEPTH_TEST);
    if(high) {
      gl.bindTexture(gl.TEXTURE_2D,null);gl.bindFramebuffer(gl.FRAMEBUFFER,shadows.fb);
      gl.viewport(0,0,shadows.size,shadows.size);gl.clear(gl.DEPTH_BUFFER_BIT);
      drawObjects(depth,true);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    gl.viewport(0,0,w,h);gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);gl.useProgram(sky.p);camera(sky.u);
    gl.uniform2fv(sky.u.environment,environment);
    gl.bindVertexArray(skyVao);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);drawObjects(surface,false);
    footprints.advance({player,heading,speed,grounded,time,ground:terrain.ground});
    footprints.draw({eye,forward:f,right:r,up,lens:[lens*h/w,lens],ground:terrain.ground});
  }
  return {setQuality,draw};
}
