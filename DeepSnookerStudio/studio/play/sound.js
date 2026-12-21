// Studio and Web play share this mixer and the bundled recordings.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));

// World-space velocity from the samples on each side of an impact. Ignore the
// interval spanning the collision so glancing hits do not sound like full hits.
function motion(r,id,t){
  const path=r.paths[id],ticks=r.ticks;
  if(!path||ticks.length<2)return {point:r.start[id]||r.start.cue,speed:0,kick:0};
  let lo=0,hi=ticks.length-1;
  while(hi-lo>1){
    const m=(hi+lo)>>1;
    if(ticks[m]<=t)lo=m;else hi=m;
  }
  const v=i=>{
    const j=clamp(i,0,ticks.length-2),dt=Math.max(.01,ticks[j+1]-ticks[j]);
    return [0,1].map(k=>(path[j+1][k]-path[j][k])*1000/dt);
  };
  const a=v(lo-1),b=v(hi);
  return {point:path[lo],speed:Math.hypot(...a),kick:Math.hypot(b[0]-a[0],b[1]-a[1])};
}
export function impacts(r){
  const list=[{kind:'cue',time:0,point:r.start.cue,speed:r.initial_speed_m_s}];
  for(const e of r.events){
    if(e.support||!['contact','rail','pot'].includes(e.kind))continue;
    const time=e.time_ms??e.ms;
    const a=motion(r,e.ball||e.balls[0],time);
    const speed=e.kind==='contact'?Math.max(a.kick,motion(r,e.balls[1],time).kick)
      :e.kind==='rail'?a.kick*.56:a.speed;
    if(speed<.026&&e.kind!=='pot')continue;
    const hit={kind:e.kind,time,tick:e.ms,point:a.point,speed};
    const prev=list.at(-1);
    if(prev.kind===hit.kind&&time-prev.time<12){
      // A tight group has one onset. Keep that onset on the first frame
      // even when a later, louder contact determines the mix level.
      prev.speed=Math.max(prev.speed,speed);
    }else list.push(hit);
  }
  return list;
}
export function sample(hit,index){
  const {speed,kind}=hit;
  const force=clamp(Math.log1p(speed)/Math.log(5.4),0,1);
  const slot=kind==='cue'?(speed<.85?index%2:2+index%3):
    kind==='contact'?5+index%4:kind==='rail'?9+index%3:12;
  const base={cue:.86,contact:.98,rail:.53,pot:.54}[kind];
  return {slot,volume:base*(kind==='pot' ? .6+.4*force:.085+.915*force**.72),
    rate:.973+.047*force+(index%5-2)*.006,filter:3400+force*12500};
}

export function voice(ctx,bank,master){
  const src=ctx.createBufferSource();
  src.buffer=bank;
  const gain=ctx.createGain(),pan=ctx.createStereoPanner?.()||ctx.createGain(),lp=ctx.createBiquadFilter();
  lp.type='lowpass';lp.Q.value=-3;
  src.connect(lp).connect(gain).connect(pan).connect(master);
  return {src,lp,gain,pan};
}

// The live and offline graphs use identical cuts, filters and early reflections.
export function playImpact(ctx,master,node,scene,hit,at,index,p){
  const {slot,rate,filter,volume:level}=sample(hit,index);
  const {src,lp,gain,pan}=node;
  src.playbackRate.value=rate;
  gain.gain.value=level*p.attenuation;
  lp.frequency.value=Math.min(ctx.sampleRate*.45,filter*p.attenuation);
  if(pan.pan)pan.pan.value=p.pan;
  // The original recordings contain their room tails. Add one quiet reflection.
  const echo=ctx.createDelay(.1),wet=ctx.createGain();
  echo.delayTime.value={club:.024,hall:.044,theatre:.066}[scene];
  wet.gain.value={club:.047,hall:.085,theatre:.06}[scene];
  pan.connect(echo).connect(wet).connect(master);
  src.start(at,slot*.25,slot===12 ? .704:.248);
}

