import {guide,zone,clamp} from './stroke.js';

const {AW,AH,B,R,at,color,build,circle,sphere,cue}=SnookerBoard;
export function tableView(canvas,bed,loupe,table){
  const ctx=canvas.getContext('2d');
  let vertical=false,ratio=1,scale=1,surface=null;

  function resize(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width||!height)return;
    vertical=height>width;
    ratio=clamp(window.devicePixelRatio||1,1.5,3);
    const margin=Math.max(6,Math.min(width,height)*.025);
    scale=Math.min((width-margin*2)/(vertical?AH:AW),(height-margin*2)/(vertical?AW:AH));
    const px=scale*ratio;
    if(!surface||surface.width<Math.min(AW,px*AW)*.85){
      surface=build(clamp(px*1.15,.38,1));
    }
    for(const layer of [bed,canvas]){
      layer.width=Math.round(width*ratio);layer.height=Math.round(height*ratio);
      const g=layer.getContext('2d');
      g.translate(layer.width/2,layer.height/2);
      if(vertical)g.rotate(-Math.PI/2);
      g.scale(px,px);
      g.translate(-AW/2,-AH/2);
    }
    const g=bed.getContext('2d');
    g.imageSmoothingQuality='high';
    g.drawImage(surface,0,0,AW,AH);
  }

  function point(e,balls){
    const box=canvas.getBoundingClientRect();
    const x=(e.clientX-box.left-box.width/2)/scale,y=(e.clientY-box.top-box.height/2)/scale;
    const px=AW/2+(vertical?-y:x),py=AH/2+(vertical?x:y);
    if(px<0||py<0||px>AW||py>AH)return null;
    const p=[(AH-B-py)/1000,(px-B)/1000];
    // A direct tap on a small ball selects its centre. Empty cloth stays exact.
    let nearest=Math.max(R,Math.min(70,(e.pointerType==='mouse'?5:11)/scale));
    let result=p;
    for(const [id,pos] of Object.entries(balls)){
      if(id==='cue')continue;
      const [cx,cy]=at(pos),d=Math.hypot(cx-px,cy-py);
      if(d<nearest){result=pos;nearest=d}
    }
    return result;
  }
  function target(){
    const [x,y]=at(zone.center),r=zone.radius*1000;
    const ink=ctx.createRadialGradient(x,y,r*.15,x,y,r);
    ink.addColorStop(0,'#f9d99408');ink.addColorStop(1,'#ffe0a233');
    circle(ctx,x,y,r,ink);
    ctx.save();ctx.setLineDash([19,13]);
    circle(ctx,x,y,r,'#ffe1a8e3',1.25/scale);
    ctx.restore();circle(ctx,x,y,2/scale,'#ffdc8b');
    // RM is the +x middle pocket, on the left in portrait orientation.
    ctx.save();ctx.shadowColor='#ffcd64';ctx.shadowBlur=8*ratio;
    ctx.strokeStyle='#ffdc93';ctx.lineWidth=2/scale;
    ctx.beginPath();ctx.arc(AW/2,65,59,.06,Math.PI-.06);ctx.stroke();ctx.restore();
  }
  function aiming(c,balls,g,unit){
    function line(p,q,col,dashed){
      c.save();
      c.lineWidth=(dashed?1.1:1.35)/unit;
      if(dashed)c.setLineDash([5/unit,5/unit]);
      c.strokeStyle=col;c.beginPath();c.moveTo(...at(p));c.lineTo(...at(q));c.stroke();
      c.restore();
    }
    line(balls.cue,g.contact,'#fffff3bf',false);
    if(g.hit){
      circle(c,...at(g.contact),R,'#fffde224');
      circle(c,...at(g.contact),R,'#fffde2cf',1.2/unit);
      line(balls[g.hit],g.exit,'#ffe4a9c9',true);
    }
  }
  function magnify(balls,angle){
    const g=guide(balls,angle,table);
    const center=g.hit?balls[g.hit].map((v,i)=>(v+g.contact[i])/2):g.contact;
    const [x,y]=at(center);
    const {x:cx}=ctx.getTransform().transformPoint({x,y});
    loupe.hidden=false;
    loupe.style.left=cx>canvas.width/2?'4%':'auto';
    loupe.style.right=cx>canvas.width/2?'auto':'4%';
    const lens=loupe.getContext('2d');
    // Render the same geometry at lens resolution. On small screens a
    // screenshot crop would enlarge a ball drawn in just a few pixels.
    const zoom=loupe.width/224;
    lens.resetTransform();
    lens.clearRect(0,0,loupe.width,loupe.height);
    lens.translate(loupe.width/2,loupe.height/2);
    if(vertical)lens.rotate(-Math.PI/2);
    lens.scale(zoom,zoom);lens.translate(-x,-y);
    lens.drawImage(surface,0,0,AW,AH);
    aiming(lens,balls,g,loupe.clientWidth/280);
    for(const [id,p] of Object.entries(balls)){
      if(Math.hypot(p[0]-center[0],p[1]-center[1])<.17)sphere(lens,...at(p),R,color(id));
    }
    if(g.hit)circle(lens,x,y,2.8,'#ffde9c');
  }
  function draw({balls,shot,offset=0,showCue=false,showGuide=false,goal=false,focus=null}){
    ctx.save();ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);ctx.restore();
    if(goal)target();
    if(showGuide&&balls.cue)aiming(ctx,balls,guide(balls,shot.azimuth_deg,table),scale);
    if(showCue&&balls.cue)cue(ctx,balls.cue,shot.azimuth_deg,offset,shot);
    for(const [id,p] of Object.entries(balls)){
      const [x,y]=at(p),h=(p[2]||0)*1000;
      if(focus===id)circle(ctx,x,y,R+4/scale,'#ffe49cca',1.2/scale);
      sphere(ctx,x,y,R*clamp(1+h/46,0,1.06),color(id));
    }
  }
  return {resize,point,draw,magnify};
}

