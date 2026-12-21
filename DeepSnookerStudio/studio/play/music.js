// Private listening only. Nothing from this graph is routed to the film
// encoder, session API, activity monitor or saved table state.
const tracks=[
  {title:'夜场慢拍',detail:'电钢琴 · 轻爵士',file:'afterhours.mp3'},
  {title:'雨落窗前',detail:'钢琴 · 弦乐',file:'rainlight.mp3'},
  {title:'第三局',detail:'电吉他 · 慢拍',file:'frame-three.mp3'}
];
const time=t=>Number.isFinite(t)?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):'–:––';
const icon=path=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
const note=icon('M8 17V6l12-3v12M8 17a3.2 2.6 0 1 1-6.4 0 3.2 2.6 0 0 1 6.4 0M20 15a3.2 2.6 0 1 1-6.4 0 3.2 2.6 0 0 1 6.4 0');
const play=icon('M7 4L20 12 7 20Z'),pause=icon('M8 5v14m8-14v14');
const style=`
  *{box-sizing:border-box}
  dialog{color:#f5f3e9;background:#101d1b;border:1px solid #ffffff22;border-radius:17px;padding:18px 22px;
    width:min(408px,94vw);max-height:91dvh;overflow:auto;box-shadow:0 20px 80px #0008;
    font:14px/1.45 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;font-variant-numeric:tabular-nums}
  dialog::backdrop{background:#030b0ba3}h2{font-size:17px;font-weight:550;margin:0}
  button{color:inherit;font:inherit;cursor:pointer;touch-action:manipulation;min-width:38px;min-height:38px;
    padding:5px 7px;border:0;background:transparent;border-radius:8px}
  button:focus-visible,input:focus-visible{outline:2px solid #eec887;outline-offset:1px}
  @media(hover:hover){button:enabled:hover{background:#ffffff0f;color:#eec887}}
  button:disabled{opacity:.38;cursor:default}svg{width:21px;height:21px;display:block;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round;stroke-linecap:round}
  .row,button,label{display:flex;align-items:center;gap:10px}button{justify-content:center}
  .spread{justify-content:space-between}small,.muted,#music-mode{font-size:12px;color:#a6b8b2}
  #music-now{display:block;font-size:19px;font-weight:500;margin:10px 0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #music-subtitle,#music-error{font-size:12px;color:#a6b8b2;overflow-wrap:anywhere}#music-error{color:#ffd49d}
  .controls{justify-content:center;gap:18px;margin:4px 0 10px}
  #music-toggle{background:#eec887;color:#162421;border-radius:50%;width:46px;height:46px}
  #music-toggle svg{stroke-width:2.7}#music-toggle.play svg{fill:currentColor;stroke-width:1}
  input{cursor:pointer;accent-color:#eec887;margin:0;touch-action:none;min-width:0}
  input[type=range]{height:30px;flex:1;width:100%;appearance:none;background:none}
  input::-webkit-slider-runnable-track{height:3px;border-radius:3px;background:linear-gradient(90deg,#eec887 var(--fill),#ffffff26 var(--fill))}
  input::-webkit-slider-thumb{appearance:none;background:#f6dcad;width:10px;height:10px;border-radius:50%;margin-top:-3.5px}
  input::-moz-range-track{height:3px;background:#ffffff26}input::-moz-range-progress{height:3px;background:#eec887}
  .tabs{margin-top:12px;gap:0;border-bottom:1px solid #ffffff21}
  .tabs button{border-radius:0;font-size:13px;color:#b5c5bf;border-bottom:2px solid transparent}
  .tabs button[aria-pressed=true]{border-color:#eec887;color:#eec887}
  #music-list{max-height:26dvh;overflow:auto;margin-block:6px}
  #music-list button{justify-content:space-between;width:100%;font-size:13px;text-align:left;padding:8px}
  #music-list span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}small{flex:none}
  #music-list [aria-current=true]{background:#ffffff0a;color:#f4cd8e}
  #music-mode{margin-left:auto}#music-import{color:#f4cd8e}#music-files{display:none}
  .level{border-top:1px solid #ffffff18;margin-top:12px;padding-top:8px}
  .level label{font-size:12px;gap:8px;white-space:nowrap}output{width:34px;text-align:right}
  #music-local[hidden],#music-error:empty{display:none}
  @media(max-height:480px){dialog{padding:10px 16px}#music-list{max-height:100px}.tabs,#music-now{margin-top:4px}}
`;

