// Studio, replay, film and the web table share one score. Coordinates in
// metres, event times in simulation milliseconds, audio times in seconds.
const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
const radius=.02619375;
function interval(ticks,t){
  let lo=0,hi=ticks.length-1;
  while(hi-lo>1){
    const m=(hi+lo)>>1;
    if(ticks[m]<=t)lo=m;else hi=m;
  }
  return lo;
}
function velocity(path,ticks,i){
  const j=clamp(i,0,ticks.length-2),scale=1000/Math.max(.01,ticks[j+1]-ticks[j]);
  return [(path[j+1][0]-path[j][0])*scale,(path[j+1][1]-path[j][1])*scale];
}
function motion(r,id,t){
  const path=r.paths[id],ticks=r.ticks;
  if(!path||ticks.length<2)return {point:r.start[id]||r.start.cue,speed:0,kick:0};
  const lo=interval(ticks,t);
  const a=velocity(path,ticks,lo-1),b=velocity(path,ticks,lo+1);
  return {point:path[lo],speed:Math.hypot(...a),kick:Math.hypot(b[0]-a[0],b[1]-a[1])};
}

// Only a real descent back to cloth produces a slate sound. Ignore sub-mm
// hops, pocket drops and the removed-ball sentinel, including on replays.
function landings(r,list){
  for(const [id,path] of Object.entries(r.paths)){
    const end=r.events.find(e=>e.ball===id&&['pot','out'].includes(e.kind))?.ms??Infinity;
    let peak=0;
    for(let i=1;i<path.length&&r.ticks[i]<end;i++){
      peak=Math.max(peak,path[i-1][2]||0);
      if(!(path[i][2]<=.00024))continue;
      if(peak>.0016&&path[i][2]>=-.0002){
        const dt=(r.ticks[i]-r.ticks[i-1])*.001;
        const impact=(id==='cue'&&r.cue_velocity?.[i-1]?.[2])||0;
        const speed=Math.max(-impact,(path[i-1][2]-path[i][2])/dt);
        if(speed>.095)list.push({kind:'land',time:r.ticks[i],speed,point:path[i]});
      }
      peak=0;
    }
  }
}
export function impacts(r,returnSounds){
  const offset=Math.hypot(r.action?.left_mm||0,r.action?.up_mm||0);
  const list=[{kind:'cue',time:0,point:r.start.cue,speed:r.initial_speed_m_s,offset}];
  const chutes=r.events.some(e=>e.kind==='pot')?returnSounds?.(r):null;
  for(const e of r.events){
    if(e.support||!['contact','rail','pot','out'].includes(e.kind))continue;
    const time=e.time_ms??e.ms;
    const a=motion(r,e.ball||e.balls[0],time);
    const speed=e.kind==='contact'?Math.max(a.kick,motion(r,e.balls[1],time).kick)
      :e.kind==='rail'?a.kick*.56:a.speed;
    if(speed<.026&&!['pot','out'].includes(e.kind))continue;
    const hit={kind:e.kind,time,tick:e.ms,point:a.point,speed,
      thin:1-clamp(speed/Math.max(.01,a.speed)),pocket:e.pocket};
    const prev=list.at(-1);
    // Multiple balls meeting in the same millisecond share a transient.
    // Preserve the next ripple in a pack, and never merge separate pots.
    if(prev.kind===hit.kind&&time-prev.time<2.5&&['rail','contact'].includes(e.kind)){
      prev.group=(prev.group||1)+1;prev.speed=Math.max(prev.speed,speed);
    }else list.push(hit);
  }
  landings(r,list);
  if(chutes?.length)list.push(...chutes);
  // A flat table has no net simulation. Keep the same three layers,
  // with conservative fall and run times estimated from pocket and speed.
  else if(returnSounds)for(const hit of list.filter(h=>h.kind==='pot')){
    const time=hit.time+152-38*clamp(hit.speed/3);
    list.push({...hit,kind:'wire',tick:undefined,time,speed:1.2+.24*hit.speed},
      {...hit,kind:'stop',tick:undefined,time:time+(hit.pocket?.endsWith('M')?616:824),speed:.39});
  }
  list.sort((a,b)=>a.time-b.time);
  // Bound the combined energy of overlapping transients in a break.
  for(let i=1;i<list.length;i++){
    let energy=1;
    for(let j=i-1;j>=0&&list[i].time-list[j].time<40;j--)
      energy+=Math.exp((list[j].time-list[i].time)/13);
    list[i].trim=1/Math.sqrt(energy);
  }
  return list;
}

