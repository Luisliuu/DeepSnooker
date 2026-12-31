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
// Gesture units. At address, 85 mm from the axis leaves about 75 mm above
// the shaft. The extra low setting is for sighting, not an anatomical limit.
export const cueLevel={min:0,normal:5,max:54};
export function rear(origin,sight,height,aspect,depth=0){
  const portrait=clamp((1.38-aspect)/.9,0,1);
  const {elevation_deg:e,azimuth_deg,dx=0,dy=0,dz=0}=sight;
  const level=clamp(height,cueLevel.min,cueLevel.max);
  const gap=mix(.050,.085,Math.min(1,level/cueLevel.normal));
  const u=Math.max(0,level-cueLevel.normal)/(cueLevel.max-cueLevel.normal);
  const rise=u*(.5+.5*u);
  const survey=mix(e+7,Math.max(54,e+7),rise);
  const d=.84+.05*portrait+.27*ease((survey-17)/46)-clamp(depth,cueTravel.min,cueTravel.max)*.01;
  // In the vertical cue plane, d * sin(tilt - elevation) is the
  // eye-to-axis distance. Pulling back should not lift the player's chin.
  const low=e+Math.asin(gap/d)/rad;
  const raised=mix(low,Math.max(54,e+13),rise);
  // Blend back to the elevated side view for steep masse strokes.
  const tilt=Math.min(72,mix(raised,e+7,ease((e-36)/19)));
  const yaw=wrap(azimuth_deg+(45-21*portrait)*ease((e-55)/24));
  const fov=32+13*portrait+11*ease((tilt-16)/38);
  const offset=Math.min(tilt*.46,fov*(.184+.064*ease((tilt-11)/20)));
  // Keep the sight anchor on the white (or on the offset shaft axis).
  const pitch=tilt-offset;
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
  const pitch=clamp(frame.pitch+dy,Math.min(5,frame.pitch),89.85);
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

// Frame the bed once per shot. Resolve the four corners in the player's
// coordinate system, keeping the original azimuth even for a diagonal pot.
function standingView(table,from,aspect,peak){
  const {width,length,radius}=table,radYaw=from.yaw*rad;
  const c=Math.cos(radYaw),s=Math.sin(radYaw),h=.90-radius;
  const margin=.095,halfW=width/2+margin,halfL=length/2+margin;
  const corners=[];
  for(const x of [-halfW,halfW])for(const y of [-halfL,halfL])
    corners.push({forward:x*c+y*s,cross:y*c-x*s});
  const reach=halfW*Math.abs(c)+halfL*Math.abs(s);
  const fov=Math.max(from.fov+3,clamp(2*Math.atan(.91/aspect)/rad,42,103));
  const ty=Math.tan(.5*fov*rad),tx=ty*aspect;
  // Aim between the near and far edges in angular space. Leave enough
  // headroom for a jump and the small sideways/fore-aft tracking movement.
  const pitch=d=>(Math.atan2(h+radius,d-reach)+Math.atan2(h-peak,d+reach))*.5;
  function centreRange(d){
    const a=pitch(d),cs=Math.cos(a),sn=Math.sin(a);
    let left=-.46,right=.46;
    for(const {forward,cross} of corners)for(const down of [h+radius,h-peak]){
      const depth=(d+forward)*cs+down*sn;
      if(Math.abs((d+forward)*sn-down*cs)>depth*ty*.86)return null;
      const half=depth*tx*.94-.09;
      left=Math.max(left,cross-half);right=Math.min(right,cross+half);
      if(left>right)return null;
    }
    return (left+right)/2;
  }
  let low=reach+.14,high=14;
  for(let k=0;k<18;k++){
    const mid=(low+high)/2;
    if(centreRange(mid)!==null)high=mid;else low=mid;
  }
  const arm=h/Math.tan(pitch(high)),offset=centreRange(high)??0;
  const x=width/2+(arm-high)*c-offset*s,y=length/2+(arm-high)*s+offset*c;
  return (dx,dy)=>{
    const d=arm+dx*c+dy*s;
    return {x:x+dx,y:y+dy,z:0,yaw:from.yaw,pitch:Math.atan2(h,d)/rad,
      fov,dist:Math.hypot(h,d)};
  };
}

// The recording is the clock. Smooth the subject before composing the view
// so impacts, pots and a change of fastest ball cannot whip the camera around.
export function planCamera(r,from,aspect,table={width:1.778,length:3.569,radius:.02619375}){
  const step=60,frames=[],ends=new Map();
  for(const e of r.events)if(e.kind==='pot'||e.kind==='out')ends.set(e.ball,e.ms??e.time_ms);
  const ids=Object.keys(r.paths);
  let peak=0;
  for(const path of Object.values(r.paths))for(const p of path)peak=Math.max(peak,p[2]||0);
  const frame=standingView(table,from,aspect,Math.min(.40,peak)+table.radius);
  function subject(t){
    let sum=0,x=0,y=0;
    for(const id of ids){
      const end=ends.get(id)??Infinity;
      if(t>=end)continue;
      const a=position(r,id,t),b=position(r,id,Math.min(t+80,end));
      const speed=Math.hypot(b[0]-a[0],b[1]-a[1])/.08;
      const priority=id==='cue' ? 1 : id===r.first ? .8 : 0;
      const w=(priority+Math.min(6,Math.pow(speed/1.1,3)))*ease((end-t)/210);
      x+=w*(a[0]-table.width/2);y+=w*(a[1]-table.length/2);sum+=w;
    }
    // Include the table centre at low speed so the last pot fades to neutral.
    const k=.09/Math.hypot(x,y,.78*(sum+.45));
    return [x*k,y*k];
  }
  const samples=[];
  for(let t=-360;t<=r.duration+420;t+=step)samples.push(subject(clamp(t+50,0,r.duration)));
  for(let i=6;i<samples.length-6;i++){
    let x=0,y=0;
    for(let j=-6;j<=6;j++){
      const w=(7-Math.abs(j))/49;
      x+=w*samples[i+j][0];y+=w*samples[i+j][1];
    }
    frames.push(frame(x,y));
  }
  // Hold the sight line through the cue's follow-through. On a short shot
  // reduce the travel instead of rushing the full move before the balls stop.
  const hold=360,rise=1740;
  const duration=clamp(r.duration-hold,0,rise),fraction=duration/rise;
  // Smoothstep the travel per second so very brief strokes barely move.
  const travel=fraction*fraction*fraction*(3-2*fraction);
  const plan={from,hold,duration,travel,frames,step,length:r.duration};
  plan.end=during(plan,r.duration);
  return plan;
}
export function during(plan,ms){
  if(ms<=plan.hold||!plan.duration)return plan.from;
  if(ms>=plan.length&&plan.end)return plan.end;
  const index=clamp(ms/plan.step,0,plan.frames.length-1),i=Math.floor(index);
  const left=plan.frames[i],right=plan.frames[i+1]||left;
  const focus=blend(left,right,index-i);
  const boom=f=>f.dist*Math.cos(f.pitch*rad);
  const reach=mix(boom(left),boom(right),index-i);
  const standing=left.dist*Math.sin(left.pitch*rad);
  const u=clamp((ms-plan.hold)/plan.duration,0,1);
  // Interpolate actual eye height and horizontal reach. Blending pitch and
  // distance independently can overshoot standing height after a masse.
  // A shared curve keeps the eye, the pullback and the lens in phase.
  const a=plan.from,w=plan.travel*ease(u),at=blend(a,focus,w);
  const arm=mix(boom(a),reach,w);
  const height=mix(a.dist*Math.sin(a.pitch*rad),standing,w);
  return {...at,dist:Math.hypot(arm,height),pitch:Math.atan2(height,arm)/rad};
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