export function musicPlayer(buttons){
  const host=document.createElement('div'),ui=host.attachShadow({mode:'open'});
  document.body.append(host);
  ui.innerHTML='<style>'+style+'</style>'+
    '<dialog aria-labelledby="music-playerTitle"><div class="row spread"><h2 id="music-playerTitle">背景音乐</h2>'+
    '<button id="music-close" aria-label="关闭">'+icon('M6 6l12 12M6 18 18 6')+'</button></div>'+
    '<strong id="music-now"></strong><div id="music-subtitle"></div>'+
    '<div class="row muted"><span id="music-at">0:00</span><input id="music-seek" type="range" min="0" max="1" value="0" step=".1" aria-label="播放进度" disabled><span id="music-end">–:––</span></div>'+
    '<div class="row controls"><button aria-label="上一首" id="music-prev">'+icon('M5 5v14m14-14L8 12l11 7z')+'</button>'+
    '<button id="music-toggle"></button><button aria-label="下一首" id="music-next">'+icon('M19 5v14M5 5l11 7-11 7z')+'</button></div>'+
    '<div id="music-error" role="status"></div><div class="row tabs"><button id="music-built">内置歌单</button>'+
    '<button id="music-mine">我的音乐</button><button id="music-mode" title="切换播放顺序"></button></div>'+
    '<div id="music-list"></div><div id="music-local"><div class="row spread"><button id="music-import">＋ 选择本机音乐</button>'+
    '<button id="music-clear" class="muted">清空</button></div><input type="file" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aac" id="music-files">'+
    '<div class="muted">可多选。文件仅在本页播放，刷新后需重新选择。使用其他音乐应用时，请先暂停这里的播放。</div></div>'+
    '<div class="level"><label>音乐音量<input type="range" id="music-vol" min="0" max="100" value="24"><output id="music-level"></output></label>'+
    '<label><input type="checkbox" id="music-duck" checked>击球时自动降低音乐音量</label></div></dialog>';
  const $=id=>ui.getElementById('music-'+id),dialog=ui.querySelector('dialog');
  const player=new Audio(),local=[],modes=['列表循环','单曲循环','随机播放'];
  let ctx,gain,current=tracks[0],shown=tracks,mode=0,loaded=null,url,focus=false;
  let request=0,pending,loading=false;
  const key='ds.music.';
  function save(k,v){try{localStorage.setItem(key+k,v)}catch{}}
  try{
    $('vol').value=localStorage.getItem(key+'level')??24;
    $('duck').checked=localStorage.getItem(key+'duck')!=='0';
    mode=Math.max(0,modes.indexOf(localStorage.getItem(key+'mode')));
    current=tracks.find(t=>t.file===localStorage.getItem(key+'track'))||tracks[0];
  }catch{}
  function volume(){
    const v=Number($('vol').value)/100;
    $('level').textContent=$('vol').value+'%';
    $('vol').style.setProperty('--fill',$('vol').value+'%');
    const target=v*(focus&&$('duck').checked ? .30 : 1);
    if(gain)gain.gain.setTargetAtTime(target,ctx.currentTime,focus?.021:.26);
    else player.volume=target;
  }
  function unlock(){
    if(!ctx&&globalThis.AudioContext){
      try{
        ctx=new AudioContext();
        const channel=ctx.createMediaElementSource(player);
        gain=ctx.createGain();
        channel.connect(gain).connect(ctx.destination);
        player.volume=1;gain.gain.value=0;
      }catch{gain=null}
    }
    if(ctx?.state==='suspended')ctx.resume().catch(()=>{});
    volume();
  }
  function update(){
    const active=loading||!player.paused;
    $('toggle').innerHTML=active?pause:play;
    $('toggle').classList.toggle('play',!active);
    $('toggle').setAttribute('aria-label',active?'暂停':'播放');
    $('now').textContent=current.title;
    $('subtitle').textContent=loading?'正在载入…':current.detail;
    for(const b of buttons){
      b.dataset.playing=String(active);
      b.title=active?'正在播放 · '+current.title:'背景音乐';
    }
    $('mode').textContent=modes[mode];
    $('clear').disabled=!local.length;
  }
  function progress(){
    const valid=Number.isFinite(player.duration)&&player.duration>0;
    $('seek').disabled=!valid;
    $('seek').max=valid?player.duration:1;
    $('seek').value=valid?player.currentTime:0;
    $('seek').style.setProperty('--fill',(valid?100*player.currentTime/player.duration:0)+'%');
    $('at').textContent=time(player.currentTime||0);$('end').textContent=time(player.duration);
  }
  function list(set=shown){
    shown=set;$('local').hidden=shown!==local;
    $('built').setAttribute('aria-pressed',String(set===tracks));
    $('mine').setAttribute('aria-pressed',String(set===local));
    $('list').replaceChildren(...set.map((t,i)=>{
      const button=document.createElement('button'),name=document.createElement('span'),info=document.createElement('small');
      name.textContent=t.title;info.textContent=set===tracks?t.detail:String(i+1);
      button.append(name,info);button.setAttribute('aria-current',String(t===current));
      button.onclick=()=>start(t,true);return button;
    }));
    update();
  }
  function pauseMusic(){
    ++request;pending?.abort();loading=false;
    player.pause();update();
  }
  function unload(){
    pauseMusic();
    loaded=null;player.removeAttribute('src');player.load();
    if(url)URL.revokeObjectURL(url);
    url=null;progress();
  }
  function fail(){
    pauseMusic();
    loaded=null;
    $('error').textContent='这首音乐无法播放，请检查文件格式或稍后重试。';
  }
  // A blob gives the local portable server and the web edition the same
  // seek behaviour. Only one track is fetched, after an explicit gesture.
  async function start(t=current,restart=false){
    unlock();
    if(t!==loaded)unload();
    const id=++request;
    current=t;loading=true;$('error').textContent='';list(t.blob?local:tracks);
    try{
      if(loaded!==t){
        let data=t.blob;
        if(!data){
          pending=new AbortController();
          const res=await fetch(new URL(t.file,import.meta.url),{signal:pending.signal});
          if(!res.ok)throw Error('music');
          data=await res.blob();
        }
        if(id!==request)return;
        url=URL.createObjectURL(data);
        loaded=t;player.src=url;
      }
      if(restart)player.currentTime=0;
      await player.play();
      if(id!==request)return;
      loading=false;update();
      if(!t.blob)save('track',t.file);
      mediaKeys(true);
    }catch(e){
      if(id!==request)return;
      loading=false;
      if(e.name==='NotAllowedError'){
        $('error').textContent='浏览器要求手动播放，请再点一次播放。';update();
      }else fail();
    }
  }
  function skip(dir,ended=false){
    const set=current.blob?local:tracks,n=set.length;
    if(!n)return;
    if(ended&&mode===1)dir=0;
    if(mode===2&&n>1)dir=1+Math.floor(Math.random()*(n-1));
    start(set[(set.indexOf(current)+dir+n)%n],true);
  }
  function mediaKeys(on){
    const media=navigator.mediaSession;
    if(!media)return;
    for(const [name,handler] of Object.entries({play:()=>start(),pause:pauseMusic,
      nexttrack:()=>skip(1),previoustrack:()=>skip(-1)})){
      try{media.setActionHandler(name,on?handler:null)}catch{}
    }
    // Do not expose user filenames to a system lock screen.
    try{media.metadata=on?new MediaMetadata({title:current.blob?'本机音乐':current.title,artist:'DeepSnooker'}):null}catch{}
  }
  player.onplay=update;
  player.onpause=()=>{update();if(player.paused)mediaKeys(false)};
  player.onerror=()=>{if(url&&player.error)fail()};
  player.onended=()=>skip(1,true);
  player.ontimeupdate=player.ondurationchange=progress;
  $('toggle').onclick=()=>player.paused&&!loading?start():pauseMusic();
  $('prev').onclick=()=>skip(-1);$('next').onclick=()=>skip(1);
  $('mode').onclick=()=>{mode=(mode+1)%modes.length;save('mode',modes[mode]);update()};
  $('vol').oninput=()=>{save('level',$('vol').value);volume()};
  $('duck').onchange=()=>{save('duck',Number($('duck').checked));volume()};
  $('seek').oninput=()=>{if(Number.isFinite(player.duration))player.currentTime=Number($('seek').value)};
  $('built').onclick=()=>list(tracks);$('mine').onclick=()=>list(local);
  $('import').onclick=()=>$('files').click();
  $('files').onchange=e=>{
    const first=local.length;
    for(const blob of e.target.files){
      if(blob.type.startsWith('audio/')||/\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(blob.name))
        local.push({blob,title:blob.name.replace(/\.[^.]+$/,''),detail:'本机音乐'});
    }
    e.target.value='';
    if(local.length>first)start(local[first]);
    else $('error').textContent='请选取可播放的音频文件。';
  };
  $('clear').onclick=()=>{
    if(current.blob){unload();current=tracks[0]}
    local.length=0;$('error').textContent='';list(local);
  };
  // Clearing the queue removes the focused row. Keep Escape scoped to
  // this dialog even if focus has just moved to the document body.
  window.addEventListener('keydown',e=>{
    if(!dialog.open)return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();dialog.close();
    }else if(!e.composedPath().includes(dialog))e.stopPropagation();
  },true);
  dialog.onkeydown=e=>e.stopPropagation();
  $('close').onclick=()=>dialog.close();
  for(const b of buttons){
    b.setAttribute('aria-haspopup','dialog');
    b.onclick=()=>{list();progress();dialog.showModal()};
  }
  window.addEventListener('pagehide',e=>{if(e.persisted)pauseMusic();else unload()});
  volume();update();
  return {focusShot(active){if(focus!==active){focus=active;volume()}}};
}

export function studioPlayer(menu){
  const b=document.createElement('button');
  b.id='music';b.innerHTML=note+'背景音乐';
  menu.querySelector('#help').before(b);
  return musicPlayer([b]);
}