// Each cut has its own room, peak level and attack. Trim other hits audible
// in the original takes and match their energy before changing dynamics.
const cuts=[
  [0,.142,.68],[.25,.137,.71],[.5,.038,.94],[.75,.073,.87],[1,.145,.82],
  [1.25,.099,.96],[1.5,.117,1],[1.75,.123,.98],[2,.121,.96],
  [2.25,.171,.81],[2.5,.171,.57],[2.75,.171,.96],[3,.38,.72]
];
export function sample(hit,index){
  const {speed,kind}=hit;
  const f=clamp(Math.log1p(speed)/Math.log(5.4)),tip=clamp((hit.offset||0)/14);
  const force=.028+.972*f**.77,thin=hit.thin||0;
  const direct=kind==='contact';
  let slot=0,volume,rate=1,filter;
  if(kind==='cue'){
    slot=speed<.85?index%2:speed<2.8?2+index%2:4;
    volume=.84*force;rate=.956+.057*f+.015*tip;filter=2400+9700*f+1900*tip;
  }else if(direct||kind==='stack'){
    // Same phenolic click at any speed. Harder hits excite more treble,
    // while soft cuts retain a short bright edge without a hollow knock.
    slot=speed<.46?5:speed<1.45?6:7+index%2;
    volume=(direct?1:.35)*force*(1-.12*thin);
    rate=.995+.015*f;filter=(direct?4100:2250)+f*11000;
  }else if(kind==='rail'||kind==='land'||kind==='out'){
    slot=kind==='land'?9:speed<.58?9:speed<1.7?10:11;
    volume=(kind==='rail'?.57:kind==='land'?.52:.38)*force;
    rate=(kind==='land'?.924:.947)+.073*f;
    filter=kind==='land'?750+780*f:1200+4200*f-360*thin;
  }else if(kind==='pot'){
    slot=12;volume=.19+.57*f;rate=.968+.041*f+(hit.pocket?.endsWith('M')?.022:0);
    filter=985+6800*f;
  }else{
    slot=12;volume=kind==='wire'?.31+.24*f:.36+.09*f;
    filter=kind==='wire'?3900:2450;rate=.976+.046*f;
  }
  let [offset,duration,match]=cuts[slot];
  if(kind==='pot')duration=.106;
  if(kind==='wire'){offset=3.106;duration=.146;match=.38}
  if(kind==='stop'){offset=3.253;duration=.123;match=.25}
  return {slot,offset,duration,volume:volume*match*(hit.trim??1),
    rate:rate+(index%7-3)*.004,filter};
}

export function voice(ctx,bank,master){
  const src=ctx.createBufferSource();
  src.buffer=bank;
  const gain=ctx.createGain(),pan=ctx.createStereoPanner?.()||ctx.createGain(),lp=ctx.createBiquadFilter();
  lp.type='lowpass';lp.Q.value=-3;
  src.connect(lp).connect(gain).connect(pan).connect(master);
  return {src,lp,gain,pan};
}