export function sampleSeed(result){
  return ((result.state?.version??0)*13+Math.round(result.initial_speed_m_s*17))%47;
}

export function rollSampler(clip){
  const ids=Object.keys(clip.paths).map(id=>[id,clip.events.find(e=>
    e.ball===id&&['out','pot'].includes(e.kind))?.ms??Infinity]);
  return (t,project)=>{
    let fastest={speed:0};
    if(t>=0&&t<clip.duration)for(const [id,end] of ids){
      if(t>=end)continue;
      const a=motion(clip,id,t);
      if(a.speed>fastest.speed&&!(a.point[2]>.002))fastest=a;
    }
    const amount=clamp((fastest.speed-.045)/2.5,0,1);
    const p=fastest.point?project(fastest.point):{pan:0,attenuation:1};
    return {speed:fastest.speed,pan:p.pan,gain:.058*amount**.7*p.attenuation,rate:.55+.6*amount};
  };
}

export function shotAudio(prefs,project){
  let ctx,master,bank,fetching,cache,roll,volume=1;
  let cursor=0,sequence=0,queue=[],clip=null,readRoll=null,lastRoll=-100;
  const voices=new Set();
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
        limiter.threshold.value=-8;limiter.knee.value=7;limiter.ratio.value=5;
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
    voices.add(src);
    src.onended=()=>{voices.delete(src);src.disconnect();lp.disconnect();gain.disconnect();pan.disconnect()};
    return node;
  }
  function play(hit,at,index){
    if(!bank||!volume||ctx.state!=='running'||voices.size>=14)return;
    playImpact(ctx,master,source(),prefs.venue,hit,at,index,project(hit.point));
  }
  function endRoll(){
    if(!roll)return;
    roll.gain.gain.setTargetAtTime(0,ctx.currentTime,.018);
    roll.src.stop(ctx.currentTime+.09);roll=null;
  }
  function stop(){
    for(const src of voices){try{src.stop()}catch{}}
    roll=null;lastRoll=-100;
  }
  function reset(result,start=-1){
    stop();
    if(clip!==result){
      clip=result;queue=impacts(result);
      readRoll=rollSampler(result);
      sequence=sampleSeed(result);
    }
    cursor=0;
    while(cursor<queue.length&&queue[cursor].time<start)cursor++;
  }
  function rolling(t){
    if(t<0||t-lastRoll<35)return;
    lastRoll=t;
    const info=readRoll(t,project);
    if(!roll&&info.speed>.08){
      roll=source();
      roll.src.loop=true;roll.src.loopStart=3.75;roll.src.loopEnd=4.27;
      roll.gain.gain.value=0;roll.lp.frequency.value=1350;
      roll.src.start(0,3.75);
    }
    if(!roll)return;
    const now=ctx.currentTime;
    roll.pan.pan?.setTargetAtTime(info.pan,now,.065);
    roll.gain.gain.setTargetAtTime(info.gain,now,.044);
    roll.src.playbackRate.setTargetAtTime(info.rate,now,.08);
  }
  function schedule(t,rate){
    if(!ctx||!bank||!volume||ctx.state!=='running')return;
    while(cursor<queue.length&&queue[cursor].time<=t+24*rate){
      const hit=queue[cursor++];
      if(t-hit.time<Math.max(75,85*rate))play(hit,ctx.currentTime+Math.max(0,hit.time-t)/rate/1000,sequence+cursor);
    }
    rolling(t);
  }
  // A missing audio feature must not interrupt the simulation clock.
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
    ['cue','contact','rail','pot'].forEach((kind,i)=>play({kind,point:null,speed:[2,1.4,1.3,.8][i]},now+[.01,.35,.84,1.29][i],i+2));
  }
  if(prefs.sound)preload();
  return {unlock,mix,stop,endRoll,tick,reset,audition};
}
