export const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
export function buildTerrain(meta, heights, rgba) {
  const {width:w,height:h,stepX:sx,stepZ:sz,originX:ox,originZ:oz}=meta;
  if(heights.length!==w*h || rgba.length!==w*h*4) throw Error('지형 배열의 길이가 형식과 다릅니다.');
  const vertices=new Float32Array(w*h*9),indices=new Uint32Array((w-1)*(h-1)*6);
  const yAt=(x,z)=>heights[clamp(z,0,h-1)*w+clamp(x,0,w-1)];
  let cursor=0;
  for(let z=0;z<h;z++) for(let x=0;x<w;x++){
    const i=z*w+x, nx=(yAt(x-1,z)-yAt(x+1,z))/(2*sx), nz=(yAt(x,z-1)-yAt(x,z+1))/(2*sz), len=Math.hypot(nx,1,nz);
    vertices.set([ox+x*sx,heights[i],oz+z*sz,nx/len,1/len,nz/len,rgba[4*i]/255,rgba[4*i+1]/255,rgba[4*i+2]/255],9*i);
    if(x<w-1 && z<h-1){indices.set([i,i+w,i+1,i+1,i+w,i+w+1],cursor);cursor+=6;}
  }
  const bounds=[ox,oz,ox+(w-1)*sx,oz+(h-1)*sz];
  function ground(x,z){
    const gx=clamp((x-ox)/sx,0,w-1),gz=clamp((z-oz)/sz,0,h-1);
    const col=Math.min(w-2,Math.floor(gx)),row=Math.min(h-2,Math.floor(gz));
    const u=gx-col,v=gz-row,i=row*w+col;
    if(u+v<=1)return heights[i]*(1-u-v)+heights[i+1]*u+heights[i+w]*v;
    return heights[i+w+1]*(u+v-1)+heights[i+w]*(1-u)+heights[i+1]*(1-v);
  }
  return {vertices,indices,ground,bounds};
}

// Index solid hull triangles once. The same segment query serves foot and camera tests.
export function hullIndex(groups,triangles){
  const bins=new Map(),cell=12;
  const key=(x,z)=>x+','+z;
  for(const g of groups){
    if(!g.enabled || g.activeAfterOpening===false || !(g.type & 2)) continue;
    for(let i=g.firstTriangle*9;i<(g.firstTriangle+g.triangleCount)*9;i+=9){
      const xx=[triangles[i],triangles[i+3],triangles[i+6]],zz=[triangles[i+2],triangles[i+5],triangles[i+8]];
      for(let x=Math.floor(Math.min(...xx)/cell);x<=Math.floor(Math.max(...xx)/cell);x++)
        for(let z=Math.floor(Math.min(...zz)/cell);z<=Math.floor(Math.max(...zz)/cell);z++){
          const k=key(x,z); if(!bins.has(k)) bins.set(k,[]); bins.get(k).push(i);
        }
    }
  }
  function hit(a,b){
    const [dx,dy,dz]=b.map((v,j)=>v-a[j]);
    let best=1;
    for(let x=Math.floor(Math.min(a[0],b[0])/cell);x<=Math.floor(Math.max(a[0],b[0])/cell);x++)
    for(let z=Math.floor(Math.min(a[2],b[2])/cell);z<=Math.floor(Math.max(a[2],b[2])/cell);z++)
    for(const i of bins.get(key(x,z))||[]){
      const t=triangles,ex=t[i+3]-t[i],ey=t[i+4]-t[i+1],ez=t[i+5]-t[i+2];
      const fx=t[i+6]-t[i],fy=t[i+7]-t[i+1],fz=t[i+8]-t[i+2];
      const px=dy*fz-dz*fy,py=dz*fx-dx*fz,pz=dx*fy-dy*fx,det=ex*px+ey*py+ez*pz;
      if(Math.abs(det)<1e-8)continue;
      const ax=a[0]-t[i],ay=a[1]-t[i+1],az=a[2]-t[i+2],u=(ax*px+ay*py+az*pz)/det;
      if(u<0||u>1)continue;
      const qx=ay*ez-az*ey,qy=az*ex-ax*ez,qz=ax*ey-ay*ex;
      const v=(dx*qx+dy*qy+dz*qz)/det;
      if(v<0||u+v>1)continue;
      const frac=(fx*qx+fy*qy+fz*qz)/det;
      if(frac>0.00001 && frac<best)best=frac;
    }
    return best;
  }
  return hit;
}
