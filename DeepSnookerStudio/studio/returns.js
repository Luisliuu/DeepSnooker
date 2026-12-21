// Continuation of the recorded pot in Studio world coordinates (metres, Y up).
// No wall-clock or renderer dependency. Rewinding and offline video sample
// the same fixed-step solution. Coefficients below are visual estimates.
const gravity=9.81,dt=.002,step=dt*1000;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const blend=t=>clamp(t)**2*(3-2*clamp(t));
export const radius=.02619375;
const gap=2*radius+.00012;
const wire=.00385,halfTrack=.021;
const support=Math.sqrt((radius+wire)**2-halfTrack**2);
// A ball spans two wires. Rolling occurs about the chord through the
// contacts, so its effective rolling radius is smaller than its radius.
const rollingRadius=radius*support/(radius+wire);
const grade=.04,slope=Math.hypot(1,grade);
const inertia=1+.4*(radius/rollingRadius)**2;
const rotation=d=>d*slope/rollingRadius;
export const netTop=-.018,hoopY=-.142;

export function chute([z,x,r,i,s]){
  const corner=i!==0,code=(s>0?'R':'L')+(corner?(i>0?'T':'B'):'M');
  const baseX=x+.061*i,baseZ=s*(corner?1.015:1.022);
  const extent=corner?(i>0?.505:.367):.31,sign=corner?-i:1;
  const stop=extent-.036,capacity=Math.floor((stop-.015)/gap)+1;
  // Both the mesh and the rolling constraint use this same centre line.
  const axis=f=>f*(1.56-.56*f);
  const center=f=>[x+(baseX-x)*axis(f),z+(baseZ-z)*axis(f)];
  const track=d=>-.221-grade*d;
  // Slide out the end of the wire pair on unusually crowded practice shots.
  const extension=n=>Math.max(0,n-capacity)*gap;
  return {code,x,z,r,sign,baseX,baseZ,center,track,extent,stop,capacity,extension,wire,halfTrack,grade,slope}
}

const onWire=(c,d)=>[c.baseX+c.sign*d,c.track(d)+support,c.baseZ];
function entrance(clip,event,L,W){
  const ticks=clip.ticks,idx=ticks.indexOf(event.ms);
  const path=clip.paths[event.ball];
  const p=path[idx],j=Math.max(0,idx-1);
  const inv=1000/Math.max(1,event.ms-ticks[j]);
  // The engine stops integrating at one radius below the bed. Estimate
  // incoming velocity on the live side of that sample, before spin is reset.
  return {x:p[1]-L,y:p[2]+radius,z:p[0]-W,
    vx:(p[1]-path[j][1])*inv,vz:(p[0]-path[j][0])*inv,
    vy:Math.min(-.22,(p[2]-path[j][2])*inv),d:0,v:0,angle:0}
}

