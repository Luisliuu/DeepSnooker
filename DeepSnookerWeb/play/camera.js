// The frame uses engine coordinates in metres, yaw about the vertical axis,
// downward pitch in degrees, and distance from the optical centre to the focus.
import {clamp,wrap} from './stroke.js';
const rad=Math.PI/180;
export const ease=t=>{t=clamp(t,0,1);return t*t*t*(10+t*(-15+6*t))};
export const delta=(a,b)=>wrap(b-a+180)-180;
const mix=(a,b,t)=>a+(b-a)*t;
export function blend(a,b,t){
  if(!a||t>=1)return b;
  if(t<=0)return a;
  return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),z:mix(a.z??0,b.z??0,t),yaw:wrap(a.yaw+delta(a.yaw,b.yaw)*t),
    macro:mix(a.macro||0,b.macro||0,t),pitch:mix(a.pitch,b.pitch,t),fov:mix(a.fov,b.fov,t),dist:mix(a.dist,b.dist,t)};
}

// Signed centimetres from neutral. Positive is towards the cue ball.
export const cueTravel={min:-50,max:40};
export function rear(origin,sight,height,aspect,depth=0){
  const portrait=clamp((1.38-aspect)/.9,0,1);
  const {elevation_deg:e,azimuth_deg,dx=0,dy=0,dz=0}=sight;
  // Keep the eye above the shaft. Near-vertical strokes are seen slightly
  // from the side instead of putting the camera inside the butt.
  const tilt=clamp(Math.max(height,e+7),6,72);
  const yaw=wrap(azimuth_deg+(45-21*portrait)*ease((e-55)/24));
  const fov=32+13*portrait+11*ease((tilt-16)/38);
  const offset=Math.min(tilt*.46,fov*(.184+.064*ease((tilt-11)/20)));
  // Dolly along the viewing ray. Its anchor is either the centre of
  // the white or the point where the cue axis crosses the ball plane.
  const pitch=tilt-offset;
  const d=.84+.05*portrait+.27*ease((tilt-17)/46)-clamp(depth,cueTravel.min,cueTravel.max)*.01;
  const forward=d*Math.sin(offset*rad)/Math.sin(pitch*rad);
  return {x:origin[0]+dx+forward*Math.cos(yaw*rad),y:origin[1]+dy+forward*Math.sin(yaw*rad),z:dz,
    yaw,pitch,fov,dist:d*Math.sin(tilt*rad)/Math.sin(pitch*rad)};
}

// Interpolate recorded table coordinates. A potted ball stays at its last
// visible location as a subject, even when its game state has been respotted.
export function position(r,id,ms){
  const path=r.paths[id];
  if(!path)return r.start[id]||r.start.cue;
  const ts=r.ticks;
  let i=0,j=ts.length-1;
  while(j-i>1){const m=(i+j)>>1;if(ts[m]<=ms)i=m;else j=m}
  const u=clamp((ms-ts[i])/(ts[j]-ts[i]||1),0,1);
  return [mix(path[i][0],path[j][0],u),mix(path[i][1],path[j][1],u)];
}

export function inspect(frame,dx,dy,factor=1){
  const pitch=clamp(frame.pitch+dy,5,89.85);
  const dist=clamp(frame.dist*factor,.24,5.8);
  return {...frame,pitch,dist,yaw:wrap(frame.yaw+dx)};
}
export function walk(table,angle,aspect){
  const yaw=wrap(angle-36),pitch=19;
  return {x:table.width/2,y:table.length/2,yaw,pitch,dist:2.89,fov:aspect<1?57:48};
}
// Table pocket centres are relative to the middle of the bed. The camera
// uses playing coordinates and approaches a corner along its bisector.
export function pocketView(table,[z,x,r,i,s],aspect){
  const yaw=wrap(Math.atan2(i,s)/rad);
  const dist=Math.max(.39,4.2*r/Math.max(.28,aspect)/(2*Math.tan(20*rad)));
  return {x:table.width/2+z,y:table.length/2+x,yaw,pitch:25,dist,fov:40,macro:1};
}
export function fixedView(mode,table,r,aspect){
  const yaw=r.action.azimuth_deg;
  const centre={x:table.width/2,y:table.length/2};
  const contact=r.events.find(e=>e.kind==='contact'&&!e.support);
  const pocket=r.events.find(e=>e.kind==='pot');
  const [x,y]=position(r,'cue',contact?.ms??r.duration);
  if(mode==='impact')return {x,y,yaw:wrap(yaw+49),pitch:24,dist:.59,fov:40};
  if(mode==='pocket'){
    const [a,b]=position(r,pocket.ball,pocket.ms);
    // Look towards the pocket from the playing surface.
    return {x:a,y:b,yaw:wrap(Math.atan2(b-centre.y,a-centre.x)/rad),pitch:32,dist:Math.max(.52,.35/aspect),fov:43,macro:1};
  }
  if(mode==='top'){
    const width=aspect<1?table.width:table.length;
    const height=aspect<1?table.length:table.width;
    const dist=Math.max(height+.38,(width+.38)/aspect)*.5/Math.tan(24*rad);
    return {...centre,yaw:aspect<1?90:0,pitch:89.85,dist,fov:48};
  }
  if(mode==='side'){
    const [a,b]=r.start.cue;
    return {x:(x+a)/2,y:(y+b)/2,yaw:wrap(yaw+90),pitch:12,
      dist:clamp((Math.hypot(a-x,b-y)+.42)/aspect*1.38,1.24,4.1),fov:48};
  }
  return {...centre,yaw:aspect<1?90:0,pitch:43,dist:aspect<1?3.7:3.36,fov:aspect<1?65:52};
}

