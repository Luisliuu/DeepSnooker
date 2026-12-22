import {Muxer,ArrayBufferTarget} from './vendor/mp4.js';
import {filmClock,audioFormat,soundtrack} from './soundtrack.js';

function download(blob,name){
  if(!blob)throw Error('浏览器没有生成文件。');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
const yieldUI=()=>new Promise(r=>setTimeout(r,0));
async function film(canvas,w,h,fps,count,draw,progress,cancel,audio){
  if(!window.VideoEncoder||!window.VideoFrame)throw Error('浏览器不支持本地视频编码，请使用新版 Chrome 或 Edge，仍可保存图片。');
  const rate=w>2000?40000000:w>1400?15000000:8000000;
  const config={codec:w>2000?'avc1.640034':'avc1.42002a',width:w,height:h,framerate:fps,bitrate:rate,
    avc:{format:'avc'},latencyMode:'quality'};
  if(!(await VideoEncoder.isConfigSupported(config)).supported)throw Error('这个分辨率或帧率没有可用的 H.264 编码器，请尝试 1080p、30 帧。');
  const mux=new Muxer({target:new ArrayBufferTarget(),video:{codec:'avc',width:w,height:h,frameRate:fps},
    ...(audio?{audio:audio.mux}:{}),fastStart:'in-memory'});
  let failed=null;
  const encoder=new VideoEncoder({output:(chunk,data)=>{try{mux.addVideoChunk(chunk,data)}catch(e){failed=e}},error:e=>failed=e});
  try{
    encoder.configure(config);
    for(let i=0;i<count;i++){
      if(cancel())return null;
      if(failed)throw failed;
      while(encoder.encodeQueueSize>4){
        await new Promise(r=>setTimeout(r,8));if(failed)throw failed;
        if(cancel())return null
      }
      draw(i);
      const t=Math.round(i*1e6/fps);
      const frame=new VideoFrame(canvas,{timestamp:t,duration:Math.round((i+1)*1e6/fps)-t});
      try{encoder.encode(frame,{keyFrame:i%(2*fps)===0})}finally{frame.close()}
      progress(i+1);
      if(i%3===0)await yieldUI()
    }
    await encoder.flush();if(failed)throw failed;
  }finally{if(encoder.state!=='closed')encoder.close()}
  if(cancel())return null;
  if(audio){
    progress(count,0);
    await audio.encode(mux,p=>progress(count,p),cancel);
    if(cancel())return null;
  }
  mux.finalize();
  return new Blob([mux.target.buffer],{type:'video/mp4'})
}

export function publish(env){
  const {art,renderer,show,toast,$,last,saved,freeze,preview}=env;
  const choices=(id,label,options)=>'<div class="row"><label for="'+id+'">'+label+'</label><select id="'+id+'">'+options.map(([a,b])=>'<option value="'+a+'">'+b+'</option>').join('')+'</select></div>';
  const timing=[1,.5,.25,.1,2,4].map(v=>[v,v+' ×']);
  const moves=[['none','固定当前机位'],['push','缓慢推进']];
  if(saved)moves.push(['ab','从已存机位过渡到当前'],['cut','首碰时从已存机位切到当前']);
  const format=audioFormat();
  show('导出教学素材',
    choices('filmClip','视频内容',[...(last?[['last','上一杆实打']]:[]),...(!env.playing||!last?[['plan','当前参数试打']]:[]),...(env.state.mode==='practice'&&!env.playing?[['pair','高低杆对照 · ±12 mm']]:[])])+
    choices('filmSize','画面尺寸',[[1920,'1920 × 1080'],[1280,'1280 × 720'],[3840,'3840 × 2160']])+
    choices('filmFps','帧率',[[30,'30 fps'],[60,'60 fps'],[24,'24 fps']])+
    choices('filmSpeed','播放速度',timing)+choices('filmMove','运镜',moves)+
    '<div class="row">截取时段（秒）<span class="grow"></span><input id="filmIn" type="number" min="0" step=".001" value="0"> 至 <input id="filmOut" type="number" min="0" step=".001" placeholder="结束"></div>'+
    '<div class="filmChecks"><label class="check"><input type="checkbox" checked id="filmLead">保留出杆准备</label>'+
    '<label class="check"><input type="checkbox" id="filmHold">首碰定格 1 秒</label>'+
    '<label class="check"><input type="checkbox" id="filmAudio" checked aria-describedby="filmAudioInfo">保留击球音效</label></div>'+
    choices('filmSource','对照声源',[['top','高杆 · 上画面'],['bottom','低杆 · 下画面']])+
    '<div id="filmAudioInfo" class="filmInfo"></div>'+
    '<p><span id="pairHint"></span>按物理时间逐帧生成，保留当前图层，不含操作面板。PNG 保存当前画面。</p>'+
    '<progress hidden id="filmProgress"></progress><div id="outputStatus" role="status"></div>'+
    '<div class="exportBtns"><button id="cancelFilm" hidden>停止</button><button id="still">保存 PNG</button><button id="renderFilm" class="accent">导出 MP4</button></div>');
  $('filmSpeed').value=$('speed').value;
  $('filmHold').checked=$('hold').checked;
  const status=$('outputStatus'),meter=$('filmProgress'),dialog=$('dialog');
  const keep=$('filmAudio'),source=$('filmSource');
  let codec;
  function audioOptions(){
    const pair=$('filmClip').value==='pair';
    keep.disabled=active||codec===null;
    source.parentElement.hidden=!pair||!keep.checked;
    $('filmAudioInfo').textContent=codec===null?'当前浏览器不支持音频编码，将导出无声视频。':
      !keep.checked?'无声 MP4，适合另配旁白。':
      (codec?codec.mux.codec.toUpperCase()+' · 48 kHz 立体声。':'')+
      (pair?'仅保留所选画面的球声。':'慢放保留原音高，声像跟随机位。');
  }
  let active=false,cancelled=false;
  keep.onchange=audioOptions;
  format.then(value=>{
    if(!keep.isConnected)return;
    codec=value;if(!value)keep.checked=false;
    audioOptions();
  });
  const changeClip=()=>{
    $('filmOut').value=art.duration($('filmClip').value==='last'?last:preview)/1000||'';
    const pair=$('filmClip').value==='pair';
    $('pairHint').textContent=pair?'同球位、方向、力度和仰角。左右塞归零，固定侧视，上下同步。':'';
    for(const id of ['filmMove','filmHold'])$(id).disabled=pair;
    if(pair)$('filmOut').value='.7';
    $('filmIn').value=0;audioOptions()
  };
  changeClip();$('filmClip').onchange=changeClip;
  const cancel=e=>{if(active){e.preventDefault();cancelled=true;status.textContent='正在停止…'}};
  dialog.addEventListener('cancel',cancel);
  dialog.addEventListener('close',()=>dialog.removeEventListener('cancel',cancel),{once:true});
  $('cancelFilm').onclick=cancel;
  async function render(still){
    if(active)return;
    active=true;cancelled=false;freeze(true);
    const before=art.current;
    const w=+$('filmSize').value,h=w*9/16,fps=+$('filmFps').value,speed=+$('filmSpeed').value;
    const pair=$('filmClip').value==='pair'&&!still;
    const mode=pair?'none':$('filmMove').value;
    const oldCamera=art.options.camera,withSound=!still&&keep.checked;
    const file='DeepSnooker-'+Date.now();
    const controls=dialog.querySelectorAll('input,select,button:not(#cancelFilm)');
    for(const el of controls)el.disabled=true;
    $('cancelFilm').hidden=still;
    let ok=false;
    try{
      status.textContent='准备画面…';
      if(still){
        art.resize([w,h]);renderer(before);
        const blob=await new Promise(r=>art.canvas.toBlob(r,'image/png'));
        download(blob,file+'.png');ok=true;return
      }
      // Both comparisons must use the same, physically reachable cue elevation.
      const altered=(up_mm,elevation_deg=env.shot.elevation_deg)=>env.trial({...env.shot,left_mm:0,up_mm,elevation_deg});
      let second=pair?await altered(-12):null;
      const r=pair?await altered(12,second.action.elevation_deg):$('filmClip').value==='last'?last:preview||await env.trial();
      if(pair&&r.action.elevation_deg!==second.action.elevation_deg){
        second=await altered(-12,r.action.elevation_deg);
        if(second.action.elevation_deg!==r.action.elevation_deg)throw Error('高低杆没有共同可用的仰角，请调整方向或球位。')
      }
      const durationMax=Math.max(art.duration(r),art.duration(second));
      if(!r?.paths)throw Error('当前没有可用的球路，请先击球。');
      const start=Math.round(+$('filmIn').value*1000),stop=$('filmOut').value===''?durationMax:Math.round(+$('filmOut').value*1000);
      if(!(start>=0&&stop>start&&stop<=durationMax))throw Error('截取时间须在 0 到 '+durationMax/1000+' 秒之间，结束应晚于开始。');
      const lead=$('filmLead').checked&&start===0?620:0;
      const hit=r.events.find(e=>e.kind==='contact'&&!e.support)?.ms;
      const clock=filmClock({start,stop,speed,fps,lead,hit,hold:!pair&&$('filmHold').checked});
      const {duration,count,accent}=clock;
      if(mode==='cut'&&accent===null)throw Error('截取时段内没有首碰，请调整起止时间或更换运镜方式。');
      const max=w>2000?4500:9000;
      if(count>max)throw Error('单段帧数超过 '+max+'，请缩短截取时段或分段导出。');
      const audioRecord=pair&&source.value==='bottom'?second:r;
      if(withSound)status.textContent='正在准备击球录音…';
      const audio=withSound?await soundtrack(audioRecord,clock,art.options.venue,await format,art.returnSounds):null;
      if(cancelled){status.textContent='已停止导出';return}
      let surface=art.canvas,ctx;
      if(pair){
        art.options.camera='side';
        surface=document.createElement('canvas');surface.width=w;surface.height=h;
        ctx=surface.getContext('2d',{alpha:false});
      }
      art.resize([w,pair?h/2:h]);
      meter.hidden=false;meter.max=count;meter.value=0;
      const clip=await film(surface,w,h,fps,count,i=>{
        const {t,tick,afterHit}=clock.frame(i);
        // For a bridge-to-side demonstration arrive just before ball contact,
        // then hold the side angle throughout the freeze and follow-through.
        const transfer=mode==='ab'&&saved.camera==='bridge'&&art.options.camera==='side'&&accent>0;
        const q=transfer?Math.min(1,Math.max(0,t)/Math.max(1,.91*accent)):i/Math.max(1,count-1);
        const ease=q*q*(3-2*q);
        art.motion=mode==='cut'?(afterHit?null:{from:saved,t:0}):
          mode==='none'?null:{from:mode==='ab'?saved:null,t:ease};
        const paintClip=record=>{
          const pivot=env.frameFor(record);
          if(t<0){
            const f=Math.max(0,1+t/290);
            renderer({scores:before.scores,turn:before.turn,balls:record.start,caught:record.caught_start,shot:record.action,pivot,pull:110*Math.sin(Math.PI*f)-14*f})
          }else{
            renderer({scores:before.scores,turn:before.turn,balls:record.start,shot:record.action,pivot,playing:record,time:Math.min(art.duration(record),tick),hideCue:true})
          }
          if(audio&&record===audioRecord)audio.capture(i,art.soundPosition);
        };
        paintClip(r);
        if(pair){
          ctx.drawImage(art.canvas,0,0);
          paintClip(second);ctx.drawImage(art.canvas,0,h/2);
          ctx.save();ctx.scale(w/1920,h/1080);
          ctx.fillStyle='#171b1b';ctx.fillRect(0,537,1920,6);
          for(const y of [0,540]){
            ctx.fillStyle='rgba(12,22,21,.86)';ctx.beginPath();ctx.roundRect(64,y+35,254,64,11);ctx.fill();
            ctx.fillStyle='#f4c586';ctx.font='bold 30px "Microsoft YaHei", sans-serif';ctx.fillText(y?'低杆':'高杆',84,y+78);
            ctx.fillStyle='#fcfaf5';ctx.font='30px Consolas, monospace';ctx.fillText(y?'−12 mm':'+12 mm',180,y+78)
          }
          ctx.restore()
        }
      },(n,mixed)=>{
        meter.value=n;
        status.textContent=mixed===undefined?'正在生成 '+n+' / '+count+' 帧 · '+(duration/1000).toFixed(2)+' 秒':
          '正在合成击球音效 · '+Math.round(mixed*100)+'%'
      },()=>cancelled,audio);
      if(!clip||cancelled){status.textContent='已停止导出';return}
      download(clip,file+'.mp4');ok=true
    }catch(e){status.textContent=e.message||String(e)}
    finally{
      art.motion=null;art.options.camera=oldCamera;art.resize(null);renderer(before);
      for(const el of controls)el.disabled=false;
      $('filmMove').disabled=$('filmHold').disabled=$('filmClip').value==='pair';
      $('cancelFilm').hidden=meter.hidden=true;active=false;audioOptions();freeze(false);
      if(ok){dialog.close();toast(still?'已保存当前画面':'视频已生成，请查看浏览器下载')}
    }
  }
  $('still').onclick=()=>render(true);$('renderFilm').onclick=()=>render(false)
}
