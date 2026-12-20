import {impacts,playImpact,rollSampler,sampleSeed,voice} from './play/sound.js';

const hz=48000;
const samples=ms=>Math.round(ms*hz/1000);
const microseconds=n=>Math.round(n*1e6/hz);

// Simulation and film times are milliseconds. A freeze belongs to the first
// contact itself. Only later events move to the far side of that interval.
export function filmClock({start,stop,speed,fps,lead,hit,hold}){
  const accent=hit>=start&&hit<=stop?(hit-start)/speed:null;
  const freeze=hold&&accent!==null?1000:0;
  const end=(stop-start)/speed+freeze;
  const duration=lead+end+420,count=Math.ceil(duration*fps/1000);
  function frame(i){
    const t=i*1000/fps-lead;
    const held=freeze>0&&t>=accent&&t<accent+freeze;
    const run=freeze&&t>accent?Math.max(accent,t-freeze):t;
    return {t,tick:held?hit:Math.min(stop,start+Math.max(0,run)*speed),
      moving:t>=0&&t<end&&!held,afterHit:accent!==null&&t>=accent};
  }
  function when(ms,tick=Math.round(ms)){
    // The replay UI stores the contact's integer tick. Sub-ms integration
    // times must land on that same frame, even when the clock stops there.
    if(tick<start||tick>stop)return null;
    ms=tick===hit?hit:Math.max(start,Math.min(stop,ms));
    return lead+(ms-start)/speed+(tick>hit?freeze:0);
  }
  return {duration,count,frame,when,accent,fps,length:Math.round(count*hz/fps)};
}

// Project sounds immediately after painting the corresponding frame. No
// camera state is read later when the final video frame is on the canvas.
export function scoreShot(record,clock){
  const readRoll=rollSampler(record),seed=sampleSeed(record),hits=[],roll=[];
  for(const [i,hit] of impacts(record).entries()){
    const at=clock.when(hit.time,hit.tick);
    if(at!==null)hits.push({hit,index:seed+i+1,at:samples(at)});
  }
  let cursor=0;
  function capture(i,project){
    const {tick,moving}=clock.frame(i);
    const sampleIndex=Math.round(i*hz/clock.fps);
    while(cursor<hits.length&&hits[cursor].at<=sampleIndex){
      const h=hits[cursor++];
      h.position=project(h.hit.point);
    }
    const r=moving?readRoll(tick,project):null;
    roll.push({at:sampleIndex,pan:r?.pan??0,gain:r?.gain??0,rate:r?.rate??.55});
  }
  return {hits,roll,capture};
}

// Render eight seconds at a time. The one-second overlap is longer than
// the longest recording plus its reflection, so no tail is cut at a seam.
const block=8*hz;
async function mixBlock(track,bank,venue,offset,size){
  const start=Math.max(0,offset-hz),end=offset+size;
  const ctx=new OfflineAudioContext(2,end-start,hz);
  const master=ctx.createGain();
  master.gain.value=.8;master.connect(ctx.destination);
  for(const e of track.hits){
    if(e.at>=start&&e.at<end)
      playImpact(ctx,master,voice(ctx,bank,master),venue,e.hit,(e.at-start)/hz,e.index,e.position);
  }
  // Carry the phase through batch boundaries. Playback rate only follows
  // the ball's speed, never the editor's slow-motion setting.
  const {src,lp,gain,pan}=voice(ctx,bank,master);
  src.loop=true;src.loopStart=3.75;src.loopEnd=4.27;
  lp.frequency.value=1350;
  let phase=0,prev=0,rate=.55;
  for(const r of track.roll){
    if(r.at>=end)break;
    if(r.at<=start){
      phase+=(r.at-prev)*rate;prev=r.at;rate=r.rate;
      gain.gain.value=r.gain;src.playbackRate.value=rate;
      if(pan.pan)pan.pan.value=r.pan;
      continue;
    }
    const t=(r.at-start)/hz;
    gain.gain.setTargetAtTime(r.gain,t,.008);
    pan.pan?.setTargetAtTime(r.pan,t,.009);
    src.playbackRate.setValueAtTime(r.rate,t);
  }
  src.start(0,3.75+((phase+(start-prev)*rate)/hz)%.52);
  const buffer=await ctx.startRendering();
  return [0,1].map(k=>buffer.getChannelData(k).subarray(offset-start));
}

export async function audioFormat(){
  if(!globalThis.AudioEncoder||!globalThis.AudioData||!globalThis.OfflineAudioContext)return null;
  for(const [codec,mp4,packet] of [['mp4a.40.2','aac',1024],['opus','opus',960]]){
    const config={codec,sampleRate:hz,numberOfChannels:2,bitrate:160000};
    try{
      if((await AudioEncoder.isConfigSupported(config)).supported)
        return {config,packet,mux:{codec:mp4,sampleRate:hz,numberOfChannels:2}};
    }catch{/* Try the next locally available encoder. */}
  }
  return null;
}

export async function soundtrack(record,clock,venue,format){
  if(!format)throw Error('浏览器没有可用的音频编码器。请取消勾选音效，或使用新版 Chrome 或 Edge。');
  const response=await fetch('/play/table.wav');
  if(!response.ok)throw Error('无法读取台球录音，请检查程序包或取消勾选音效。');
  const bank=await new OfflineAudioContext(1,1,hz).decodeAudioData(await response.arrayBuffer());
  const track=scoreShot(record,clock);
  const {packet,config,mux}=format;
  async function encode(writer,progress,cancel){
    let failed=null,written=0;
    const encoder=new AudioEncoder({error:e=>failed=e,output:(chunk,meta)=>{
      try{
        if(written>=clock.length||chunk.timestamp<=-microseconds(packet))return;
        const next=Math.min(clock.length,written+packet);
        const bytes=new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        writer.addAudioChunkRaw(bytes,chunk.type,microseconds(written),
          microseconds(next)-microseconds(written),meta);
        written=next;
      }catch(e){failed=e}
    }});
    try{
      encoder.configure(config);
      for(let at=0;at<clock.length;at+=block){
        if(cancel())return;
        const size=Math.min(block,clock.length-at);
        const channels=await mixBlock(track,bank,venue,at,size);
        for(let i=0;i<size;i+=packet){
          if(cancel())return;
          while(encoder.encodeQueueSize>16&&!failed){
            await new Promise(r=>setTimeout(r,4));
            if(cancel())return;
          }
          if(failed)throw failed;
          const data=new Float32Array(2*packet);
          for(let k=0;k<2;k++){
            const n=Math.min(packet,size-i);
            for(let j=0;j<n;j++){
              const v=channels[k][i+j],a=Math.abs(v);
              data[k*packet+j]=a<=.85?v:Math.sign(v)*(.85+.15*Math.tanh((a-.85)/.15));
            }
          }
          const part=new AudioData({format:'f32-planar',sampleRate:hz,numberOfChannels:2,
            numberOfFrames:packet,timestamp:microseconds(at+i),data});
          try{encoder.encode(part)}finally{part.close()}
        }
        progress((at+size)/clock.length);
      }
      await encoder.flush();
      if(failed)throw failed;
      if(written!==clock.length)throw Error('音轨编码不完整。请重试或取消勾选音效。');
    }finally{if(encoder.state!=='closed')encoder.close()}
  }
  return {mux,encode,capture:track.capture};
}
