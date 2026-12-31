// Read-only playback. No gameplay polling, room reservation or prediction worker.
import {createCareer} from './career.js';
import {drills,nameOf} from './game.js';
import {playerViews} from './views.js';
import {reviewControls,lookAround} from './review.js';
import {playerOptions} from './options.js';
import {shotAudio} from './sound.js';
import {travel,backswing,clamp} from './stroke.js';

const $=id=>document.getElementById(id);
const query=(op,args={})=>SnookerClient.request('records',{op,...args});
const mode={ai:'人机对战',local:'双人对战',friend:'好友对战',public:'公开约战',queue:'大厅匹配',practice:'自由练习'};
const decision={accept:'接受球位',play_again:'让杆',replace:'复位重解',nominate:'指定彩球',place:'摆放母球',
  choose_break:'选择开球',concede:'认输',clock:'击球超时',disconnect:'离线判负',claim:'结束本局'};
const who=i=>i===0?'A':'B';
window.addEventListener('hashchange',()=>location.reload());
const address=new URLSearchParams(location.hash.slice(1));
const ref=address.has('link')?{link:address.get('link')}:{id:address.get('id')};
const score=s=>s.join('  :  ');
const date=t=>new Date(t*1000).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const label=e=>e.foul?'犯规 · 罚 '+e.penalty+' 分':e.points?'得 '+e.points+' 分':'未得分';
const title=m=>(m.mode==='practice'?(drills[m.preset]?.name||'自定义练习'):mode[m.mode])+(m.prior_shots?' · 续局片段':'');
function end(m){
  if(m.mode==='practice')return '练习';
  if(!m.done)return '未完局';
  if(m.winner==null)return '已结束';
  if(m.mode!=='local'&&m.seat!=null)return m.winner===m.seat?'获胜':'落败';
  return who(m.winner)+' 胜';
}
const home=()=>location.assign('/replays');
function player(i){
  if(frame.mode==='ai')return i===frame.cpu?'AI':ref.link?'球员':'你';
  if(!ref.link&&['friend','queue','public'].includes(frame.mode))return frame.seat===i?'你':'对手';
  return '选手 '+who(i);
}
document.title='比赛记录与回放 · DeepSnooker';
document.body.insertAdjacentHTML('beforeend',`
  <section id="library">
    <div class="shelf"><a class="insignia" href="/"><img src="/home/mark.svg" alt="">DeepSnooker</a>
    <h1>比赛记录</h1><p>本浏览器最近 30 天的对局与练习 · 最多显示 100 局</p>
    <details id="profile"><summary>个人生涯与专项练习</summary><div id="career"></div></details>
    <div id="filters" hidden><button aria-pressed="true">全部</button><button>对战</button><button>练习</button></div>
    <div id="catalog" aria-live="polite">正在读取记录…</div><a href="/" class="return">返回首页</a></div>
  </section>
  <div id="strip" hidden>
    <div class="rail"><a href="/replays">‹ 记录</a><strong id="frameName"></strong><span id="scoreLine"></span>
    <button id="audioToggle">声音</button><button id="shareFrame">分享</button><button id="retryLie">练这一杆</button></div>
    <div class="rail" id="chapters"><button id="prevShot" aria-label="上一杆">‹</button>
    <select id="chapter" aria-label="选择回放杆次"></select><button id="nextShot" aria-label="下一杆">›</button>
    <button id="continuous" aria-pressed="true">整局连播</button></div>
    <div id="caption" role="status"></div>
  </div>
  <dialog id="links"><h2>分享这局回放</h2>
    <p>持有链接的人可查看整局，并从你选中的这一杆开始。链接有效期 7 天，不包含后续新增的杆次。</p>
    <input id="shareUrl" readonly hidden aria-label="分享链接">
    <p id="linkStatus" role="status"></p><div><button id="makeLink">生成链接</button>
    <button id="copyLink" hidden>复制链接</button><button id="revokeLink" hidden>撤销分享</button>
    <button id="dismiss">关闭</button></div>
  </dialog>`);
