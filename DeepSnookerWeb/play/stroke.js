// The engine takes metres across/along the cloth, and clockwise degrees from +x.
// These are a layout and input policy, never a substitute for Room.step.
export const layout = {
  cue:[.415,1.445], red1:[.99,1.585],
  yellow:[1.1854,.737], green:[.5926,.737], brown:[.889,.737],
  blue:[.889,1.7845], pink:[.889,2.67675], black:[.889,3.245]
};
export const zone = {center:[1.205,1.64], radius:.13};
export const names = {red1:'红球',yellow:'黄球',green:'绿球',brown:'棕球',blue:'蓝球',pink:'粉球',black:'黑球'};
export const clamp = (n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export const wrap = a=>(a%360+360)%360;
export const bearing = (p,q)=>wrap(Math.atan2(q[1]-p[1],q[0]-p[0])*180/Math.PI);
export const distance = (p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
export const nextTarget = balls=>['red1','blue','yellow','green','brown','pink','black'].find(k=>balls[k]);

export function currentDrill(state){
  const initial=state?.setup;
  return state?.mode==='practice' && initial && Object.keys(initial).length===Object.keys(layout).length &&
    Object.entries(layout).every(([k,p])=>initial[k] && distance(initial[k],p)<1e-7);
}
export function aim(balls){
  const k=nextTarget(balls);
  return k?bearing(balls.cue,balls[k]):90;
}
export function power(u,max,linearMode=false){
  u=clamp(u,0,1);
  if(!u)return 0;
  if(linearMode)return .05+u*(max-.05);
  const linear=Math.min(1.5,max-.05);
  return Math.min(max,.05+linear*u+(max-.05-linear)*u**4);
}
export function travel(drive,max,linearMode=false){
  let lo=0,hi=1;
  for(let i=0;i<22;i++){
    const mid=(lo+hi)/2;
    if(power(mid,max,linearMode)<drive)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}
// A vertical stroke has less visible backswing. Drive still uses full travel.
export function backswing(u,elevation){
  return 110*clamp(u,0,1)*(1-.4*clamp((elevation-28)/55,0,1));
}
export function pullDistance(delta,span,touch){
  const dead=touch?8:4;
  return clamp((delta-dead)/Math.max(1,span-dead),0,1);
}
export function centered(){
  return {left_mm:0,up_mm:0,elevation_deg:1.5};
}
export function pose(angle,tip=centered()){
  return {azimuth_deg:wrap(angle),left_mm:tip.left_mm,up_mm:tip.up_mm,elevation_deg:tip.elevation_deg};
}
export function tipAt(left,up,limit){
  const n=Math.hypot(left,up);
  const scale=n<1e-8?0:Math.min(1,(limit-1e-6)/n);
  return {left_mm:left*scale,up_mm:up*scale};
}
export function angleAt(x,y,limit){
  const rad=Math.atan2(Math.max(0,116-y),Math.max(0,162-x));
  return clamp(Math.round(rad*1800/Math.PI)/10,0,limit);
}

// A local centre-line construction for aiming only. It never decides a hit,
// pot, final position, score or the actual motion of either ball.
export function guide(balls,angle,table){
  const [x,y]=balls.cue,rad=angle*Math.PI/180;
  const dx=Math.cos(rad),dy=Math.sin(rad),r=table.radius;
  const end=(v,a,max)=>Math.abs(a)<1e-9?Infinity:((a>0?max:0)-v)/a;
  let along=Math.min(end(x,dx,table.width),end(y,dy,table.length)),hit;
  for(const [k,[u,v]] of Object.entries(balls)){
    if(k==='cue')continue;
    const forward=(u-x)*dx+(v-y)*dy,side=(u-x)*dy-(v-y)*dx;
    if(forward<=0||Math.abs(side)>2*r)continue;
    const t=Math.max(0,forward-Math.sqrt(Math.max(0,4*r*r-side*side)));
    if(t<along){along=t;hit=k}
  }
  const contact=[x+along*dx,y+along*dy];
  if(!hit)return {contact};
  const [a,b]=balls[hit],vx=(a-contact[0])/(2*r),vy=(b-contact[1])/(2*r);
  const len=Math.max(0,Math.min(.92,end(a,vx,table.width),end(b,vy,table.length)));
  return {contact,hit,exit:[a+vx*len,b+vy*len]};
}

export function feedback(result){
  const {pots,state,start,first,points,foul}=result;
  if(foul)return foul+' · 可撤销重打';
  if(start.red1 && first==='red1' && pots.red1==='RM'){
    const inside=distance(state.balls.cue,zone.center)<=zone.radius;
    return '红球进中袋  +'+points+(inside?'　走位成功':'　母球未停进目标区');
  }
  if(points){
    const label=Object.keys(pots).map(k=>names[k]).join('、');
    return label+'入袋  +'+points+(nextTarget(state.balls)?'':'　清台');
  }
  if(!first)return '未碰到目标球';
  if(start.red1&&first!=='red1')return '先碰到'+names[first]+' · 可撤销重打';
  return '未进球 · 可继续或重试';
}