// Keep one continuous tracking path on the replay clock. A symmetric filter
// looks just ahead of turns and spreads changes of direction over several
// frames. Seeking to the same time yields exactly the same composition.
export function planCamera(r,from,aspect){
  const event=r.events.find(e=>!e.support&&['contact','rail','pot','out'].includes(e.kind));
  const hold=event?event.time_ms+16:150;
  const duration=clamp((r.duration-hold)*.51,490,1020);
  const finish=id=>r.events.find(e=>e.ball===id&&['pot','out'].includes(e.kind))?.ms??r.duration;
  const cueEnd=finish('cue'),otherEnd=finish(r.first);
  const yaw=from.yaw,c=Math.cos(yaw*rad),s=Math.sin(yaw*rad);
  const travel=Math.hypot(r.start.cue[0]-r.paths.cue.at(-1)[0],r.start.cue[1]-r.paths.cue.at(-1)[1]);
  const weight=event?1:ease((travel-.08)/.65);
  function target(t){
    const [a,b]=position(r,'cue',Math.min(cueEnd,t));
    const [u,v]=r.first?position(r,r.first,Math.min(otherEnd,t)):[a,b];
    const dx=u-a,dy=v-b;
    const forward=dx*c+dy*s,cross=dy*c-dx*s;
    // Rise like a standing player, favouring the white as the other ball drops.
    const share=.48-.22*ease((t-otherEnd-100)/530);
    const x=a+share*dx,y=b+share*dy;
    const pitch=clamp(Math.max(22,from.pitch*.89)+4*Math.abs(forward)+7*Math.abs(cross),22,60);
    const fov=clamp(42+(1.3-aspect)*10,40,56);
    const span=Math.max((Math.abs(cross)*.6+.17)/aspect,(Math.abs(forward)*.57+.22)*Math.sin(pitch*rad));
    const dist=clamp(span/Math.tan(fov*rad/2)+Math.abs(forward)*.51+.2,1.24,
      Math.min(4.15,2.44/Math.sin(pitch*rad)));
    return {x,y,pitch,fov,dist,yaw};
  }
  const frames=[],step=60;
  for(let t=0;t<=r.duration+step;t+=step){
    const f={x:0,y:0,dist:0,fov:0,pitch:0,yaw};
    for(let j=-6;j<=6;j++){
      const p=target(t+step*j+80);
      for(const k of ['x','y','dist','pitch','fov'])f[k]+=p[k]*(7-Math.abs(j))/49;
    }
    frames.push(f);
  }
  const plan={from,hold,duration,frames,step,weight,length:r.duration};
  plan.end=during(plan,r.duration);
  return plan;
}
export function during(plan,ms){
  if(ms<=plan.hold||!plan.weight)return plan.from;
  if(ms>=plan.length&&plan.end)return plan.end;
  const index=clamp(ms/plan.step,0,plan.frames.length-1),i=Math.floor(index);
  const focus=blend(plan.frames[i],plan.frames[i+1]||plan.frames[i],index-i);
  const u=clamp((ms-plan.hold)/plan.duration,0,1);
  // Advance the sight line sooner than the eye rises to avoid a crane-like zoom.
  const w=plan.weight*ease(u);
  const at=blend(plan.from,focus,w);
  const lead=plan.weight*ease(1.21*u);
  return {...at,x:mix(plan.from.x,focus.x,lead),y:mix(plan.from.y,focus.y,lead)};
}

// Signed longitudinal gap in metres. Stop at the first interaction and
// use the actual white ball travel and cloth plane to cap the follow-through.
export function followThrough({playing:r,time,shot},balls,first){
  const duration=Math.max(1,Math.min(255,first?.ms??Infinity));
  const u=clamp(time/duration,0,1),el=shot.elevation_deg*rad;
  // Retract through the bottom of the frame instead of vanishing beside the ball.
  const retreat=.54*ease((u-.36)/.64);
  const p=balls.cue||r.start.cue;
  const travelled=Math.hypot(p[0]-r.start.cue[0],p[1]-r.start.cue[1]);
  const room=Math.sqrt(.02619375**2-(shot.left_mm**2+shot.up_mm**2)*1e-6);
  const height=.02619375+shot.up_mm*.001*Math.cos(el)+room*Math.sin(el);
  const reach=Math.min(.075,.028*r.initial_speed_m_s,travelled*.85,
    Math.max(0,height-.006)/Math.max(.001,Math.sin(el)));
  return retreat-reach*(1-(1-Math.min(1,u/.34))**2);
}