function fail(e){
  stop();
  ++loadId;
  document.body.classList.remove('watching');
  $('strip').hidden=true;
  $('library').hidden=false;
  $('catalog').textContent=e.message||'加载失败，请重试。';
  $('library').querySelector('.return').href='/replays';
  $('library').querySelector('.return').textContent='重新打开比赛记录';
}
async function library(){
  const {frames}=await query('list');
  function list(tab){
    $('catalog').replaceChildren();
    for(const m of frames){
      if(tab===1&&m.mode==='practice'||tab===2&&m.mode!=='practice')continue;
      const a=document.createElement('a');
      a.className='entry';a.href='/replays#id='+m.id;
      const line=[title(m),date(m.created),m.mode==='practice'?m.scores[0]+' 分':score(m.scores),
                  m.shots+' 杆',end(m),'›'];
      for(const value of line){
        const span=document.createElement('span');span.textContent=value;a.append(span);
      }
      $('catalog').append(a);
    }
    if(!$('catalog').childElementCount)$('catalog').textContent='暂无记录。完成一次击球后，回到这里即可观看。';
    Array.from($('filters').children).forEach((b,i)=>b.setAttribute('aria-pressed',i===tab));
  }
  const english=document.documentElement.lang.startsWith('en');
  const profile=createCareer($('career'),(zh,en)=>english?en:zh,query,english,
    (drill,active)=>practice(drill.balls,{cloth:drill.cloth},active));
  $('profile').ontoggle=()=>{
    if($('profile').open)profile.open();
    else profile.clear();
  };
  $('filters').hidden=false;
  Array.from($('filters').children).forEach((b,i)=>b.onclick=()=>list(i));
  list(0);
}