// Short, local transients. Timing is driven exclusively by the replay clock.
export function shotAudio(){
  let context=null;
  function unlock(){
    if(!window.AudioContext)return;
    try{
      context??=new AudioContext();
      if(context.state==='suspended')context.resume().catch(()=>{});
    }catch{context=null}
  }
  // A short filtered impact and two damped resonances for each material.
  // Coalesce simultaneous contacts so the triangle of reds cannot clip.
  const voices={
    cue:     [2450,.019, 670,1170,.059],
    contact: [4600,.010,1780,3180,.034],
    rail:    [ 730,.033, 144, 365,.092],
    pot:     [ 525,.056, 109, 246,.144]
  };
  const last={};
  let burst;
  function sound(kind,level=1){
    if(context?.state!=='running'||!voices[kind])return;
    const t=context.currentTime;
    if(t-(last[kind]??-1)<.012)return;
    last[kind]=t;
    if(!burst){
      burst=context.createBuffer(1,Math.ceil(context.sampleRate*.08),context.sampleRate);
      const a=burst.getChannelData(0);
      for(let i=0;i<a.length;i++)a[i]=2*Math.random()-1;
    }
    const [cut,attack,low,high,decay]=voices[kind];
    function play(source,input,volume,duration){
      const g=context.createGain();
      g.gain.setValueAtTime(0,t);
      g.gain.linearRampToValueAtTime(volume*level,t+.0007);
      g.gain.exponentialRampToValueAtTime(.0001,t+duration);
      input.connect(g).connect(context.destination);
      source.start(t);source.stop(t+duration);
    }
    const noise=context.createBufferSource(),band=context.createBiquadFilter();
    noise.buffer=burst;band.type='bandpass';band.frequency.value=cut;band.Q.value=.68;
    noise.connect(band);play(noise,band,.38,attack);
    for(const [frequency,volume,life] of [[low,.109,decay],[high,.077,decay*.62]]){
      const o=context.createOscillator();o.frequency.value=frequency;
      play(o,o,volume,life);
    }
  }
  return {unlock,sound};
}
