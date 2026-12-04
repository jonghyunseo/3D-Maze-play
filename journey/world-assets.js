// Wind survey station. All geometry, materials and elevations are generated here.
export function createWorld() {
  const meta = {width: 201, height: 241, stepX: 2, stepZ: 2, originX: -200, originZ: -70};
  const count = meta.width * meta.height;
  const heights = new Float32Array(count), colors = new Uint8Array(count * 4);
  const scenery = [], hulls = [];
  const tau = Math.PI * 2;
  let seed = 8369721;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function valley(z) { return 15 * Math.sin(z / 53) - 7 * Math.sin(z / 25); }
  function elevation(x, z) {
    const offset = x - valley(z);
    const sides = 1 - Math.exp(-offset * offset / 1150);
    const phase = .049 * x + .033 * z + 1.75 * Math.sin(z / 53) + .3 * Math.sin(x / 13);
    const crest = Math.pow((1 + Math.cos(phase)) / 2, 2.8);
    const crossing = Math.pow((1 + Math.sin(z / 14 + x / 29)) / 2, 1.3);
    return 4 + 4 * Math.sin(z / 32) + 2 * Math.sin(x / 28 + z / 42)
      + (3 + 16 * sides) * crest + (1 + 4 * sides) * crossing
      + 11 * Math.exp(-((z - 285) ** 2 + offset ** 2) / 1400);
  }
  for (let row = 0; row < meta.height; row++) {
    for (let col = 0; col < meta.width; col++) {
      const x = meta.originX + col * meta.stepX, z = meta.originZ + row * meta.stepZ;
      const i = row * meta.width + col;
      heights[i] = elevation(x,z);
      const band = .5 + .5 * Math.sin(z / 23 + .65 * Math.cos(x / 20));
      const pale = .5 + .5 * Math.sin(x / 68 + z / 83);
      colors.set([207 + 29 * pale, 137 + 35 * band + 13 * pale, 85 + 32 * band + 13 * pale, 255], 4 * i);
    }
  }
  const redStone = [.62,.335,.228], lightStone = [.84,.634,.428], basalt = [.326,.274,.285];
  const copper = [.30,.52,.48], brass = [.95,.701,.31];
  const tint = (rgb, factor) => rgb.map(c => Math.min(1, c * factor));
  function triangle(a,b,c,inside,rgb) {
    const [ax,ay,az] = a, ux=b[0]-ax, uy=b[1]-ay, uz=b[2]-az;
    const vx=c[0]-ax, vy=c[1]-ay, vz=c[2]-az;
    let nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    const length = Math.hypot(nx,ny,nz);
    if (length < 1e-7) return;
    if (nx*(ax-inside[0])+ny*(ay-inside[1])+nz*(az-inside[2]) < 0) {
      [b,c]=[c,b]; nx=-nx; ny=-ny; nz=-nz;
    }
    for (const p of [a,b,c]) {
      scenery.push(...p,nx/length,ny/length,nz/length,...rgb);
      hulls.push(...p);
    }
  }
  function solid(low,high,rgb) {
    const size=low.length, inside=[0,0,0];
    for (const p of [...low,...high]) for (let j=0;j<3;j++) inside[j]+=p[j]/(2*size);
    for (let i=1;i<size-1;i++) {
      triangle(low[0],low[i],low[i+1],inside,rgb);
      triangle(high[0],high[i],high[i+1],inside,rgb);
    }
    for (let i=0;i<size;i++) {
      const next=(i+1)%size;
      triangle(low[i],low[next],high[next],inside,rgb);
      triangle(low[i],high[next],high[i],inside,rgb);
    }
  }
  function column(x,z,base,height,radius,topRadius,rgb,sides=8,angle=.21) {
    const ring=(y,r)=>Array.from({length:sides},(_,i)=>{
      const a=angle+tau*i/sides; return [x+r*Math.cos(a), y, z+r*Math.sin(a)];
    });
    solid(ring(base,radius),ring(base+height,topRadius),rgb);
  }
  function marker(x,z,height=5) {
    const y=elevation(x,z)-1;
    column(x,z,y,1.9,1.4,1.2,basalt);
    column(x,z,y+1.9,height,1,.72,lightStone,6);
    column(x,z,y+height+1.9,.28,.92,.92,copper);
    column(x,z,y+height+2.18,.8,.65,.18,brass,6);
  }
  function arc(x,z,centerY,inner,outer,thickness,rgb,parts=17,rotation=0,last=Math.PI) {
    const point=(a,r,d)=>{
      const horizontal=r*Math.cos(a);
      return [x+horizontal*Math.cos(rotation)-d*Math.sin(rotation),centerY+r*Math.sin(a),
        z+horizontal*Math.sin(rotation)+d*Math.cos(rotation)];
    };
    for (let i=0;i<parts;i++) {
      const a=last*i/parts+.002, b=last*(i+1)/parts-.002;
      const section=d=>[point(a,inner,d),point(b,inner,d),point(b,outer,d),point(a,outer,d)];
      solid(section(-thickness/2),section(thickness/2),tint(rgb,.9+.12*random()));
    }
  }
  // Each span is supported independently so the arcade follows the slope.
  function aqueduct(z,halfCount,radius) {
    const mid=valley(z), spacing=2*radius+2;
    const spring=Math.max(...[-1,0,1].map(i=>elevation(mid+i*spacing,z)))+4;
    for (let i=-halfCount;i<=halfCount;i++) {
      const x=mid+i*spacing;
      arc(x,z,spring,radius,radius+1.3,2.8,lightStone);
    }
    for (let i=-halfCount;i<=halfCount+1;i++) {
      const x=mid+(i-.5)*spacing, foot=elevation(x,z)-2;
      const courses=Math.max(1,Math.ceil((spring-foot)/1.25));
      for(let j=0;j<courses;j++) {
        const height=(spring-foot)/courses;
        column(x,z,foot+j*height,height+.015,2.1,2.08,tint(redStone,.94+.1*random()),4,Math.PI/4);
      }
      column(x,z,spring-.42,.56,2.65,2.65,lightStone,4,Math.PI/4);
    }
  }
  aqueduct(64,1,5.4);
  aqueduct(184,2,7.2);
  // A copper armillary on a high plinth forms a silhouette visible across the basin.
  const stationZ=291, stationX=valley(stationZ), stationY=elevation(stationX,stationZ);
  column(stationX,stationZ,stationY-3,5,9,8,basalt,10);
  column(stationX,stationZ,stationY+2,7,7.6,5.3,redStone,10);
  column(stationX,stationZ,stationY+9,1,6,6,lightStone,10);
  column(stationX,stationZ,stationY+10,3.5,2.4,1.2,copper);
  arc(stationX,stationZ,stationY+19,5.9,6.5,.65,brass,32,.17,tau);
  arc(stationX,stationZ,stationY+19,4.7,5.15,.45,copper,30,1.4,tau);
  column(stationX,stationZ,stationY+16,4.5,1.4,.08,brass,8);
  for (let i=0;i<12;i++) {
    const z=12+22*i, side=i%2===0?-1:1;
    marker(valley(z)+side*(12+3*random()),z,2+random()*2);
  }
  // Eroded, stratified mesas frame the walking area.
  for (let i=0;i<55;i++) {
    const z=-60+455*random(), x=(i%2===0?1:-1)*(77+105*random());
    const radius=7+random()*15, height=8+random()*25, y=elevation(x,z)-4;
    column(x,z,y,height*.48,radius,radius*.67,redStone,7);
    column(x,z,y+height*.48,height*.1,radius*.69,radius*.67,lightStone,7);
    column(x,z,y+height*.58,height*.38,radius*.66,radius*.53,redStone,7);
    column(x,z,y+height*.96,height*.06,radius*.56,radius*.53,basalt,7);
  }
  const route=[[0,'바람길 입구'],[64,'첫 번째 아치'],[133,'바람 표지석'],[184,'다섯 아치 수로'],[247,'황동 고개'],[275,'천구 관측소 앞']].map(([z,name])=>{
    const x=valley(z);return {name,position:[x,elevation(x,z)+.07,z]};
  });
  return {meta,heights,colors,scenery:new Float32Array(scenery),hulls:new Float32Array(hulls),
    route,spawn:[...route[0].position]};
}
