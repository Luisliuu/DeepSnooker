// The engine takes metres across/along the cloth, and clockwise degrees from +x.
export const names = {red1:'红球',yellow:'黄球',green:'绿球',brown:'棕球',blue:'蓝球',pink:'粉球',black:'黑球'};
for(let n=2;n<=15;n++)names['red'+n]='红球';
export const clamp = (n,lo,hi)=>Math.max(lo,Math.min(hi,n));
export const wrap = a=>(a%360+360)%360;
export const bearing = (p,q)=>wrap(Math.atan2(q[1]-p[1],q[0]-p[0])*180/Math.PI);
export const distance = (p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
export const nextTarget = balls=>Object.keys(balls).find(k=>k.startsWith('red'))||['blue','yellow','green','brown','pink','black'].find(k=>balls[k]);

export function aim(balls){
  const k=nextTarget(balls);
  return k?bearing(balls.cue,balls[k]):90;
}
export function power(u,max,linearMode=true){
  u=clamp(u,0,1);
  if(!u)return 0;
  // Start at the engine's minimum playable stroke. In fine mode the
  // sensitivity rises gradually from 55% to 145% of the linear setting.
  const strength=linearMode?u:u*(.55+.45*u);
  return Math.min(max,.05+strength*(max-.05));
}
export function travel(drive,max,linearMode=true){
  if(!drive)return 0;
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
  const action={azimuth_deg:wrap(angle),left_mm:tip.left_mm,up_mm:tip.up_mm,elevation_deg:tip.elevation_deg};
  if(tip.tip_crown_mm)action.tip_crown_mm=tip.tip_crown_mm;
  return action;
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
export function guide(balls,angle,table,minGap=0){
  const [x,y]=balls.cue,rad=angle*Math.PI/180;
  const dx=Math.cos(rad),dy=Math.sin(rad),r=table.radius;
  const end=(v,a,max)=>Math.abs(a)<1e-9?Infinity:((a>0?max:0)-v)/a;
  const rail=(v,a,max)=>end(v-r,a,max-2*r);
  let along=Math.max(0,Math.min(rail(x,dx,table.width),rail(y,dy,table.length))),hit;
  let second=Infinity;
  for(const [k,[u,v]] of Object.entries(balls)){
    if(k==='cue')continue;
    const forward=(u-x)*dx+(v-y)*dy,side=(u-x)*dy-(v-y)*dx;
    if(forward<=0||Math.abs(side)>2*r||(minGap&&Math.abs(side)===2*r))continue;
    const t=Math.max(0,forward-Math.sqrt(Math.max(0,4*r*r-side*side)));
    if(t<along){second=along;along=t;hit=k}
    else second=Math.min(second,t);
  }
  const contact=[x+along*dx,y+along*dy];
  if(!hit||(minGap&&second-along<=minGap))return {contact};
  const [a,b]=balls[hit],vx=(a-contact[0])/(2*r),vy=(b-contact[1])/(2*r);
  const len=Math.max(0,Math.min(.92,end(a,vx,table.width),end(b,vy,table.length)));
  return {contact,hit,exit:[a+vx*len,b+vy*len]};
}

// Measure draw along the actual stroke line only between first contact and
// the next cue-ball impact. A cushion rebound is not backspin.
export function drawDistance(result){
  const rad=result.action.azimuth_deg*Math.PI/180;
  const impacts=result.events.filter(e=>e.kind==='rail'&&e.ball==='cue'||
    e.kind==='contact'&&e.balls.includes('cue')&&!e.support);
  const hit=impacts.find(e=>e.kind==='contact');
  if(!hit)return 0;
  const end=impacts.find(e=>e.ms>hit.ms)?.ms??result.duration;
  let ahead=-Infinity,back=0;
  for(const [i,t] of result.ticks.entries()){
    if(t<hit.ms)continue;
    if(t>end)break;
    const [x,y]=result.paths.cue[i];
    const projected=x*Math.cos(rad)+y*Math.sin(rad);
    ahead=Math.max(ahead,projected);
    back=Math.max(back,ahead-projected);
  }
  return back;
}

export function feedback(result){
  const {pots,state,start,first,points,foul}=result;
  const returned=[...new Set([...Object.keys(pots||{}),...(result.off_table||[])])]
    .filter(id=>id!=='cue'&&!id.startsWith('red')&&state.balls?.[id]);
  if(returned.length){
    const label=returned.map(id=>names[id]).join('、')+'已回点';
    return foul?foul+' · '+label:label+' · +'+points+' 分';
  }
  if(foul)return foul+' · 可撤回重打';
  if(!nextTarget(start)){
    const count=result.events.filter(e=>e.kind==='rail'&&e.ball==='cue').length;
    return '母球初速 '+result.initial_speed_m_s.toFixed(2)+' m/s · 触库 '+count+' 次';
  }
  if(state.preset==='longpot'&&points){
    const offset=distance(state.balls.cue,start.red1)*100;
    return '长台进球 · 母球距红球原位 '+offset.toFixed(1)+' 厘米';
  }
  if(['lineup','pink_t','around_black','cushions'].includes(state.preset)&&points){
    const remaining=Object.keys(state.balls).filter(id=>id.startsWith('red')).length;
    return '红球入袋 · '+(remaining?'剩余 '+remaining+' 颗红球':'红球已清完');
  }
  if(state.preset==='jump')return '母球腾空高度 '+Math.max(...result.paths.cue.map(p=>(p[2]||0)*1000)).toFixed(1)+' mm';
  if(state.preset==='rail'||state.preset==='bridge'){
    const angle=result.clearance.effective_deg.toFixed(1);
    return '实际仰角 '+angle+'° · '+(first==='red1'?'先碰红球':'未先碰红球');
  }
  if(state.preset==='line')return '台面剩余 '+Object.keys(state.balls).filter(k=>k.startsWith('red')).length+' 颗红球';
  if(state.preset==='pack'){
    const spread=Object.keys(start).filter(k=>k.startsWith('red')&&(!state.balls[k]||distance(start[k],state.balls[k])>.2));
    return spread.length+' 颗红球移动超过 20 厘米或入袋';
  }
  if(state.preset==='freeball'||state.preset==='masse')return first==='red1'?'解球成功 · 首碰红球':'未先碰红球 · 可重试';
  if(state.preset==='draw'&&first==='red1'&&result.paths?.cue){
    const back=drawDistance(result);
    return back>.001?'沿击球方向回拉约 '+(back*100).toFixed(1)+' 厘米':'母球未回拉 · 试试更低的打点';
  }
  if(points){
    const label=Object.keys(pots).map(k=>names[k]).join('、');
    return label+'入袋  +'+points+(nextTarget(state.balls)?'':'　清台');
  }
  if(!first)return '未碰到目标球';
  return '未进球 · 可继续或撤回';
}