// A flexible, moving constraint. The ball can cross the bag freely until
// it loads a strand. The reaction redirects it through the fixed outlet.
function throughNet(b,c,load){
  b.vy-=gravity*dt;
  const y=b.y+b.vy*dt;
  const f=clamp((netTop-y)/(netTop-hoopY));
  const [cx,cz]=c.center(f);
  let x=b.x+b.vx*dt,z=b.z+b.vz*dt;
  const dx=x-cx,dz=z-cz,dist=Math.hypot(dx,dz)||1e-9;
  const clearance=(c.r-radius-.002)*(1-blend(f*1.1));
  const limit=clearance+.006*Math.sin(Math.PI*f);
  if(dist>limit){
    const nx=dx/dist,nz=dz/dist;
    const speed=(dist-limit)/dt;
    const horizontal=Math.hypot(b.vx,b.vz);
    // The finite mass of the bag absorbs the normal component. A small
    // elastic allowance is permitted only between the two fixed bindings.
    const flex=.010*Math.sin(Math.PI*f);
    const excess=Math.min(dist-limit,flex);
    const shift=dist-limit-excess;
    x-=nx*shift;z-=nz*shift;
    const impulse=Math.min(4.5,speed*.48+excess*125);
    load[0]+=nx*impulse;load[1]+=impulse;load[2]+=nz*impulse;
    const k=(1.56-1.12*f)/(netTop-hoopY);
    const tangentX=(c.baseX-c.x)*k,tangentZ=(c.baseZ-c.z)*k;
    const ratio=1/(1+tangentX**2+tangentZ**2);
    const down=Math.max(0,-b.vy);
    const along=clamp((down+b.vx*tangentX+b.vz*tangentZ)*ratio,.08,2.25);
    const grip=clamp(.055+dt*impulse*14);
    b.vy+=(down-along)*grip;
    b.vx+=(along*tangentX-b.vx)*grip;
    b.vz+=(along*tangentZ-b.vz)*grip;
    const loss=Math.min(.5,horizontal*.15);
    b.vx-=nx*impulse*loss;b.vz-=nz*impulse*loss
  }
  const throat=blend((f-.68)/.32);
  b.x=x+(c.baseX-x)*throat;b.z=z+(c.baseZ-z)*throat;
  b.vx*=1-throat;b.vz*=1-throat;
  b.y=y;
  if(y<=hoopY){
    b.x=c.baseX;b.z=c.baseZ;b.exit=true;
    b.v=Math.min(.48,.17-.16*b.vy)
  }
}

function roll(b,c,limit){
  if(!b.landed){
    b.vy-=gravity*dt;b.y+=b.vy*dt;
    if(b.y>c.track(0)+support)return;
    b.landed=true;b.vy*=-.19;
    b.y=c.track(0)+support
  }
  // Solid sphere on a shallow incline. Friction opposes rolling and
  // the stop or the preceding stationary ball absorbs each rebound.
  const resistance=.009;
  b.v+=gravity*dt*(grade/inertia-Math.sign(b.v)*resistance)/(slope*slope);
  b.d=Math.max(0,b.d+b.v*dt);
  if(b.d===0)b.v=Math.abs(b.v)*.15;
  if(b.d>=limit){
    b.d=limit;
    if(Math.abs(b.v)<.038)b.v=0;
    else b.v*=-.16
  }
  b.angle=rotation(b.d);
  const [x,y,z]=onWire(c,b.d);
  b.x=x;b.z=z;
  b.vy-=gravity*dt;b.y+=b.vy*dt;
  if(b.y<y){b.y=y;b.vy=b.vy<-.11?-b.vy*.17:0}
  b.still=b.v===0&&b.vy===0&&b.d===limit
}

// Three coupled displacement modes (two sway axes and vertical stretch).
// Shared by all balls in this net. Both bindings stay fixed in the vertex shader.
function shake(net,load){
  for(let k=0;k<3;k++){
    net.v[k]+=dt*(load[k]*(k===1?6:8)-1225*net.x[k]-23*net.v[k]);
    net.x[k]=clamp(net.x[k]+net.v[k]*dt,-.016,.016)
  }
}