// A single stereo impulse per output bus. Keep the room on the dry samples
// quiet, then add unequal wall arrivals and a diffuse high-frequency rolloff.
const rooms=new WeakMap();
function room(ctx,master,venue){
  const previous=rooms.get(master);
  if(previous&&previous.venue===venue)return previous.node;
  previous?.node.disconnect();
  const [delay,length,amount]=({club:[.011,.25,.15],hall:[.018,.385,.21],
    theatre:[.029,.49,.176]})[venue]||[.012,.25,.09];
  const node=ctx.createConvolver(),hz=ctx.sampleRate;
  node.normalize=false;
  const ir=ctx.createBuffer(2,Math.ceil(length*hz),hz);
  let seed=13579;
  for(let k=0;k<2;k++){
    const a=ir.getChannelData(k);
    let memory=0;
    for(let i=Math.round(delay*hz);i<a.length;i++){
      seed=Math.imul(seed,1664525)+1013904223>>>0;
      const t=i/hz-delay;
      memory+=((seed/2147483648-1)-memory)*(.61-.46*t/length);
      a[i]=memory*amount*Math.min(1,t/.024)*Math.exp(-6*t/length)*Math.sqrt(145/(length*hz));
    }
    for(const [j,g] of [.75,-.44,.35,.29,-.19].entries())
      a[Math.floor(hz*(delay*(1+j*.63)+.0014*((3*j+2*k)%5)))]+=amount*g;
  }
  node.buffer=ir;node.connect(master);rooms.set(master,{node,venue});
  return node;
}

export function playImpact(ctx,master,node,scene,hit,at,index,p){
  const cut=sample(hit,index);
  const {src,lp,gain,pan}=node;
  const level=cut.volume*p.attenuation;
  src.playbackRate.value=cut.rate;
  lp.frequency.value=Math.min(ctx.sampleRate*.45,cut.filter*p.attenuation);
  if(pan.pan)pan.pan.value=p.pan;
  pan.connect(room(ctx,master,scene));
  const duration=cut.duration/cut.rate;
  gain.gain.setValueAtTime(level,at);
  gain.gain.setValueAtTime(level,at+duration*.66);
  gain.gain.linearRampToValueAtTime(0,at+duration-.0001);
  src.start(at,cut.offset,cut.duration);
  // Add the body of a second take under the click. Both parts travel
  // through the same spatial bus. Stopping the hit also stops its body.
  if(hit.kind==='wire'){
    const tail=ctx.createBufferSource(),level=ctx.createGain();
    tail.buffer=src.buffer;tail.playbackRate.value=.84+.15*clamp(hit.speed/2.3);
    level.gain.value=.30*cut.volume*p.attenuation;
    // The upper wire continues to vibrate after the ball moves away.
    tail.connect(level).connect(pan);tail.start(at+.043,4.27,.225);
    node.tail=tail;node.tailGain=level;
  }
  const leather=hit.kind==='pot'&&hit.speed>.65;
  if(hit.kind==='contact'||hit.kind==='cue'&&hit.offset>5||leather){
    const body=ctx.createBufferSource(),under=ctx.createGain();
    const ball=hit.kind==='contact';
    const [offset,len]=cuts[leather?11:ball?5+index%2:6];
    body.buffer=src.buffer;
    body.playbackRate.value=cut.rate*(ball?.992:.944);
    const weight=leather?.62*clamp((hit.speed-.65)/1.75):
      ball?.075+.085*clamp(hit.speed/3)+.055*clamp((hit.group||1)-1):.16;
    const strength=Math.max(.001,weight*(cut.slot===5?1:.78));
    under.gain.setValueAtTime(strength,at);
    under.gain.exponentialRampToValueAtTime(.001,at+.038);
    body.connect(under).connect(lp);node.body=body;
    body.start(at,offset,len);
  }
}
export function sampleSeed(result){
  return ((result.state?.version??0)*13+Math.round(result.initial_speed_m_s*17))%47;
}

