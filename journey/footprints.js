// Installed player settings give a footprint size of .25 and lateral offset of .0875.
// Contact spacing, lifetime and the procedural sole profile are tuned for this scout.
const size = .25, footOffset = .0875, stride = .68, lifetime = 13;
const capacity = 64, floatsPerVertex = 6;
const quad = [[-1,-1],[1,-1],[-1,1],[-1,1],[1,-1],[1,1]];

export function createFootprints(gl) {
  const vertex = `#version 300 es
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 stamp;
  uniform vec3 eye,forward,right,up;
  uniform vec2 lens;
  uniform float now;
  out vec2 sole;
  out float age;
  void main() {
    vec3 delta=position-eye;
    float z=dot(delta,forward);
    gl_Position=vec4(dot(delta,right)*lens.x,dot(delta,up)*lens.y,z*1.0001-.12,z);
    sole=stamp.xy;
    age=clamp((now-stamp.z)/13.,0.,1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec2 sole;
  in float age;
  out vec4 color;
  void main() {
    vec2 p=sole*(1.+.18*age);
    float toe=length((p-vec2(0.,.32))*vec2(1.35,1.8));
    float heel=length((p-vec2(0.,-.42))*vec2(1.72,2.6));
    float d=min(toe,heel);
    float coverage=1.-smoothstep(.65,1.,d);
    color=vec4(.12,.10,.13,.46*coverage*(1.-smoothstep(.15,1.,age)));
  }`;
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  const uniforms=Object.fromEntries(['eye','forward','right','up','lens','now'].map(k=>[k,gl.getUniformLocation(program,k)]));
  const vao=gl.createVertexArray(),buffer=gl.createBuffer();
  const stamp=new Float32Array(quad.length*floatsPerVertex);
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,capacity*stamp.byteLength,gl.DYNAMIC_DRAW);
  for(let i=0;i<2;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12);
  }
  gl.bindVertexArray(null);
  let previous=null,carried=0,side=1,count=0,next=0,now=0,lastMark=-Infinity;
  function imprint(x,z,heading,ground) {
    const sin=Math.sin(heading),cos=Math.cos(heading);
    x+=side*footOffset*cos;z-=side*footOffset*sin;side=-side;
    for(let i=0;i<quad.length;i++){
      const [u,v]=quad[i],across=u*.52*size,along=v*size;
      const px=x+across*cos+along*sin,pz=z-across*sin+along*cos;
      stamp.set([px,ground(px,pz)+.014,pz,u,v,now],i*floatsPerVertex);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER,next*stamp.byteLength,stamp);
    next=(next+1)%capacity;count=Math.min(capacity,count+1);lastMark=now;
  }
  function advance({player,heading,speed,grounded,time,ground}) {
    now=time;
    const [x,y,z]=player,dx=previous?x-previous.x:0,dz=previous?z-previous.z:0;
    const distance=Math.hypot(dx,dz),contact=grounded&&Math.abs(y-ground(x,z))<.12;
    if(distance>2.5){count=next=0;side=1;}
    if(!previous?.contact||!contact||distance>2.5||speed<.12)carried=0;
    else if(distance>0){
      for(let step=stride-carried;step<=distance;step+=stride)
        imprint(previous.x+dx*step/distance,previous.z+dz*step/distance,heading,ground);
      carried=(carried+distance)%stride;
    }
    previous={x,z,contact};
  }
  function draw({eye,forward,right,up,lens}) {
    if(!count||now-lastMark>=lifetime)return;
    gl.useProgram(program);gl.bindVertexArray(vao);
    for(const [key,value] of Object.entries({eye,forward,right,up}))gl.uniform3fv(uniforms[key],value);
    gl.uniform2fv(uniforms.lens,lens);gl.uniform1f(uniforms.now,now);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,0,count*quad.length);
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
  return {advance,draw};
}