let view,review,audio,prefs,film,frame,orbit,cache,advance,loadId=0,index=0,chain=true;
const shots=[];
const canvas=$('table');
function stop(){
  clearTimeout(advance);
  if(film)cancelAnimationFrame(film.frame);
  audio?.stop();orbit?.clear();film=null;
}
function paint(){
  if(!film)return;
  const {result:r,time,paused,back}=film;
  const balls=time<0?r.start:SnookerClient.positions(r,time);
  const scores=time>=r.duration?r.state.scores:r.before.scores;
  const offset=back-(back+14)*clamp(1+time/130,0,1)**2;
  view.draw({result:r,time,balls,scores,turn:r.player,replay:true,paused,shot:r.action,
             offset,showCue:time<0,caught:r.caught_start,rest:null});
  const finished=time>=r.duration;
  const atEnd=finished&&index===shots.length-1;
  const text=frame.mode==='practice'?'累计 '+scores[0]+' 分':score(atEnd?frame.scores:scores);
  if($('scoreLine').textContent!==text)$('scoreLine').textContent=text;
  const verdict=atEnd&&frame.done?' · '+[frame.ending,end(frame)].filter(Boolean).join(' · '):'';
  const extra=finished?shots[index].after.join(' · '):'';
  const actor=frame.mode==='practice'?'练习':player(r.player);
  const caption=(view.failed?'2D 全台 · ':'')+(finished?label(shots[index]):actor+' · 第 '+(index+1)+' 杆')+
    (extra?' · '+extra:'')+verdict;
  if($('caption').textContent!==caption)$('caption').textContent=caption;
}
function controls(){
  if(!view)return;
  $('zoom').hidden=$('pinView').hidden=!view.spatial;
  $('mode').disabled=view.failed;
  if(film)review.select();
}
function requestShot(i){
  return query('shot',{...ref,seq:shots[i].seq,revision:frame.revision});
}
async function show(i,play=true){
  const id=++loadId;
  stop();
  $('caption').textContent='正在载入第 '+(i+1)+' 杆…';
  $('transport').hidden=true;
  $('retryLie').disabled=$('shareFrame').disabled=true;
  let result;
  try{
    result=cache?.i===i?await cache.data||await requestShot(i):await requestShot(i);
  }catch(e){if(id===loadId)throw e;return}
  if(id!==loadId)return;
  index=i;
  cache=i+1<shots.length?{i:i+1,data:requestShot(i+1).catch(()=>null)}:null;
  $('chapter').value=i;
  $('prevShot').disabled=!i;$('nextShot').disabled=i===shots.length-1;
  $('retryLie').disabled=$('shareFrame').disabled=false;
  $('transport').hidden=false;
  if(view.subject||view.preset.startsWith('pin-')||
      view.preset==='pocket'&&!result.events.some(e=>e.kind==='pot')||
      view.preset==='impact'&&!result.events.some(e=>e.kind==='contact'))view.stop();
  const u=travel(result.action.drive,result.state.max_drive,prefs.linear);
  const f=film={result,time:-520,lastTime:performance.now(),replay:true,paused:!play||document.hidden,
                tick,back:result.pull??backswing(u,result.action.elevation_deg)};
  function tick(now){
    if(f!==film||f.paused)return;
    const dt=Math.min(90,Math.max(0,now-f.lastTime))*f.rate;
    f.lastTime=now;f.time=Math.min(result.duration,f.time+dt);
    if(prefs.sound)audio.tick(f.time,f.rate);
    if(f.time>=result.duration){
      f.paused=true;audio.endRoll();
      if(chain&&i+1<shots.length){
        const stamp=f.lastTime;
        advance=setTimeout(()=>{
          if(f===film&&f.paused&&chain&&f.lastTime===stamp&&!document.hidden&&!$('links').open)
            show(i+1).catch(fail);
        },850);
      }
    }else f.frame=requestAnimationFrame(tick);
    review.show();paint();
  }
  audio.reset(result);review.open();controls();paint();
  if(!f.paused)f.frame=requestAnimationFrame(tick);
}
async function open(){
  frame=await query('read',ref);
  for(const e of frame.events){
    const calls=e.decisions.map(d=>d.decision==='nominate'&&d.ball?'指定'+nameOf(d.ball):decision[d.decision]||d.decision);
    if(!e.shot&&decision[e.kind])calls.push(decision[e.kind]);
    if(shots.length)shots.at(-1).after.push(...calls);
    if(e.shot)shots.push({...e,after:[]});
  }
  if(!shots.length)throw Error('本局暂无可回放的击球。');
  $('library').hidden=true;
  $('strip').hidden=false;
  $('retryLie').disabled=$('shareFrame').disabled=$('prevShot').disabled=$('nextShot').disabled=true;
  document.body.classList.add('watching','reviewing');
  $('frameName').textContent=title(frame)+' · '+shots.length+' 杆';
  $('shareFrame').hidden=!!ref.link;
  $('leave').textContent='从首杆播放';
  $('leave').title='从第一杆开始连播';
  $('chapters').append($('mode'),$('pinView'));
  $('pinView').hidden=true;
  for(const [i,s] of shots.entries()){
    const details=[label(s),...s.after].join(' · ');
    $('chapter').add(new Option(`第 ${i+1} 杆 / ${shots.length}　${who(s.player)}　${details}`,i));
  }
  prefs=playerOptions({$,setupOptions:new URLSearchParams(),online:false,paint,mix:()=>audio?.mix()}).prefs;
  prefs.three=true;
  const geometry=JSON.parse(document.querySelector('meta[name=table]').content);
  view=await playerViews(canvas,geometry,prefs,controls);
  audio=shotAudio(prefs,p=>view.soundPosition(p),r=>view.returnSounds(r));
  function sound(){ $('audioToggle').textContent=prefs.sound?'静音':'开声音' }
  sound();
  $('audioToggle').onclick=()=>{
    prefs.sound=!prefs.sound;
    if(prefs.sound){audio.unlock();if(film)audio.reset(film.result,film.time)}else audio.stop();
    sound();
  };
  review=reviewControls({view:()=>view,film:()=>film,render:paint,close:home,audio,allowSound:()=>prefs.sound});
  orbit=lookAround(canvas,{view:()=>view,enabled:()=>film&&view.spatial,changed:()=>review.select()});
  canvas.setAttribute('aria-label','回放球桌。拖动绕台，滚轮或双指缩放，点球跟随。');
  $('mode').onclick=async()=>{await view.select(!view.spatial);controls();paint()};
  $('prevShot').onclick=()=>show(index-1).catch(fail);
  $('nextShot').onclick=()=>show(index+1).catch(fail);
  $('chapter').onchange=e=>show(Number(e.target.value)).catch(fail);
  $('leave').onclick=()=>{
    if(!chain)$('continuous').click();
    show(0).catch(fail);
  };
  $('continuous').onclick=()=>{
    chain=!chain;
    $('continuous').setAttribute('aria-pressed',chain);
    $('continuous').textContent=chain?'整局连播':'单杆回放';
  };
  window.addEventListener('resize',()=>view.resize());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)review.pause()});
  window.addEventListener('keydown',e=>{
    if(!$('links').open&&!e.target.closest('button,input,select'))review.key(e);
  });
  document.addEventListener('pointerdown',()=>{if(prefs.sound)audio.unlock()},{once:true});
  const n=Number(address.get('shot'));
  await show(Number.isInteger(n)&&n>0&&n<=shots.length?n-1:0);
}