// Two spatial beds plus a slip channel. Partition by screen position so that
// moving the camera or changing the fastest ball never switches a loop.
export const loops=[[3.75,.52,0],[3.75,.52,.241],[3.49,.25,0]];
export function rollSampler(clip){
  const ids=Object.entries(clip.paths).map(([id,path])=>({path,omega:clip.omega?.[id],
    end:clip.events.find(e=>e.ball===id&&['out','pot'].includes(e.kind))?.ms??Infinity}));
  return (t,project)=>{
    const mix=loops.map(()=>({energy:0,pan:0,rate:0,filter:0}));
    function add(k,p,weight,speed,hz){
      const e=weight*p.attenuation**2,m=mix[k];
      m.energy+=e;m.pan+=e*p.pan;m.rate+=e*speed;m.filter+=e*hz;
    }
    const ticks=clip.ticks;
    if(t>=0&&t<clip.duration&&ticks.length>1){
      const i=interval(ticks,t);
      for(const {path,omega,end} of ids){
        if(t>=end||path[i][2]>.00045||path[i][2]<-.0008)continue;
        const [vx,vy]=velocity(path,ticks,i);
        const speed=Math.hypot(vx,vy),w=omega?.[i];
        // Surface velocity at (0,0,-R) is (-R*wy, R*wx).
        const slip=w?Math.hypot(vx-radius*w[1],vy+radius*w[0]):0;
        if(speed<.028&&slip<.085)continue;
        const p=project(path[i]),u=clamp(speed/3.6),v=clamp((slip-.05)/3.7);
        const right=clamp(.5+.61*p.pan),load=clamp((speed-.025)/2.85)**1.46;
        add(0,p,(1-right)*load,.54+.78*u,760+1150*u);
        add(1,p,right*load,.58+.81*u,760+1150*u);
        add(2,p,v**1.45,.71+.51*v,935+3870*v);
      }
    }
    return mix.map(({energy,pan,rate,filter},k)=>energy>0?
      {gain:(k===2?.043:.054)*Math.sqrt(energy/(1+.37*energy)),
        pan:pan/energy,rate:rate/energy,filter:filter/energy}:
      {gain:0,pan:0,rate:.55,filter:600});
  };
}
export function loopVoice(node,k,at,phase=0){
  const {src}=node,[start,length,offset]=loops[k];
  src.loop=true;src.loopStart=start;src.loopEnd=start+length;
  src.start(at,start+(offset+phase)%length);
}
export function moveLoop(node,r,t,smoothing){
  node.gain.gain.setTargetAtTime(r.gain,t,smoothing);
  node.pan.pan?.setTargetAtTime(r.pan,t,smoothing);
  node.lp.frequency.setTargetAtTime(r.filter,t,smoothing);
  node.src.playbackRate.setValueAtTime(r.rate,t);
}

