// Stage boundaries are at the midpoint of each traversable transition.
function smooth(a,b,x) {
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
export function environmentMix(z) {
  const snow=smooth(655,715,z);
  return [smooth(310,370,z)*(1-snow),snow];
}
export function stageAt(z) {
  if(z>=685)return 'mountain';
  return z>=340?'canyon':'desert';
}
export function createWorld() {
  const meta = {width: 201, height: 551, stepX: 2, stepZ: 2, originX: -200, originZ: -70};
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
    const sand=4 + 4 * Math.sin(z / 32) + 2 * Math.sin(x / 28 + z / 42)
      + (3 + 16 * sides) * crest + (1 + 4 * sides) * crossing
      + 11 * Math.exp(-((z - 285) ** 2 + offset ** 2) / 1400);
    if(z<=310)return sand;
    const [canyon,snow]=environmentMix(z);
    const width=21+5*Math.cos(z/49);
    const wall=smooth(width,width+34,Math.abs(offset));
    const slot=8+4*Math.cos(z/41)+1.2*Math.sin(x/12+z/15)
      +wall*(44+16*Math.cos(z/36)+7*Math.sin(x/7+z/23))
      +9*smooth(77,116,Math.abs(offset));
    const flank=smooth(13,130,Math.abs(offset));
    const ridge=15+Math.max(0,z-655)*.22+3*Math.sin(z/23)
      +flank*(36+24*Math.cos(z/39+offset/55)+9*Math.cos(offset/14))
      +2*Math.sin(x/17+z/25);
    return sand*(1-canyon-snow)+slot*canyon+ridge*snow;
  }
  for (let row = 0; row < meta.height; row++) {
    for (let col = 0; col < meta.width; col++) {
      const x = meta.originX + col * meta.stepX, z = meta.originZ + row * meta.stepZ;
      const i = row * meta.width + col;
      heights[i] = elevation(x,z);
      const band = .5 + .5 * Math.sin(z / 23 + .65 * Math.cos(x / 20));
      const pale = .5 + .5 * Math.sin(x / 68 + z / 83);
      const [canyon,snow]=environmentMix(z), desert=1-canyon-snow;
      const stripe=.5+.5*Math.sin(heights[i]*1.2+z*.017);
      const rock=smooth(27,66,Math.abs(x-valley(z)))*(.4+.35*band);
      colors.set([
        desert*(207+29*pale)+canyon*(156+45*stripe)+snow*(229-92*rock),
        desert*(137+35*band+13*pale)+canyon*(85+39*stripe)+snow*(237-82*rock),
        desert*(85+32*band+13*pale)+canyon*(71+24*stripe)+snow*(248-62*rock),255
      ],4*i);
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
  const darkShale=[.33,.23,.28], clay=[.69,.32,.24], rose=[.84,.55,.40];
  // Hoodoos have broad capstones over thinner stems beside the meandering wash.
  for(let i=0;i<32;i++){
    const z=360+i*9.3+random()*4, side=i%2===0?1:-1;
    const x=valley(z)+side*(19+random()*16), y=elevation(x,z)-2;
    const r=2.5+random()*3.4, h=9+random()*14;
    column(x,z,y,h*.42,r*1.4,r*.78,clay,7);
    column(x,z,y+h*.42,h*.58,r*.80,r*.55,rose,7);
    column(x,z,y+h,1.8,r*1.22,r*1.15,darkShale,7);
  }
  // A natural lintel spans the ravine well above the player's path.
  const gorgeZ=532,gorgeX=valley(gorgeZ),gorgeY=elevation(gorgeX,gorgeZ);
  for(const side of [-1,1]) {
    column(gorgeX+side*14,gorgeZ,gorgeY-4,28,5.8,4.8,clay,7);
  }
  arc(gorgeX,gorgeZ,gorgeY+17,13,17,7,clay,14,.04);

  const slate=[.24,.31,.40], ice=[.59,.78,.85], frost=[.89,.93,.96];
  // Exposed spurs alternate with snow-covered summits along the climbing pass.
  for(let i=0;i<42;i++){
    const z=700+random()*310,side=i%2===0?1:-1;
    const x=valley(z)+side*(44+random()*104),r=9+random()*19;
    const y=elevation(x,z)-6,h=22+random()*52;
    column(x,z,y,h*.60,r,r*.52,slate,5,.43);
    column(x,z,y+h*.60,h*.40,r*.52,.15,frost,5,.43);
  }
  for(let i=0;i<16;i++){
    const z=727+i*14, x=valley(z)+(i%2===0?-1:1)*(13+random()*4);
    const y=elevation(x,z)-.7,h=2+random()*4;
    column(x,z,y,h,1.6,.8,ice,5);
    column(x,z,y+h,h*.42,.8,.1,frost,5);
  }
  const crownZ=979,crownX=valley(crownZ),crownY=elevation(crownX,crownZ);
  for(const side of [-1,1]){
    const x=crownX+side*8;
    column(x,crownZ,crownY-3,12,3.3,1.7,slate,5);
    column(x,crownZ,crownY+9,6,1.7,.12,ice,5);
  }
  const route=[[0,'바람길 입구'],[64,'첫 번째 아치'],[133,'바람 표지석'],[184,'다섯 아치 수로'],[247,'황동 고개'],[275,'천구 관측소 앞'],
    [288,'관측소 옆길',20],[350,'붉은 협곡 입구'],[438,'버섯바위 여울'],[532,'천연 돌다리'],[622,'이암 절벽'],
    [704,'설산 들머리'],[792,'빙정 고개'],[885,'서릿등 능선'],[979,'쌍봉 정상문']].map(([z,name,offset=0])=>{
    const x=valley(z)+offset;return {stage:stageAt(z),name,position:[x,elevation(x,z)+.07,z]};
  });
  return {meta,heights,colors,scenery:new Float32Array(scenery),hulls:new Float32Array(hulls),
    route,spawn:[...route[0].position]};
}
