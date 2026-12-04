import {buildTerrain, clamp, hullIndex} from './world.js';
import {createWorld, environmentMix, stageAt} from './world-assets.js';
import {createRenderer} from './graphics.js';

const $ = id => document.getElementById(id);
const canvas = $('world'), panel = $('panel'), status = $('status');
function main(){
  const {meta, heights, colors, scenery, hulls, route, spawn} = createWorld();
  const terrain = buildTerrain(meta, heights, colors);
  const gfx = createRenderer(canvas, terrain, scenery);
  const hit = hullIndex([{enabled:true, type:2, firstTriangle:0, triangleCount:hulls.length/9}], hulls);
  const quality = $('quality');
  let preferred = matchMedia('(pointer: coarse)').matches ? 'low' : 'high';
  try { preferred = localStorage.getItem('dunes.quality') || preferred; } catch {}
  function applyQuality(value) {
    quality.value = value === 'low' ? 'low' : 'high';
    gfx.setQuality(quality.value);
    try { localStorage.setItem('dunes.quality', quality.value); } catch {}
  }
  applyQuality(preferred);
  quality.onchange = () => { applyQuality(quality.value); canvas.focus(); };
  const select = $('points');
  const stages = {desert:'사막 관측소', canyon:'협곡', mountain:'설산'};
  for (const [stage, name] of Object.entries(stages)) {
    const group = document.createElement('optgroup');
    group.label = name;
    group.dataset.stage = stage;
    route.forEach((point, index) => {
      if (point.stage === stage) group.append(new Option(point.name, String(index)));
    });
    select.append(group);
  }
  const region = $('region');
  let player,heading,viewYaw,pitch=.12,velocityY=0,speed=0,grounded=false,phase=0,jump=false;
  const keys=new Set(),bounds=terrain.bounds;
  let stickX=0,stickY=0,padId=null,flyId=null,drag=null,audio;
  let callWave=[0,0,-10];
  function clearPointers(){
    drag=null;flyId=null;padId=null;stickX=stickY=0;
    if($('thumb').style)$('thumb').style.transform='';
  }
  function chime(){
    callWave=[player[0],player[2],performance.now()/1000];
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)return;
    audio??=new Context();
    if(audio.state==='suspended')audio.resume().catch(()=>{});
    const t=audio.currentTime;
    for(const [hz,volume] of [[440,.11],[660,.045]]){
      const osc=audio.createOscillator(),gain=audio.createGain();
      osc.frequency.setValueAtTime(hz,t);osc.frequency.exponentialRampToValueAtTime(hz*1.12,t+.3);
      gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.035);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.72);
      osc.connect(gain).connect(audio.destination);osc.start(t);osc.stop(t+.73);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
    }
  }
  const number=v=>v.toFixed(1);
  function place(pos,angle){
    player=[...pos]; player[1]=Math.max(player[1],terrain.ground(player[0],player[2]));
    velocityY=0;speed=0;heading=viewYaw=angle;grounded=false;keys.clear();jump=false;clearPointers();
  }
  function reset(){place(spawn,0);select.value='0';}
  $('goto').onclick=()=>{
    const i=Number(select.value),p=route[i].position,next=route[Math.min(i+1,route.length-1)].position;
    place(p,i===route.length-1?heading:Math.atan2(next[0]-p[0],next[2]-p[2]));
    canvas.focus();
  };
  $('reset').onclick=()=>{reset();canvas.focus();};
  $('toggle').onclick=()=>{panel.hidden=!panel.hidden;clearPointers();$('toggle').setAttribute('aria-expanded',String(!panel.hidden));};
  const controls=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight'];
  window.addEventListener('keydown',e=>{
    if(!controls.includes(e.code)||e.target.closest('select,input,button')||e.ctrlKey||e.metaKey)return;
    e.preventDefault();if(e.code==='Space'&&!keys.has(e.code))jump=true;keys.add(e.code);
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',()=>{keys.clear();jump=false;clearPointers();});
  const pad=$('pad'),fly=$('fly');
  function steer(e){
    if(padId!==e.pointerId)return;
    const rect=pad.getBoundingClientRect(),radius=rect.width/2;
    const x=(e.clientX-rect.left-radius)/radius,y=(rect.top+radius-e.clientY)/radius;
    const length=Math.hypot(x,y),scale=length>.12?1/Math.max(1,length):0;
    stickX=x*scale;stickY=y*scale;
    $('thumb').style.transform='translate('+stickX*24+'px,'+(-stickY*24)+'px)';
  }
  pad.onpointerdown=e=>{
    if(e.button!==0||padId!==null)return;
    padId=e.pointerId;pad.setPointerCapture(padId);steer(e);canvas.focus();
  };
  pad.onpointermove=steer;
  pad.onlostpointercapture=pad.onpointercancel=pad.onpointerup=e=>{
    if(e.pointerId!==padId)return;
    padId=null;stickX=stickY=0;$('thumb').style.transform='';
  };
  fly.onpointerdown=e=>{
    if(e.button!==0||flyId!==null)return;
    flyId=e.pointerId;fly.setPointerCapture(flyId);jump=true;
  };
  fly.onlostpointercapture=fly.onpointercancel=fly.onpointerup=e=>{if(e.pointerId===flyId)flyId=null;};
  fly.onclick=e=>{if(e.detail===0)jump=true;canvas.focus();};
  $('call').onclick=()=>{chime();canvas.focus();};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    if(e.button===2){chime();return;}
    if(drag||e.button>0)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);canvas.focus();
  };
  canvas.onpointermove=e=>{
    if(!drag||(e.pointerId!==undefined&&drag.id!==e.pointerId))return;
    viewYaw-=(e.clientX-drag.x)*.006;pitch=clamp(pitch+(e.clientY-drag.y)*.005,-.12,1.05);
    drag.x=e.clientX;drag.y=e.clientY;
  };
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null;};
  function walk(dt){
    viewYaw+=((+keys.has('ArrowLeft'))-(+keys.has('ArrowRight')))*dt*1.7;
    const f=stickY+Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown'));
    const r=stickX+Number(keys.has('KeyD'))-Number(keys.has('KeyA')),len=Math.hypot(f,r);
    const topSpeed=(keys.has('ShiftLeft')||keys.has('ShiftRight'))?9:5;
    speed+=(Math.min(1,dt*10))*((Math.min(1,len)*topSpeed)-speed);
    if(len){
      const dx=(Math.sin(viewYaw)*f-Math.cos(viewYaw)*r)/len,dz=(Math.cos(viewYaw)*f+Math.sin(viewYaw)*r)/len;
      const diff=Math.atan2(dx,dz)-heading;heading+=Math.atan2(Math.sin(diff),Math.cos(diff))*Math.min(1,dt*12);
      const stride=speed*dt;
      for(const [axis,delta] of [[0,dx*stride],[2,dz*stride]]){
        if(!delta)continue;
        const probe=[player[0],player[1]+.45,player[2]],end=[...probe];
        end[axis]+=delta+Math.sign(delta)*.19;
        const val=player[axis]+delta,within=axis===0?val>=bounds[0]&&val<=bounds[2]:val>=bounds[1]&&val<=bounds[3];
        if(within&&hit(probe,end)===1)player[axis]=val;
      }
    }
    const [x,y,z]=player,terrainY=terrain.ground(x,z);
    if(jump&&grounded){velocityY=5.6;grounded=false;}
    jump=false;
    velocityY-=dt*((keys.has('Space')||flyId!==null)&&velocityY<0?3:13);
    const proposed=y+velocityY*dt;
    const upper=y+.32,lower=Math.min(y,proposed)-.12,foot=hit([x,upper,z],[x,lower,z]);
    const floor=Math.max(terrainY,foot<1?upper+(lower-upper)*foot:-Infinity);
    if((proposed<=floor||(grounded&&y-floor<=.12))&&velocityY<=0){player[1]=floor;grounded=true;velocityY=0;}
    else{player[1]=Math.max(proposed,terrainY);grounded=false;}
    phase+=dt*(Math.PI*2/1.25)*(.35+.65*speed/5);
  }
  function camera(){
    const target=[player[0],player[1]+.85,player[2]],back=5.4;
    const delta=[-Math.sin(viewYaw)*Math.cos(pitch)*back,Math.sin(pitch)*back+.06,-Math.cos(viewYaw)*Math.cos(pitch)*back];
    const desired=target.map((v,i)=>v+delta[i]);
    let fraction=hit(target,desired);
    for(let i=1;i<=16;i++){
      const s=fraction*i/16;
      if(target[1]+delta[1]*s<terrain.ground(target[0]+delta[0]*s,target[2]+delta[2]*s)+.12){fraction=s;break;}
    }
    const eye=target.map((v,i)=>v+delta[i]*Math.max(.025,fraction-.025));
    return {eye,target};
  }
  let last=0,uiTime=-1;
  reset();status.hidden=true;canvas.focus();
  function frame(ms){
    const dt=clamp((ms-last)/1000,0,.075);last=ms;
    const n=Math.max(1,Math.ceil(dt*90));
    for(let i=0;i<n;i++)walk(dt/n);
    if(ms-uiTime>120||uiTime<0){
      const stage = stageAt(player[2]);
      if (region.dataset.stage !== stage) { region.dataset.stage = stage; region.textContent = stages[stage]; }
      $('coords').textContent=player.map(number).join(' / ');
      $('distance').textContent=number(Math.hypot(...route[Number(select.value)].position.map((v,i)=>v-player[i])));
      uiTime=ms;
    }
    gfx.draw({...camera(), environment:environmentMix(player[2]), player, heading, phase, speed, grounded, time:ms/1000, callWave});
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
window.addEventListener('error', e => { status.hidden=false; status.textContent=e.message; });
try { main(); } catch(e) { status.hidden=false; status.textContent='사막을 열 수 없습니다 · '+e.message; console.error(e); }
