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
  return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),yaw:wrap(a.yaw+delta(a.yaw,b.yaw)*t),
    pitch:mix(a.pitch,b.pitch,t),fov:mix(a.fov,b.fov,t),dist:mix(a.dist,b.dist,t)};
}

export function rear(origin,shot,height,aspect){
  const portrait=clamp((1.38-aspect)/.9,0,1);
  const e=shot.elevation_deg;
  // Keep the eye above the shaft. Near-vertical strokes are seen slightly
  // from the side instead of putting the camera inside the butt.
  const tilt=clamp(Math.max(height,e+7),6,72);
  const yaw=wrap(shot.azimuth_deg+(45-21*portrait)*ease((e-55)/24));
  const fov=32+13*portrait+11*ease((tilt-16)/38);
  const offset=Math.min(tilt*.46,fov*(.184+.064*ease((tilt-11)/20)));
  const pitch=tilt-offset,d=.64+.05*portrait+.27*ease((tilt-17)/46);
  const forward=d*Math.sin(offset*rad)/Math.sin(pitch*rad);
  return {x:origin[0]+forward*Math.cos(yaw*rad),y:origin[1]+forward*Math.sin(yaw*rad),
    yaw,pitch,fov,dist:d*Math.sin(tilt*rad)/Math.sin(pitch*rad)};
}

// Use one fixed landing composition per stroke, including the first object
// ball and the full cue-ball route. Do not chase the fastest ball frame by frame.
export function planCamera(r,from,aspect){
  const event=r.events.find(e=>!e.support&&['contact','rail','pot','out'].includes(e.kind));
  const yaw=from.yaw,c=Math.cos(yaw*rad),s=Math.sin(yaw*rad);
  let near=Infinity,far=-Infinity,lo=Infinity,hi=-Infinity;
  for(const id of ['cue',r.first]){
    if(!id||!r.paths[id])continue;
    const end=r.events.find(e=>e.ball===id&&['pot','out'].includes(e.kind))?.ms??Infinity;
    for(let i=0;i<r.ticks.length&&r.ticks[i]<=end;i++){
      const [x,y]=r.paths[id][i];
      const a=x*c+y*s,b=y*c-x*s;
      near=Math.min(near,a);far=Math.max(far,a);
      lo=Math.min(lo,b);hi=Math.max(hi,b);
    }
  }
  const along=(near+far)/2,side=(hi+lo)/2;
  const half=Math.max(.32,(far-near)/2+.15),span=Math.max(.18,(hi-lo)/2+.12);
  const pitch=clamp(Math.max(32,from.pitch+6)+half*5,32,68);
  // Widen the lens for a long cross-table path on a phone. The camera
  // stays below the room ceiling even after a full-power break.
  const depth=half*Math.cos(pitch*rad);
  const room=Math.min(4.15,2.44/Math.sin(pitch*rad));
  const projected=Math.max(half*Math.sin(pitch*rad)/.79,span/aspect/.83);
  const fov=clamp(Math.max(40+(1.45-aspect)*12,2*Math.atan2(projected,room-depth)/rad),37,82);
  const dist=Math.min(room,depth+projected/Math.tan(fov*rad/2));
  const end={x:along*c-side*s,y:along*s+side*c,yaw:from.yaw,pitch,fov,dist:Math.max(1.4,dist)};
  const travel=Math.hypot(r.start.cue[0]-r.paths.cue.at(-1)[0],r.start.cue[1]-r.paths.cue.at(-1)[1]);
  const hold=event?event.time_ms+60:180;
  const duration=clamp(r.duration-hold,420,840);
  return {from,end,hold,duration,weight:!event?ease((travel-.08)/.65):1};
}
export function during(plan,ms){
  return blend(plan.from,plan.end,plan.weight*ease((ms-plan.hold)/plan.duration));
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
