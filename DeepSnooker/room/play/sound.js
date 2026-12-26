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
  const lo=t>=ticks[ticks.length-1]?ticks.length-1:interval(ticks,t);
  const a=velocity(path,ticks,lo-1),b=velocity(path,ticks,lo);
  return {point:path[lo],speed:Math.hypot(...a),kick:Math.hypot(b[0]-a[0],b[1]-a[1])};
}

// A ball can be stationary against the pocket back long before the pot
// is registered. On older recordings walk back to the last supported frame.
function pocketEntry(r,e,drop){
  const tick=e.ms??e.time_ms;
  const jaw=r.events.some(b=>{
    if(b.kind!=='rail'||b.ball!==e.ball||b.surface==='straight')return false;
    const dt=tick-(b.ms??b.time_ms);
    return dt>=0&&dt<=225;
  });
  let speed=e.entry_m_s;
  const path=r.paths[e.ball];
  if(speed==null&&path&&r.ticks.length>1){
    let i=interval(r.ticks,tick);
    while(i>0&&path[i][2]<0)i--;
    speed=Math.hypot(...velocity(path,r.ticks,i-1));
  }
  // Only an unobstructed hit on the pocket back has an early punch.
  const back=jaw?null:e.back_ms;
  return {speed:speed??drop.speed,jaw,miss:e.mouth_offset_mm??0,dropTime:e.time_ms??tick,
    tick:back??tick,time:back??e.time_ms??tick};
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
  const list=[{kind:'cue',time:0,point:r.start.cue,speed:r.initial_speed_m_s??motion(r,'cue',0).speed,offset}];
  const chutes=r.events.some(e=>e.kind==='pot')?returnSounds?.(r):null;
  for(const e of r.events){
    if(e.support||!['contact','rail','pot','out'].includes(e.kind))continue;
    const time=e.time_ms??e.ms;
    const tick=e.ms??time;
    const a=motion(r,e.ball||e.balls[0],tick);
    // New records carry the solver's actual local velocity components.
    // Older replays only have positions sampled either side of the hit.
    let speed=e.normal_m_s;
    if(speed==null){
      speed=e.kind==='contact'?Math.max(a.kick,motion(r,e.balls[1],tick).kick)
        :e.kind==='rail'?a.kick*.56:a.speed;
    }
    if(e.kind==='contact')speed=Math.max(speed,e.normal_impulse_m_s??0);
    const approach=e.tangent_m_s==null?a.speed:Math.hypot(speed,e.tangent_m_s);
    const tangent=e.tangent_m_s??Math.sqrt(Math.max(0,approach**2-speed**2));
    if(speed<.026&&!['pot','out'].includes(e.kind))continue;
    const hit={kind:e.kind,time,tick:e.ms,point:a.point,speed,
      thin:1-clamp(speed/Math.max(.01,approach)),tangent,surface:e.surface,pocket:e.pocket};
    if(e.kind==='pot')Object.assign(hit,pocketEntry(r,e,a));
    const prev=list.at(-1);
    // Multiple balls meeting in the same millisecond share a transient.
    // Preserve the next ripple in a pack, and never merge separate pots.
    if(prev.kind===hit.kind&&time-prev.time<2.5&&['rail','contact'].includes(e.kind)){
      prev.group=(prev.group||1)+1;
      if(speed>prev.speed)Object.assign(prev,{speed,point:hit.point,thin:hit.thin,tangent,surface:hit.surface});
    }else list.push(hit);
  }
  landings(r,list);
  if(chutes?.length)list.push(...chutes);
  // A flat table has no net simulation. Keep the same three layers,
  // with conservative fall and run times estimated from pocket and speed.
  else if(returnSounds)for(const hit of list.filter(h=>h.kind==='pot')){
    const time=hit.dropTime+152-38*clamp(hit.speed/3);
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

// Slots 0..26 in make_sounds.py occupy 200 ms each (the wire spans two).
// Adjacent velocity layers are level-matched offline. Equal-power mixing
// keeps a slow change of speed from abruptly switching the recording.
export const slotSeconds=.2;
export function sample(hit,index=0){
  const {kind}=hit,speed=Math.max(0,hit.speed??0);
  const f=clamp(Math.log1p(speed)/Math.log(5.4)),tip=clamp((hit.offset||0)/14);
  const force=.018+.982*f**.78,thin=clamp(hit.thin||0),variant=index%2;
  const layers=[];
  const add=(slot,weight=1)=>{if(weight>.0001)layers.push({slot,weight})};
  function blend(first,stride,anchors,value=speed){
    let k=0;
    while(k<anchors.length-2&&value>anchors[k+1])k++;
    const u=clamp((value-anchors[k])/(anchors[k+1]-anchors[k]));
    const angle=u*Math.PI/2;
    add(first+stride*k,Math.cos(angle));
    add(first+stride*(k+1),Math.sin(angle));
  }
  let volume,rate,filter;
  if(kind==='cue'){
    blend(variant,2,[.22,1.48,3.9]);
    add(16,.18*tip);
    volume=.84*force;rate=.959+.071*f+.019*tip;filter=2250+9530*f+1900*tip;
  }else if(kind==='contact'){
    blend(6+variant,2,[.08,1.07,3.45]);
    volume=force*(1-.14*thin);
    rate=.976+.047*f;filter=3200+11600*f-520*thin;
    // A pack shares a single onset. Add a quieter, different take to it.
    if(hit.group>1)add(6+(1-variant),Math.min(.32,.10*(hit.group-1)));
  }else if(kind==='rail'){
    blend(12,1,[.14,.95,2.05,3.85]);
    const jaw=hit.surface==='middle'||hit.surface==='corner';
    add(16,.13*thin*clamp((hit.tangent??0)/2.5));
    volume=(.043+.125*f*f)*force*(1-.23*thin)*(jaw?1.48:1);
    rate=.948+.095*f+(jaw?.039:0);
    filter=625+1770*f*f+250*thin+(jaw?570:0);
  }else if(kind==='pot'){
    const middle=hit.pocket?.endsWith('M');
    // Centre-line entries load the leather in a single pulse. A rattle
    // already has its own jaw impacts and ends in a much softer catch.
    const centre=1-clamp(((hit.miss??0)-5)/(middle?21:30));
    const drive=clamp((speed-1.12)/2.23);
    const punch=hit.jaw?0:centre*drive*drive*(3-2*drive);
    blend(middle?21:19,1,[0,1],punch);
    volume=.115+.15*f+(middle?.72:.59)*punch**1.55;
    if(hit.jaw)volume*=.74;
    rate=.951+.055*f+(middle?.012:0);
    filter=1400+980*f+1840*punch;
  }else if(kind==='wire'){
    add(23);volume=.039+.058*f;rate=.928+.128*f;filter=1570+1410*f;
  }else if(kind==='stack'){
    add(26);volume=.054+.16*force;rate=.967+.052*f;filter=2300+2310*f;
  }else if(kind==='stop'){
    add(25);volume=.032+.085*force;rate=.94+.088*f;filter=1210+1190*f;
  }else{
    const land=kind==='land';
    add(land?17:18);volume=(land?.22:.30)*force;
    rate=.929+.117*f;filter=(land?780:1160)+1740*f;
  }
  const slot=layers.reduce((a,b)=>a.weight>b.weight?a:b).slot;
  return {slot,layers,duration:slot===23?.4:slotSeconds,volume:volume*(hit.trim??1),
    rate:rate+(index%7-3)*.0035,filter};
}

export function voice(ctx,bank,master){
  const src=ctx.createBufferSource();
  src.buffer=bank;
  const gain=ctx.createGain(),pan=ctx.createStereoPanner?.()||ctx.createGain(),lp=ctx.createBiquadFilter();
  lp.type='lowpass';lp.Q.value=-3;
  lp.connect(gain).connect(pan).connect(master);
  return {src,lp,gain,pan,extra:[]};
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
  const hz=Math.min(ctx.sampleRate*.45,cut.filter*p.attenuation);
  lp.frequency.setValueAtTime(hz,at);
  // Let the pressure pulse through first. The rail body decays with much
  // less treble than the slap, most noticeably under hard compression.
  if(hit.kind==='rail'){
    lp.frequency.setValueAtTime(hz,at+.004);
    lp.frequency.exponentialRampToValueAtTime(Math.min(hz,385+.11*hz),at+.032);
  }
  if(pan.pan)pan.pan.value=p.pan;
  pan.connect(room(ctx,master,scene));
  const duration=cut.duration/cut.rate;
  gain.gain.setValueAtTime(level,at);
  gain.gain.setValueAtTime(level,at+duration*.76);
  gain.gain.linearRampToValueAtTime(0,at+duration-.0001);
  // All layers share the same filter, panner and lifetime, even on seek.
  for(const [i,{slot,weight}] of cut.layers.entries()){
    const part=i?ctx.createBufferSource():src;
    if(i){part.buffer=src.buffer;node.extra.push(part)}
    part.playbackRate.value=cut.rate;
    if(weight===1)part.connect(lp);
    else{
      const mix=ctx.createGain();mix.gain.value=weight;
      part.connect(mix).connect(lp);
    }
    part.start(at,slot*slotSeconds,cut.duration);
  }
}
export function sampleSeed(result){
  return ((result.state?.version??0)*13+Math.round((result.initial_speed_m_s??0)*17))%47;
}

// Two spatial beds plus a slip channel. Partition by screen position so that
// moving the camera or changing the fastest ball never switches a loop.
export const loops=[[5.4,1.8,0],[5.4,1.8,.853],[7.2,.8,0]];
export function rollSampler(clip){
  const ids=Object.entries(clip.paths).map(([id,path])=>({path,omega:clip.omega?.[id],slipSpeed:clip.slip_m_s?.[id],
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
      for(const {path,omega,slipSpeed,end} of ids){
        if(t>=end||path[i][2]>.00045||path[i][2]<-.0008)continue;
        const [vx,vy]=velocity(path,ticks,i);
        const speed=Math.hypot(vx,vy),w=omega?.[i];
        // Surface velocity at (0,0,-R) is (-R*wy, R*wx).
        const slip=slipSpeed?.[i]??(w?Math.hypot(vx-radius*w[1],vy+radius*w[0]):0);
        if(speed<.028&&slip<.085)continue;
        const p=project(path[i]),u=clamp(speed/3.6),v=clamp((slip-.05)/3.7);
        // Keep the nap soft and unpitched even at walking speed. Sliding
        // replaces part of the rolling energy rather than doubling it.
        const right=clamp(.5+.61*p.pan),load=clamp((speed-.028)/3.13)**2.3*(1-.66*v);
        add(0,p,(1-right)*load,.82+.42*u,720+1050*u);
        add(1,p,right*load,.85+.43*u,720+1050*u);
        if(slip>.085)add(2,p,v**1.9,.87+.35*v,1060+2250*v);
      }
    }
    return mix.map(({energy,pan,rate,filter},k)=>energy>0?
      {gain:(k===2?.004:.0027)*Math.sqrt(energy/(1+.61*energy)),
        pan:pan/energy,rate:rate/energy,filter:filter/energy}:
      {gain:0,pan:0,rate:.55,filter:600});
  };
}
export function loopVoice(node,k,at,phase=0){
  const {src}=node,[start,length,offset]=loops[k];
  src.connect(node.lp);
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
      for(const part of node.extra)part.disconnect();
      src.disconnect();lp.disconnect();gain.disconnect();pan.disconnect();voices.delete(node);
    };
    return node;
  }
  function play(hit,at,index){
    if(!bank||!volume||ctx.state!=='running'||voices.size>=20)return;
    const node=source();
    playImpact(ctx,master,node,prefs.venue,hit,at,index,project(hit.point));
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
    for(const node of voices)for(const part of [node.src,...node.extra]){
      try{part.stop()}catch{/* A failed start has nothing to stop. */}
    }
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
      if(!rolling[k]&&info.gain>.00002){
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
    if(ctx.state!=='running')await ctx.resume().catch(()=>{});
    if(!bank)await preload();
    if(!bank||!prefs.sound||!prefs.audition)return;
    stop();const now=ctx.currentTime;
    // Compare light, medium and firm cushions without changing the
    // listener, room or volume. Also let the nap play on its own.
    const roll=source();
    loopVoice(roll,0,now);
    roll.gain.gain.setValueAtTime(0,now);
    roll.gain.gain.linearRampToValueAtTime(.002,now+.12);
    roll.gain.gain.linearRampToValueAtTime(0,now+1.39);
    roll.lp.frequency.value=1450;
    roll.src.playbackRate.setValueAtTime(1.19,now);
    roll.src.playbackRate.linearRampToValueAtTime(.86,now+1.39);
    roll.src.stop(now+1.4);
    for(const [kind,speed,delay,details] of [
      ['cue',2.65,.01],['contact',1.65,.48],
      ['rail',.32,1.42],['rail',1.38,1.95],['rail',3.55,2.48],
      ['pot',.7,3.15,{pocket:'RT'}],
      ['rail',1.32,3.74,{surface:'middle'}],['rail',1.79,3.77,{surface:'middle'}],
      ['pot',3.35,3.86,{pocket:'RM',jaw:true}],
      ['pot',3.35,4.57,{pocket:'RM'}],['wire',1.55,4.76],['stop',.44,5.37]
    ])play({kind,point:null,speed,...details},now+delay,3);
  }
  if(prefs.sound)preload();
  return {unlock,mix,stop,endRoll,tick,reset,audition};
}