export function shotAudio(prefs,project,returnSounds){
  let ctx,master,bank,fetching,cache,volume=1;
  let cursor=0,sequence=0,queue=[],clip=null,readRoll=null,lastRoll=-100;
  const voices=new Set(),rolling=[];
  function preload(){
    if(bank||fetching)return fetching;
    fetching=(async()=>{
      try{
        if(!cache){
          const r=await fetch(new URL('./table.wav',import.meta.url),{priority:'low'});
          if(!r.ok)throw Error('HTTP '+r.status);
          cache=await r.arrayBuffer();
        }
        if(ctx)bank=await ctx.decodeAudioData(cache.slice(0));
      }catch(e){console.warn('台球音效暂不可用',e);cache=null}
      finally{fetching=null}
    })();
    return fetching;
  }
  function mix(){
    if(!ctx)return;
    volume=prefs.sound?prefs.volume/100:0;
    master.gain.setTargetAtTime(volume,ctx.currentTime,.01);
  }
  function unlock(){
    if(!prefs.sound)return;
    try{
      if(!ctx){
        ctx=new AudioContext({latencyHint:'interactive'});
        master=ctx.createGain();
        const limiter=ctx.createDynamicsCompressor();
        limiter.threshold.value=-5;limiter.knee.value=5;limiter.ratio.value=6;
        limiter.attack.value=.002;limiter.release.value=.13;
        master.connect(limiter).connect(ctx.destination);
        mix();
      }
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
      preload();
    }catch(e){console.warn('音频设备暂不可用',e)}
  }
  function source(){
    const node=voice(ctx,bank,master),{src,lp,gain,pan}=node;
    voices.add(node);
    src.onended=()=>{
      src.disconnect();node.body?.disconnect();lp.disconnect();gain.disconnect();
      if(!node.tail){voices.delete(node);pan.disconnect()}
    };
    return node;
  }
  function play(hit,at,index){
    if(!bank||!volume||ctx.state!=='running'||voices.size>=20)return;
    const node=source();
    playImpact(ctx,master,node,prefs.venue,hit,at,index,project(hit.point));
    if(node.tail)node.tail.onended=()=>{
      voices.delete(node);node.tail.disconnect();node.tailGain.disconnect();node.pan.disconnect();
    };
  }
  function endRoll(){
    for(const roll of rolling){
      if(!roll)continue;
      roll.gain.gain.setTargetAtTime(0,ctx.currentTime,.018);
      roll.src.stop(ctx.currentTime+.09);
    }
    rolling.length=0;
    // The web table can hand control back while a ball is still on the
    // chute. Its animation continues at real speed after the physics clock.
    while(cursor<queue.length){
      const hit=queue[cursor++];
      if(bank&&ctx.state==='running'&&hit.time>clip.duration&&['wire','stop','stack'].includes(hit.kind))
        play(hit,ctx.currentTime+(hit.time-clip.duration)*.001,sequence+cursor);
    }
  }
  function stop(){
    for(const node of voices){try{node.src.stop();node.body?.stop();node.tail?.stop()}catch{}}
    voices.clear();rolling.length=0;lastRoll=-100;
    rooms.get(master)?.node.disconnect();rooms.delete(master);
  }
  function reset(result,start=-1){
    stop();
    if(clip!==result){
      clip=result;queue=impacts(result,returnSounds);
      readRoll=rollSampler(result);sequence=sampleSeed(result);
    }
    cursor=0;
    while(cursor<queue.length&&queue[cursor].time<start)cursor++;
  }
  function schedule(t,rate){
    if(!ctx||!bank||!volume||ctx.state!=='running'||!clip||!(rate>0))return;
    while(cursor<queue.length&&queue[cursor].time<=t+24*rate){
      const hit=queue[cursor++];
      if(t-hit.time<Math.max(90,95*rate))play(hit,ctx.currentTime+Math.max(0,hit.time-t)/rate/1000,sequence+cursor);
    }
    if(t<0||t-lastRoll<22)return;
    lastRoll=t;
    readRoll(t,project).forEach((info,k)=>{
      const now=ctx.currentTime;
      if(!rolling[k]&&info.gain>.0005){
        const roll=rolling[k]=source();
        roll.gain.gain.value=0;roll.lp.frequency.value=info.filter;
        loopVoice(roll,k,now);
      }
      if(rolling[k])moveLoop(rolling[k],info,now,.020);
    });
  }
  function tick(t,rate){
    try{schedule(t,rate)}
    catch(error){stop();bank=null;console.warn('音频播放失败',error)}
  }
  async function audition(){
    unlock();
    if(!ctx)return;
    if(!bank)await preload();
    if(!bank||!prefs.sound||!prefs.audition)return;
    stop();const now=ctx.currentTime;
    ['cue','contact','rail','pot','wire','stop'].forEach((kind,i)=>
      play({kind,point:null,speed:[2,1.4,1.3,.8,1.55,.39][i]},now+[.01,.35,.84,1.29,1.45,2.12][i],i+2));
  }
  if(prefs.sound)preload();
  return {unlock,mix,stop,endRoll,tick,reset,audition};
}