function simulate(c,events,parked,extra,clip,L,W){
  const start=events[0].ms,particles=events.map(e=>entrance(clip,e,L,W));
  const net={x:[0,0,0],v:[0,0,0]},frames=[],sounds=[];
  const limit=c.stop+extra-parked*gap;
  let stop=0;
  for(let ms=start;ms<=events.at(-1).ms+5000;ms+=step){
    const load=[0,0,0],row=[];
    let all=true,front=null;
    for(const [i,b] of particles.entries()){
      const age=ms-events[i].ms;
      if(age<0){all=false;break}
      if(age>=step&&!b.still){
        if(!b.exit)throughNet(b,c,load);
        else if(!front||front.d>=gap){
          // Listen to transitions in this very simulation, including a shorter
          // run when there are already balls waiting in the chute.
          const landed=b.landed,velocity=b.v,vertical=b.vy;
          roll(b,c,Math.min(limit-i*gap,front?front.d-gap:Infinity));
          const point=[b.z+W,b.x+L,b.y];
          if(!landed&&b.landed)sounds.push({kind:'wire',time:ms,speed:Math.abs(vertical),point});
          if(velocity>.08&&b.v<=0)
            sounds.push({kind:parked+i?'stack':'stop',time:ms,speed:velocity,point});
          if(front&&!front.still)b.still=false
        }else{
          b.vy-=gravity*dt;b.y+=b.vy*dt
        }
        if(front&&!b.landed){
          // Two closely spaced arrivals queue vertically until the
          // leading ball has cleared the elbow.
          const d2=(front.x-b.x)**2+(front.z-b.z)**2;
          if(d2<gap**2){
            const above=front.y+Math.sqrt(gap**2-d2);
            if(b.y<above){b.y=above;b.vy=Math.max(b.vy,front.vy)}
          }
        }
      }
      front=b;
      if(!b.still)all=false;
      row.push([b.x,b.y,b.z,b.angle])
    }
    shake(net,load);
    frames.push({row,flex:[...net.x]});
    stop=ms;
    if(all&&Math.hypot(...net.x)<.00003)break
  }
  return {start,stop,frames,events,c,sounds}
}

function parking(caught,chutes,groups){
  const counts={},balls={},extra={};
  for(const [,code] of caught)counts[code]=(counts[code]||0)+1;
  for(const [code,c] of chutes){
    extra[code]=c.extension((counts[code]||0)+(groups?.get(code)?.length||0))
  }
  const placed={};
  for(const [id,code] of caught){
    const c=chutes.get(code);if(!c)continue;
    const n=placed[code]||0;placed[code]=n+1;
    const d=c.stop+extra[code]-n*gap;
    balls[id]=[...onWire(c,d),-c.sign*rotation(d)]
  }
  return {counts,balls,extra}
}

export function collection(spec,L,W){
  const chutes=new Map(spec.pockets.map(p=>{const c=chute(p);return [c.code,c]}));
  const cache=new WeakMap();
  function solve(clip){
    if(cache.has(clip))return cache.get(clip);
    const groups=new Map();
    for(const e of clip.events||[])if(e.kind==='pot'&&chutes.has(e.pocket)){
      if(!groups.has(e.pocket))groups.set(e.pocket,[]);
      groups.get(e.pocket).push(e)
    }
    const {counts,balls,extra}=parking(clip.caught_start||[],chutes,groups);
    const runs=[];
    for(const [key,events] of groups){
      runs.push(simulate(chutes.get(key),events,counts[key]||0,extra[key],clip,L,W))
    }
    const duration=Math.max(clip.duration||0,...runs.map(v=>v.stop+180));
    const result={balls,runs,extra,duration};
    cache.set(clip,result);return result
  }
  function sample(clip,time,caught=[]){
    const {balls,extra,runs=[]}=clip?solve(clip):parking(caught,chutes);
    const poses={...balls},nets={},loads={};
    for(const {c,events,frames,start} of runs){
      if(time<start)continue;
      const tick=Math.min((time-start)/step,frames.length-1),i=Math.floor(tick);
      const a=frames[i],b=frames[i+1]||a;
      const lerp=(u,v)=>u.map((x,k)=>x+(v[k]-x)*(tick-i));
      nets[c.code]=lerp(a.flex,b.flex);
      for(const [j,e] of events.entries()){
        if(time<e.ms)break;
        const prev=a.row[j]||b.row[j],next=b.row[j]||prev;
        const [x,y,z,angle]=lerp(prev,next);
        poses[e.ball]=[x,y,z,-c.sign*angle];
        if(y>hoopY-radius&&y<netTop+radius)(loads[c.code]??=[]).push(poses[e.ball])
      }
    }
    return {poses,nets,loads,extra}
  }
  return {chutes,solve,sample,sounds:clip=>solve(clip).runs.flatMap(run=>run.sounds),duration:clip=>clip?solve(clip).duration:0}
}