async function practice(balls,settings,active){
    const api=SnookerClient.request;
    const current=await api('session');
    const saved=SnookerClient.saved();
    const existing=current?.version>1?current:saved;
    if(existing&&!existing.done&&!confirm('将替换当前个人球桌及其续局进度。原回放仍会保留。确定进入练习？'))return;
    if(!active())return;
    const {nonce,table}=await api('enter',{});
    if(table.version>1&&table.version!==current?.version)throw Error('个人球桌已变化，请重新确认。');
    document.documentElement.dataset.web=nonce;
    await api('reset',{version:table.version,newFrame:true,mode:'practice',balls,
      cloth:settings.cloth,cue_profile:settings.cue_profile});
    location.assign('/game');
}

$('retryLie').onclick=async()=>{
  if(!film)return;
  review.pause();
  clearTimeout(advance);
  const r=film.result;
  $('retryLie').disabled=true;
  try{
    await practice(r.start,r.before,()=>film?.result===r);
  }catch(e){$('caption').textContent=e.message}
  finally{$('retryLie').disabled=false}
};
$('shareFrame').onclick=()=>{
  clearTimeout(advance);review.pause();
  if($('shareUrl').value){
    $('shareUrl').value=$('shareUrl').value.split('&shot=')[0]+'&shot='+(index+1);
    $('linkStatus').textContent='从第 '+(index+1)+' 杆开始 · 链接包含整局';
  }
  $('revokeLink').hidden=!frame.shared;
  $('makeLink').textContent=frame.shared?'替换旧链接':'生成链接';
  $('links').showModal();
};
$('dismiss').onclick=()=>$('links').close();
$('makeLink').onclick=async()=>{
  $('makeLink').disabled=true;
  try{
    const {link,expires}=await query('share',{...ref,revision:frame.revision});
    frame.shared=true;
    $('shareUrl').value=location.origin+'/replays#link='+link+'&shot='+(index+1);
    $('shareUrl').hidden=$('copyLink').hidden=$('revokeLink').hidden=false;
    $('makeLink').hidden=true;$('linkStatus').textContent='从第 '+(index+1)+' 杆开始 · 有效至 '+date(expires);
  }catch(e){$('linkStatus').textContent=e.message}
  finally{$('makeLink').disabled=false}
};
$('copyLink').onclick=async()=>{
  try{await navigator.clipboard.writeText($('shareUrl').value);$('linkStatus').textContent='链接已复制'}
  catch{$('shareUrl').select();$('linkStatus').textContent='请手动复制上面的链接'}
};
$('revokeLink').onclick=async()=>{
  try{
    await query('revoke',ref);
    frame.shared=false;$('shareUrl').value='';
    $('shareUrl').hidden=$('copyLink').hidden=$('revokeLink').hidden=true;
    $('makeLink').hidden=false;$('makeLink').textContent='生成链接';$('linkStatus').textContent='分享已撤销';
  }catch(e){$('linkStatus').textContent=e.message}
};
(ref.id||ref.link?open():library()).catch(fail);
