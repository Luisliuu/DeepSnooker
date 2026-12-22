'use strict';
const $=id=>document.getElementById(id),art=RoomArt,table=$('table');
// Present only in documents served by the multi-user web host.
const webTable=document.documentElement?.dataset?.web;
let roomExpired=false;
const paths={
 history:'M3 12a9 9 0 1 1 2 6 M3 5v7h6 M12 7v5l3 2',
 code:'M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
 sound:'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
 mute:'M3 9h4l5-4v14l-5-4H3z M16 10l5 5 M21 10l-5 5',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14 M12 17h.01',
 chevron:'M6 9l6 6 6-6',undo:'M9 5 3 10l6 5 M3 10h11a6 6 0 0 1 6 6v2',
 redo:'M15 5l6 5-6 5 M21 10H10a6 6 0 0 0-6 6v2',
 refresh:'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
 open:'M3 17V6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2 M3 18l3-7h16l-3 8H3z',
 save:'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
 aim:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M12 2v5 M12 17v5 M2 12h5 M17 12h5 M12 12h.01',
 play:'M6 4l13 8-13 8z',pause:'M8 5v14 M16 5v14',skip:'M4 5l11 7-11 7z M19 5v14',
 sliders:'M3 6h6 M13 6h8 M3 12h11 M18 12h3 M3 18h3 M10 18h11 M9 4v4h4V4z M14 10v4h4v-4z M6 16v4h4v-4z',
 close:'M5 5l14 14 M5 19 19 5'
};
function icon(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(b=>{
  b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon));
  if(b.title)b.setAttribute('aria-label',b.title);
});
const names={cue:'母球',red:'红球',green:'绿球',yellow:'黄球',brown:'棕球',blue:'蓝球',pink:'粉球',black:'黑球',any:'任意球',color:'彩球'};
const pockets=art.pockets||{LB:'左下袋',RB:'左上袋',LT:'右下袋',RT:'右上袋',LM:'下中袋',RM:'上中袋'};
const cloths={standard:'标准台呢',fast:'快速台呢',replay:'回放台呢'};
const cues={auto:'自动',low:'低挤压',standard:'标准挤压',high:'高挤压',off:'关闭'};
const levels=['精确出杆','小幅波动','基准波动','较大波动'];
const defaultShot=()=>({drive:1.178,azimuth_deg:68.88197,left_mm:0,up_mm:0,elevation_deg:1.5});
let shot=defaultShot(),state=null,last=null,preview=null,edit=false,placement=null,drag=null;
const pivot=CuePivot.mount(changeTip),strokePivots=new WeakMap();
let playing=null,paused=false,elapsed=0,pull=0,busy=false,online=false,auto=false,audio=true,ac=null;
let recommendation=false;
let railPose=null,railPending=false,railQueued=null;
const poseKey=()=>[state?.version,shot.azimuth_deg,shot.left_mm,shot.up_mm,shot.elevation_deg,shot.tip_crown_mm].join('/');
const limitNow=()=>playing?playing.clearance:railPose?.key===poseKey()?railPose.value:null;
function actualShot(){
  const floor=limitNow();
  return floor?.raised?{...shot,elevation_deg:floor.effective_deg}:shot
}
function showRail(){
  const limit=limitNow(),badge=$('railLimit');
  const a=actualShot();
  const frame=playing?strokePivots.get(playing)??null:pivot.frame(a);
  const hit=pivot.paint(a,tipLimit(),frame,limit?.allowed!==false);
  art.contact(a.left_mm,a.up_mm,tipLimit(),hit);
  $('pitch').value=a.elevation_deg;$('elevation').value=format(a.elevation_deg);
  const spans=limit?.ranges_deg||[],end=state?.max_elevation_deg||85;
  let stops=[],cursor=0;
  for(const [lo,hi] of spans){
    if(lo>cursor)stops.push('#c4814960 '+cursor*100/end+'% '+lo*100/end+'%');
    stops.push('transparent '+lo*100/end+'% '+hi*100/end+'%');cursor=hi
  }
  if(cursor<end)stops.push('#c4814960 '+cursor*100/end+'% 100%');
  $('pitch').style.setProperty('background-image',limit?'linear-gradient(to right,'+stops.join(',')+')':'none');
  fill($('pitch'));
  badge.hidden=!!(edit||!limit||state?.done||spans.length===1&&spans[0][0]===0&&spans[0][1]===end);
  if(!limit)return;
  const ball=limit.ball||limit.blockers?.[0]?.ball;
  const where=ball?nameOf(ball):({wood:'木库',leather:'袋口',jaw:'库头',cushion:'胶边'})[limit.part]||'库边';
  const text=spans.map(([lo,hi])=>lo===hi?lo:lo+'–'+hi).join(' / ')+'°';
  badge.classList.toggle('lifted',!limit.allowed||limit.raised);
  badge.textContent=!limit.allowed?'受阻 · 请改打点':where+' · '+text;
  badge.title='请求 '+format(limit.requested_deg)+'°。'+(limit.allowed?'可用仰角 '+text+'，实打 '+format(limit.effective_deg)+'°。移开障碍后恢复请求值。':'请提高打点或调整出杆方向。')+
    (limit.blockers||[]).map(b=>nameOf(b.ball)+' 阻挡 '+b.from_deg.toFixed(2)+'–'+b.to_deg.toFixed(2)+'°').join('，');
  if(!limit.allowed)$('shoot').disabled=true
}
async function resolvePose(){
  if(railPending||!railQueued)return;
  railPending=true;
  const item=railQueued;railQueued=null;
  try{
    const value=await api('clearance',{version:item.version,action:item.action});
    if(!playing&&!busy&&item.key===poseKey()){
      railPose={key:item.key,version:item.version,value};
      $('shoot').disabled=blocked()||state.done||needsRuling()||!value.allowed;
      showRail();draw()
    }
  }catch(e){
    if(item.key===poseKey()&&!playing&&!busy)$('railLimit').title=e.message
  }finally{railPending=false;if(railQueued)resolvePose()}
}
function checkRail(){
  if(!state)return;
  showRail();
  if(edit||playing||state.done||computerTurn()||needsRuling()||limitNow()||!online){railQueued=null;return}
  railQueued={key:poseKey(),version:state.version,action:{...shot}};
  resolvePose()
}
let timer,toastTimer,autoTimer,versionPreview=0,noise=0,records=[],raf,hover=null,custom=null;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const nameOf=k=>k==='red'?names.red:k?.startsWith('red')?'红球 '+k.slice(3):names[k]||'无';
const format=(x,n=2)=>String(+x.toFixed(n));
const computerTurn=()=>!!state&&!state.done&&state.cpu!=null&&state.turn===state.cpu;
const strategyNames={attack:'进攻',safety:'防守',escape:'解球',play_again:'让杆',replace:'复位重解',claim:'确认获胜',choose_break:'选择开球方'};
let cpuTimer,cpuPaused=false,lastPlan=null,humanShot=null;
function aiChoice(p){
  if(!p?.strategy)return '';
  const steps=[];
  for(const d of p.decisions){
    if(d.decision==='accept')steps.push('接受现位');
    if(d.decision==='choose_break'&&p.action)steps.push(d.value===p.player?'自己开球':'让对方开球');
    if(d.decision==='place')steps.push('D 区选位');
    if(d.decision==='nominate')steps.push((p.free_ball?'自由球选':'指定')+nameOf(d.ball))
  }
  steps.push(strategyNames[p.strategy]);
  if(p.target&&!p.decisions.some(d=>d.ball===p.target))steps.push(nameOf(p.target));
  if(p.pocket)steps.push(pockets[p.pocket]);
  return 'AI · '+steps.join(' · ')
}
function scheduleCPU(){
  clearTimeout(cpuTimer);
  if(!computerTurn()||busy||playing||!online||cpuPaused||$('dialog').open||(webTable&&document.hidden))return;
  const version=state.version;
  cpuTimer=setTimeout(()=>{
    if(computerTurn()&&!cpuPaused&&state.version===version&&!$('dialog').open&&(!webTable||!document.hidden))execute('cpu')
  },680)
}
function pauseCPU(){
  cpuPaused=!cpuPaused;
  if(!cpuPaused&&playing&&paused){paused=false;syncShotAudio()}
  buttons();scheduleCPU();
  if(cpuPaused)toast('AI 已暂停，已提交的杆会照常完成')
}
function cpuElection(data){
  last=null;lastPlan=data.plan;
  const label=aiChoice(lastPlan)+' · '+lastPlan.reason;
  display(data.state);
  $('note').textContent=label;$('note').title=label;toast(label);
  records.unshift({n:'—',summary:label});records.length=Math.min(100,records.length)
}
const desk=createDesk();
const blocked=()=>!state||!online||busy||!!playing||auto||computerTurn();
function toast(msg){
  clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3600);
}
function hint(msg){$('hint').hidden=!msg;$('hint').textContent=msg||''}
let renderFailed=false,polling=false;
function connection(ok,error){
  online=ok;
  $('status').textContent=ok?(webTable?'在线球房':'本机引擎在线'):roomExpired?'球桌已过期':'正在重连';
  $('status').classList.toggle('online',ok);
  $('problem').hidden=ok;
  if(webTable){
    $('retry').hidden=ok;
    if(!ok){
      if(roomExpired&&SnookerClient.saved()){
        $('problemTitle').textContent='球桌已断开';
        $('problemDetail').textContent='可从这个浏览器上次保存的位置继续。';
        $('retry').textContent='恢复本机存档';
        return;
      }
      $('problemTitle').textContent=roomExpired?'请重新进入球房':'正在重新连接服务器';
      $('problemDetail').textContent=error?.message||'请检查网络，稍后重试。'
    }
    return
  }
  if(!ok){
    $('problemTitle').textContent='暂时读不到球局，正在重连';
    $('problemDetail').textContent=(error?.message||'本机服务未响应')+'。请保留 DeepSnooker 控制窗口，从窗口点击「打开球房」。';
  }
}
function renderingFailure(error){
  if(renderFailed)return;
  console.error('球桌绘制失败',error);
  renderFailed=true;online=false;auto=false;
  clearTimeout(cpuTimer);clearTimeout(autoTimer);cancelPreview();
  $('status').classList.remove('online');$('status').textContent='球桌绘制失败';
  $('problem').hidden=false;$('retry').hidden=false;
  $('problemTitle').textContent='浏览器未能绘制球桌';
  $('problemDetail').textContent=webTable?'请用支持 WebGL 2 的浏览器打开，或切换到 2D 球房。'+error.message:'请保留控制窗口，将里面的完整地址复制到新版 Edge 或 Chrome 打开。错误信息　'+error.message;
  buttons()
}
async function restoreWebGame(button){
  if(busy||playing||button.disabled)return;
  button.disabled=true;
  try{
    await SnookerClient.restore(undefined,!roomExpired&&state?.version===1);
    location.reload();
  }catch(error){
    if(roomExpired)$('problemDetail').textContent=error.message;
    else hint(error.message);
    button.disabled=false;
  }
}
$('retry').onclick=()=>roomExpired&&SnookerClient.saved()?restoreWebGame($('retry')):location.reload();
async function api(path,data){
  try{
    return await SnookerClient.request(path,data===undefined?undefined:{version:state.version,...data});
  }catch(e){
    if(webTable&&e.status===410){
      roomExpired=true;stopAuto();clearTimeout(cpuTimer);connection(false,e);buttons()
    }
    throw e
  }
}
// Studio serves the same recording bank to the 3D and flat pages. The
// standalone core has no Studio resources and keeps its oscillator fallback.
let recorded=null,music=null;
function syncShotAudio(){
  music?.focusShot(!!playing&&!paused&&!document.hidden);
  if(!recorded)return;
  recorded.mix();
  if(!audio||!playing||paused||document.hidden)recorded.stop();
  else recorded.reset(playing,Math.max(0,elapsed));
}
if(art.soundPosition||window.location?.pathname==='/flat'){
  const prefs={get sound(){return audio},volume:80,get venue(){return art.options?.venue||'club'}};
  const project=art.soundPosition||(p=>({pan:p?clamp((2*p[1]*1000/SnookerBoard.L-1)*.68,-.85,.85):0,attenuation:1}));
  import('/play/music.js').then(({studioPlayer})=>{
    music=studioPlayer($('tools'));
  }).catch(e=>console.warn('背景音乐加载失败',e));
  import('/play/sound.js').then(({shotAudio})=>{
    recorded=shotAudio(prefs,project,r=>art.returnSounds?.(r));
    syncShotAudio();
  }).catch(e=>console.warn('台球录音加载失败',e));
  document.addEventListener('visibilitychange',syncShotAudio);
  window.addEventListener('pagehide',()=>recorded?.stop());
}
function unlock(){
  if(recorded){recorded.unlock();return}
  if(audio&&window.AudioContext){if(!ac)ac=new AudioContext();if(ac.state==='suspended')ac.resume()}
}
function sound(kind){
  if(!audio||!ac)return;
  const o=ac.createOscillator(),g=ac.createGain(),now=ac.currentTime;
  const [f,d,level]=({out:[165,.17,.09],pot:[240,.18,.11],contact:[1400,.046,.048],rail:[370,.065,.07],cue:[770,.085,.08]})[kind];
  o.frequency.setValueAtTime(f,now);o.frequency.exponentialRampToValueAtTime(.45*f,now+d);
  g.gain.setValueAtTime(level,now);g.gain.exponentialRampToValueAtTime(.0001,now+d);
  o.connect(g);g.connect(ac.destination);o.start();o.stop(now+d)
}
const needsRuling=()=>!!(state?.pending||state?.tie_choice);
const handActive=()=>state?.in_hand&&!needsRuling()&&!edit&&!playing;
const player=i=>state?.cpu!=null?(i===state.cpu?'AI':'你'):(i?'B':'A');
function instructions(){
  if(state?.mode!=='match')return '点击瞄准，拖动球摆位';
  if(computerTurn())return '等待 AI 决定下一步';
  if(needsRuling())return '请先在球台上方选择如何继续';
  if(state.done)return state.ending;
  if(state.in_hand)return '拖动母球可重新选位，点击台面瞄准';
  return '点击瞄准 · 进入摆球模式编辑会重新计分'
}
function ruling(lock){
  const s=state,bar=$('ruling');
  bar.hidden=true;
  if(!s||s.mode!=='match'||edit)return;
  const p=s.pending,who=player(s.turn),items=[];
  function button(id,label,tip,primary=false){
    return '<button type="button" data-choice="'+id+'" title="'+tip+'"'+(primary?' class="take"':'')+'>'+label+'</button>'
  }
  function review(id,label,checked,tip){
    return '<label class="check" title="'+tip+'"><input type="checkbox" data-review="'+id+'" '+(checked?'checked':'')+'>'+label+'</label>'
  }
  if(playing){
    if(playing.plan?.strategy)items.push('<strong>'+aiChoice(playing.plan)+'</strong><span>'+playing.plan.reason+'</span>');
    else items.push('<strong>'+player(playing.player)+' 出杆</strong>')
  }else if(computerTurn()){
    items.push('<strong>'+(cpuPaused?'AI 已暂停':busy?'AI 正在试算…':'轮到 AI')+'</strong>');
    if(p)items.push(p.reason+'，AI 得 '+p.penalty+' 分，正在选择如何继续');
    else if(s.tie_choice)items.push('平分争黑 · AI 选择开球方');
    else if(s.miss_count>=2)items.push('已警告 · 再次未先碰应击球将判负');
    else items.push('应击'+nameOf(s.on))
  }else if(s.done){
    items.push('<strong>'+(s.winner==null?'平局':player(s.winner)+' 获胜')+'</strong>'+s.ending)
  }else if(s.tie_choice){
    items.push('<strong>平分争黑</strong>抽签由 '+who+' 选择开球方',button('A',player(0)+' 开球','从 D 区开球'),button('B',player(1)+' 开球','从 D 区开球'))
  }else if(p){
    items.push('<strong>'+player(p.offender)+' 犯规</strong><span>'+p.reason+'，'+who+' 得 '+p.penalty+' 分</span>');
    if((!p.count&&p.failed)||p.free_review)items.push('<small>裁判复核</small>');
    if(p.count)items.push('<strong>再次 Miss</strong>');
    else if(p.failed)items.push(review('miss','判 Miss',p.miss,'裁判可根据是否尽力解球、是否需要罚分调整判罚'));
    if(p.free_review)items.push(review('free','自由球',s.free_ball,'裁判复核犯规后是否形成斯诺克。母球在手时考虑整个 D 区'));
    const why=p.failed&&!p.count?(p.needs_snookers?'已需要罚分，非故意漏击通常不判 Miss':!p.visible?'直线被挡，请裁定是否已尽力解球':''):'';
    let prompt=p.count?'再选复位重解将发出判负警告':why;
    if(s.in_hand)prompt+=(prompt?' · ':'')+'母球在手';
    items.push('<div class="options">'+button('accept',who+' 自己打','接受现位，有自由球可在下一步指定',true)+
      button('play_again','让杆 · 现位续打','让 '+player(p.offender)+' 从现位继续打，取消自由球')+
      (p.miss?button('replace','复位重解','恢复全部球位和原应击球，保留罚分，由犯规方再打'):'')+
      (prompt?'<small>'+prompt+'</small>':'')+'</div>');
  }else{
    if(s.miss_count)items.push('<strong>'+(s.miss_count>=2?'警告 · 再次未先碰应击球将判负':'已复位 · 请重新解球')+'</strong>');
    if(s.can_claim)items.push(button('claim','确认本局获胜','只余黑球，领先超过 7 分，可领取本局胜利'));
    if(s.in_hand)items.push('<strong>D 区手中球</strong><span>拖动母球选位</span>');
    if(s.free_ball||s.on==='color'){
      const free=s.free_ball,title=free?'指定自由球':'指定彩球';
      const keys=Object.keys(s.balls).filter(k=>k!=='cue'&&(free?(s.on==='red'?!k.startsWith('red'):k!==s.on):!k.startsWith('red')));
      items.push('<label>'+title+' <select id="nomination" aria-label="'+title+'"><option value="">'+
        (free?'不用自由球':'按首碰判断')+'</option>'+keys.map(k=>'<option value="'+k+'" '+(k===s.nomination?'selected':'')+'>'+nameOf(k)+'</option>').join('')+'</select></label>');
      if(s.nomination)items.push(ballHTML(s.nomination)+'<span>'+(free?'代替'+names[s.on]:'须先碰'+names[s.nomination])+'</span>');
    }
    if(s.preset==='freeball'&&!s.shots)items.push('<strong>自由球练习</strong>按空格轻打，留下蓝球遮挡红球的局面');
    if(s.preset==='freeball'&&s.shots===1&&s.free_ball)items.push(s.nomination==='blue'?'用「推荐一杆」试打蓝球进中袋':'选择蓝球代替红球');
    if(s.touching?.length)items.push('贴球 · '+s.touching.map(nameOf).join('、')+'，请打离');
  }
  if(!items.length)items.push('<strong>'+who+' 应击'+nameOf(s.on)+'</strong>');
  if(!playing&&lastPlan&&!s.done&&!computerTurn()&&!p&&!s.tie_choice&&(!last||last.plan===lastPlan)){
    items.push('<button id="whyAI" title="查看试杆与得分比较">查看 AI 决策</button>')
  }

  if(!playing&&!s.done&&!p&&!s.tie_choice)items.push('<small class="leftPoints">台面剩余 '+s.remaining+' 分</small>');
  bar.innerHTML=items.join('');bar.hidden=false;
  for(const el of bar.querySelectorAll('button,input,select')){
    el.disabled=lock;
    if(el.id==='whyAI'){el.onclick=()=>$('analysis').click();continue}
    const id=el.dataset.choice;
    if(id)el.onclick=()=>execute('decision',id==='A'||id==='B'?{decision:'choose_break',value:id==='A'?0:1}:{decision:id});
    else el.onchange=()=>execute('decision',el.dataset.review?{decision:el.dataset.review,value:el.checked}:{decision:'nominate',ball:el.value||null});
  }
}
function draw(){
  if(!state)return;
  // While dragging, keep the last verified pose on screen. Never briefly drop
  // the camera back to the originally requested (potentially obstructed) tilt.
  if(!playing&&!edit&&!drag?.moved&&railPending&&railPose?.version===state.version&&!limitNow()&&!busy)return;
  art.paint({balls:state.balls,caught:state.caught,shot:actualShot(),preview:$('guide').checked&&!edit&&!state.done?preview:null,
    pivot:playing?strokePivots.get(playing):pivot.frame(shot),
    inHand:handActive(),playing,time:elapsed,ghost:drag?.moved?drag:null,hideCue:!limitNow()?.allowed||edit||state.done||computerTurn()||needsRuling()||!!drag?.moved,pull,highlight:hover,obstruction:!edit&&$('guide').checked&&(limitNow()?.ball||limitNow()?.blockers?.[0]?.ball),guide:$('guide').checked})
}
function fill(el){el.style.setProperty('--v',100*(+el.value- +el.min)/(+el.max- +el.min)+'%')}
function tipLimit(){return state?.tip_radius_mm??13}
function fields(){
  $('power').value=shot.drive;$('drive').value=format(shot.drive,3);
  showRail();
  $('side').value=format(shot.left_mm);$('up').value=format(shot.up_mm);
  $('angle').value=format(shot.azimuth_deg,4);
  fill($('power'));fill($('pitch'));
}
function score(){
  if(!state)return;
  const s=state,m=s.mode==='match';
  const labels=m?(s.cpu==null?['选手 A','选手 B','当前单杆']:[player(0),player(1),'当前单杆']):['总得分','当前单杆','最高单杆'];
  const scores=m?[...s.scores,s.break_score]:[s.scores[0],s.break_score,s.best];
  for(let i=1;i<=3;i++){
    $('label'+i).textContent=labels[i-1];$('score'+i).textContent=scores[i-1];
    $('score'+i).style.color=(m?s.turn===i-1:i===1)?'var(--accent)':''
  }
  $('count').textContent=s.shots;
  $('on').innerHTML=m?'<small>'+(s.done?'本局结束':player(s.turn)+(needsRuling()?' 选择':' 应击'))+'</small><span>'+
    (s.done?(s.winner==null?'平局':player(s.winner)+' 获胜'):nameOf(s.nomination||s.on))+'</span>':
    '<small>台上球数</small><span>'+Object.keys(s.balls).length+' / 22</span>';
}
function buttons(){
  if(paused)recorded?.stop();
  const lock=blocked();ruling(lock);
  pivot.lock(lock);
  for(const key of ['guide','aim','edit','preset','mode','upload','restart','neutral','side','up','drive','power',
    'angle','plus','minus','pitch','elevation','center','settings','conditions','shoot','suggest']){
    $(key).disabled=lock||((state?.done||needsRuling())&&['shoot','suggest'].includes(key))||(needsRuling()&&key==='edit')
  }
  if(limitNow()?.allowed===false)$('shoot').disabled=true;
  $('tip').style.pointerEvents=lock?'none':'';
  $('auto').disabled=!auto&&(lock||state?.done||needsRuling());
  $('auto').hidden=state?.cpu!=null;
  $('analysis').hidden=state?.cpu==null;
  $('analysis').disabled=!lastPlan||busy;
  $('stop').hidden=!auto&&!computerTurn()&&!(playing?.plan?.strategy);
  $('stop').textContent=auto?'停止连打':cpuPaused?'继续 AI':'暂停 AI';
  const controlLock=busy||!!playing||auto||!online;
  for(const id of ['mode','preset','level','restart'])$(id).disabled=controlLock;
  $('auto').innerHTML=auto?icon('pause')+'停止连打':icon('play')+'自动连打';
  $('undo').disabled=controlLock||!state?.can_undo;$('redo').disabled=controlLock||!state?.can_redo;
  $('replay').disabled=busy||!last||auto||(!playing&&computerTurn());
  $('replay').innerHTML=icon(playing&&!paused?'pause':'play');
  $('replay').title=playing?(paused?'继续':'暂停'):'回放上一杆';
  $('replay').setAttribute('aria-label',$('replay').title);
  $('skip').hidden=$('time').hidden=$('timeline').hidden=!playing;$('note').hidden=!!playing;
  $('save').disabled=lock;
  $('context').style.pointerEvents=lock?'none':'';
  desk.sync();
}
function ballHTML(k){return '<i class="marble" style="--ball:'+art.color(k)+'"></i>'}
function lateral(value,unit){
  if(Math.abs(value)<.005)return '0'+unit;
  return (value>0?'左 ':'右 ')+Math.abs(value).toFixed(2)+unit
}
function tray(){
  if(!state)return;
  const r=playing||preview, hit=r?.strike;
  const speed=r?.initial_speed_m_s;
  $('pace').textContent=Math.round(100*shot.drive/Number($('power').max))+'%'+
    (Number.isFinite(speed)?' · '+speed.toFixed(2)+' m/s':'');
  const over=r?.flight?.over.map(e=>nameOf(e.ball)).join('、');
  $('squirt').textContent=!edit&&hit&&(r.action.left_mm||hit.deflection_deg)?
    (hit.mode==='manual'?'手动偏角 ':'挤压 ')+lateral(hit.deflection_deg,'°'):'';
  $('aim').classList.toggle('chosen',!edit);$('edit').classList.toggle('chosen',edit);
  if(edit){
    const red=Array.from({length:15},(_,i)=>'red'+(i+1)).find(k=>!state.balls[k]);
    $('context').innerHTML=['red','yellow','green','brown','blue','pink','black'].map(k=>{
      const id=k==='red'?red:k, valid=id&&!state.balls[id];
      return '<button class="add '+(placement===id?'sel':'')+'" title="添加'+names[k]+'" data-id="'+(id||'')+'" '+(valid?'':'disabled')+'>'+ballHTML(k)+'</button>'
    }).join('')+'<button class="link" id="clear">只留母球</button>';
    document.querySelectorAll('.add').forEach(b=>b.onclick=()=>{
      placement=placement===b.dataset.id?null:b.dataset.id;tray();hint(placement?'点击空位放置'+nameOf(placement):'拖动摆球 · 右键移除目标球')
    });
    $('clear').onclick=()=>{if(!blocked())editBalls({cue:state.balls.cue})};
  }else{
    const first=preview?.first;
    $('context').innerHTML=playing?'正在回放第 '+playing.state.shots+' 杆':state.done?'本局已结束':
      preview?.off_table?.length?preview.off_table.map(nameOf).join('、')+' 飞出台面':
      over?(preview.foul?'跳球犯规':'越过'+over)+(first?' · 首碰'+nameOf(first):''):
      first&&$('guide').checked?ballHTML(first)+' 预计首碰 '+(preview.first_contacts||[first]).map(nameOf).join('、')+
        (preview.pots[first]?' · '+pockets[preview.pots[first]]:'')+
        (preview.scratch?' · 母球落袋':'') :
      preview?.left_at_550_mm!=null&&$('guide').checked&&(shot.left_mm||state.preset==='spin')?
        '前进 550 mm · 净偏'+lateral(preview.left_at_550_mm,' mm'):'';
  }
}
function cancelPreview(){preview=null;clearTimeout(timer);versionPreview++}
function plan(){
  cancelPreview();checkRail();tray();draw();
  if(!state||state.done||needsRuling()||computerTurn()||edit||playing||auto||!$('guide').checked||busy||!online)return;
  const v=versionPreview;
  timer=setTimeout(async()=>{
    try{
      const result=await api('preview',{action:shot});
      if(v!==versionPreview)return;
      preview=result;railPose={key:poseKey(),version:state.version,value:result.clearance};showRail();tray();draw()
    }catch(e){if(v===versionPreview)$('context').textContent=e.message}
  },145);
}
function display(s,resetShot=false){
  state=s;recommendation=false;
  if(webTable){
    const offer=$('localResume');
    if(s.version!==1)offer?.remove();
    else if(!offer&&SnookerClient.saved()){
      const button=document.createElement('button');
      button.type='button';button.id='localResume';button.textContent='恢复本机存档';
      button.onclick=()=>restoreWebGame(button);
      $('status').before(button);
    }
  }
  if(needsRuling())edit=false;
  for(const id of ['power','drive'])$(id).max=s.max_drive??4;
  for(const id of ['pitch','elevation'])$(id).max=s.max_elevation_deg??30;
  for(const id of ['side','up']){$(id).min=-tipLimit();$(id).max=tipLimit()}
  $('preset').value=s.preset;$('mode').value=s.cpu==null?s.mode:s.cpu?'human':'computer';
  $('levelBox').hidden=s.cpu==null;$('level').value=s.level||'standard';
  $('clothLabel').textContent=cloths[s.cloth];
  if(s.preset==='custom')custom=s.setup||s.balls;
  if(resetShot){
    shot=defaultShot();
    if(s.preset==='cut'){shot.azimuth_deg=0;shot.drive=.971}
    if(s.preset==='draw'){shot.azimuth_deg=0;shot.drive=2.7;shot.up_mm=-tipLimit()}
    if(s.preset==='line'){shot.azimuth_deg=158.58779;shot.drive=.967}
    if(s.preset==='freeball'){shot.azimuth_deg=0;shot.drive=.1}
    if(s.preset==='rack'){shot.azimuth_deg=86.99212;shot.drive=.86}
    if(s.preset==='pack'){shot.azimuth_deg=90;shot.drive=2.4}
    if(s.preset==='spin'){shot.azimuth_deg=90;shot.drive=1.5;shot.left_mm=6;shot.elevation_deg=10}
    if(s.preset==='solo')shot.azimuth_deg=78;
    if(s.practice_shot){
      shot={...s.practice_shot};
      $('note').textContent=s.preset==='bridge'?'蓝球挡杆 · 调整打点查看可用仰角':s.preset==='rail'?'拖动打点观察最低仰角 · 贴库时自动抬杆':s.preset==='jump'?'中杆越过蓝球，落台再碰红球 · 可选 0.1× 慢放':'向右出杆，绕开蓝球后弯回碰红球';
    }
    if(last?.action)shot={...last.action}
  }
  fields();score();buttons();plan();scheduleCPU()
}
function stopAuto(){auto=false;clearTimeout(autoTimer);buttons()}
function trialSummary(plan){
  const q=plan?.evaluation;
  if(!q)return '';
  if(!q.completed)return ' · 试杆未完成';
  const skipped=q.samples-q.completed;
  return ' · 试杆 '+q.scored+'/'+q.completed+' 得分'+(skipped?'，'+skipped+' 杆中断':'')
}
function resultText(r){
  const balls=Object.keys(r.pots).map(nameOf).join('、');
  const foul=r.foul?(r.foul+(r.penalty?' · 罚 '+r.penalty+' 分':r.scratch?' · 母球已复位':'')):'';
  const over=r.flight?.over.map(e=>nameOf(e.ball)).join('、');
  const detail=over?'越过'+over+' · ':r.action.elevation_deg>=45&&r.first?'首碰'+nameOf(r.first)+' · ':'';
  return (r.plan?.strategy?aiChoice(r.plan)+' · ':'')+'第 '+r.state.shots+' 杆  ·  '+detail+(foul||(balls?balls+' 入袋  +'+r.points+' 分':'未进球'))+
    '  ·  碰库 '+r.events.filter(e=>e.kind==='rail').length+' 次'+trialSummary(r.plan)
}
function finish(natural=false){
  cancelAnimationFrame(raf);if(!playing)return;
  music?.focusShot(false);
  if(natural===true)recorded?.endRoll();else recorded?.stop();
  const r=playing;playing=null;paused=false;pull=0;elapsed=0;
  $('note').textContent=resultText(r);
  $('note').title=resultText(r);
  if(r.done||r.state.pending||r.state.tie_choice||Object.keys(r.state.balls).length===1)stopAuto();
  if(humanShot){shot=humanShot;humanShot=null}
  else if(r.clearance?.raised)shot={...shot,elevation_deg:r.clearance.requested_deg};
  display(r.state);
  if(auto)autoTimer=setTimeout(()=>execute('ai',{noise}),550);
}
function playback(r,rewatch=false){
  const duration=art.duration?.(r)??r.duration;
  cancelPreview();cancelAnimationFrame(raf);
  last=r;playing=r;edit=false;placement=null;hover=null;paused=false;elapsed=rewatch?0:-210;
  syncShotAudio();
  if(r.plan?.strategy){lastPlan=r.plan;humanShot={...shot}}
  shot={...r.action};fields();hint('');tray();buttons();
  if(!rewatch)recordShot(r);
  let prev=performance.now();
  function frame(now){
    if(!playing)return;
    const before=elapsed;
    if(!paused)elapsed+=Math.min(80,now-prev)*Number($('speed').value);
    prev=now;
    if(elapsed>=duration&&!paused){finish(true);return}
    if(elapsed<0){
      const f=1+elapsed/210;
      art.paint({balls:r.start,caught:r.caught_start,shot:r.action,pivot:strokePivots.get(r),pull:110*Math.sin(Math.PI*f)-14*f});
    }else{
      draw();
      if(recorded){
        if(audio&&!paused&&!document.hidden)recorded.tick(elapsed,Number($('speed').value));
      }else{
        if(before<0)sound('cue');
        const heard=new Set();
        for(const e of r.events)if(!e.support&&before<e.ms&&elapsed>=e.ms)heard.add(e.kind);
        for(const kind of heard)sound(kind);
      }
    }
    $('timeline').value=Math.max(0,elapsed);fill($('timeline'));
    $('time').textContent=(Math.max(0,elapsed)/1000).toFixed(1)+' / '+(duration/1000).toFixed(1)+' s';
    raf=requestAnimationFrame(frame)
  }
  $('timeline').max=duration;raf=requestAnimationFrame(frame)
}
function recordShot(r){
  records.unshift({n:r.state.shots,summary:resultText(r),speed:r.action.drive,angle:r.action.azimuth_deg});
  records.length=Math.min(100,records.length)
}
async function execute(kind,extra={}){
  if(busy||playing||!state||!online)return;
  clearTimeout(cpuTimer);busy=true;cancelPreview();buttons();unlock();
  hint(kind==='ai'||kind==='suggest'?'正在试算…':kind==='step'?'计算轨迹…':'');
  try{
    const data=await api(kind,extra);
    busy=false;hint('');$('note').removeAttribute('title');
    if(kind==='cpu'&&!data.action){cpuElection(data);return}
    if(kind==='step')strokePivots.set(data,pivot.frame(data.action));
    if(kind==='step'||kind==='ai'||kind==='cpu'){playback(data);return}
    if(kind==='reset'||kind==='undo'||kind==='redo'){
      lastPlan=null;cpuPaused=kind!=='reset'&&data.state.cpu===data.state.turn
    }
    if(kind==='suggest'){
      edit=false;placement=null;shot=data.action;fields();buttons();plan();
      recommendation=true;
      const label='推荐 · '+(data.via==='rail'?'一库解球 · ':'')+nameOf(data.target)+(data.pocket?' → '+pockets[data.pocket]:' · 以接触为目标');
      $('note').textContent=label+trialSummary(data);
      if(data.evaluation){
        const e=data.evaluation;
        const range=e.cue_r80_mm==null?'':' · 母球 80% 停点半径 '+Math.round(e.cue_r80_mm)+' mm';
        $('note').title='比较 '+data.candidates+' 种杆法'+trialSummary(data)+range+'。小样本仅供选杆参考。'
      }
      return;
    }
    last=null;placement=null;
    display(data.state,kind==='reset'&&!extra.balls);
    if(!data.state.practice_shot||kind!=='reset')$('note').textContent=kind==='cloth'?'已更新模拟设置':instructions()
  }catch(e){
    if(kind==='cpu')cpuPaused=true;
    busy=false;hint('');stopAuto();toast(e.message);display(state)
  }
}
async function poll(){
  if(roomExpired||(webTable&&state&&document.hidden))return;
  if(renderFailed||polling||busy||playing||drag||auto||$('dialog').open)return;
  const v=state?.version;
  let d;
  polling=true;
  try{
    d=await api('state'+(state?'?since='+v:''));
    if(d!==null&&!d?.state?.balls)throw new Error('球局数据不完整');
  }catch(error){
    if(!renderFailed&&!busy&&!playing&&v===state?.version){connection(false,error);buttons()}
    return
  }finally{polling=false}
  if(renderFailed||busy||playing||drag||v!==state?.version)return;
  try{
    const lost=!online;connection(true);
    if(!d){if(lost){buttons();plan();scheduleCPU()}return}
    if(d.last&&!d.last.action){edit=false;placement=null;cpuElection(d.last);return}
    if(state&&d.last&&d.state.version===v+1){playback(d.last);return}
    edit=false;placement=null;last=d.last;hint('');
    lastPlan=last?.plan?.strategy?last.plan:null;display(d.state,true);
    if(last){$('note').textContent=resultText(last);recordShot(last)}
    else if(!d.state.practice_shot)$('note').textContent=instructions()
  }catch(e){renderingFailure(e)}
}

function clearRecommendation(){
  if(!recommendation)return;
  $('note').textContent=last?resultText(last):instructions();
  $('note').removeAttribute('title');recommendation=false
}
function change(mutator){
  if(blocked())return;
  document.querySelectorAll('[data-route][aria-pressed=true]').forEach(b=>b.setAttribute('aria-pressed','false'));
  clearRecommendation();mutator();
  if(shot.azimuth_deg<0||shot.azimuth_deg>=360)shot.azimuth_deg=((shot.azimuth_deg%360)+360)%360;
  fields();plan()
}
function changeTip(mutator){
  change(()=>{
    const turn=pivot.adjust(shot,mutator);
    shot.azimuth_deg+=turn
  })
}
function aim(p){
  const [x,y]=state.balls.cue;
  if(Math.hypot(p[0]-x,p[1]-y)<.001)return;
  change(()=>shot.azimuth_deg=Math.atan2(p[1]-y,p[0]-x)*180/Math.PI)
}
function adjust(direction,step=.1){change(()=>shot.azimuth_deg+=direction*step)}
function toggleEdit(v){
  edit=v;placement=null;drag=null;hover=null;hint(v?'拖动摆球 · 右键移球 · 选择新球':'');
  if(v)$('note').textContent='编辑球形会重新计分，可撤销。拖出台面也可移除目标球。';
  else $('note').textContent=last?resultText(last):instructions();
  buttons();plan()
}
function editBalls(balls){
  const mode=Object.keys(balls).length===1?'practice':state.mode;
  placement=null;hover=null;execute('reset',{balls,mode,...(mode==='match'?seat():{})})
}
function nearest(p){
  return Object.keys(state.balls).find(k=>Math.hypot(p[0]-state.balls[k][0],p[1]-state.balls[k][1])<.031)
}
function inside(p){return p[0]>.0263&&p[0]<1.7517&&p[1]>.0263&&p[1]<3.5427}
function draggable(id){
  return id&&(edit||state.mode==='practice'||(id==='cue'&&handActive()))
}
function valid(id,p){
  if(handActive()&&(p[1]>.737||Math.hypot(p[0]-.889,p[1]-.737)>.2964))return false;
  return inside(p)&&Object.entries(state.balls).every(([k,v])=>k===id||Math.hypot(v[0]-p[0],v[1]-p[1])>=.0523875-1e-9)
}
function remove(id){
  if(!id||id==='cue')return;
  const balls={...state.balls};delete balls[id];editBalls(balls)
}
table.onpointerdown=e=>{
  if(e.button!==0||blocked()||drag||needsRuling())return;
  unlock();const p=art.coords(e),id=nearest(p);
  if(edit&&placement){
    if(!valid(placement,p)){toast('这里放不下，请选择台面内的空位');return}
    editBalls({...state.balls,[placement]:p});return;
  }
  if(edit&&!id){hint('选择要添加的球，再点空位');return}
  if(id&&!draggable(id)){
    if(id!=='cue'&&!state.done)aim(state.balls[id]);
    return
  }
  table.setPointerCapture(e.pointerId);hover=null;
  drag={id,p,x:e.clientX,y:e.clientY,moved:false,offset:id?p.map((x,i)=>state.balls[id][i]-x):[0,0]};
  if(!id)aim(p)
};
table.onpointermove=e=>{
  if(blocked())return;
  const p=art.coords(e);
  if(!drag){
    const id=nearest(p);table.style.cursor=draggable(id)?'grab':'crosshair';
    if(hover!==id){hover=id;draw()}return
  }
  if(!drag.id){aim(p);return}
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;
  drag.moved=true;drag.p=p.map((x,i)=>x-drag.offset[i]);drag.valid=valid(drag.id,drag.p);
  table.style.cursor='grabbing';draw()
};
table.onpointerleave=()=>{hover=null;draw()};
table.onpointerup=e=>{
  if(!drag)return;
  const d=drag;drag=null;table.style.cursor='crosshair';
  if(d.moved){
    if(handActive()){
      if(d.valid)execute('decision',{decision:'place',position:d.p});
      else toast('请将母球中心放在 D 区内或边线上，避开其他球');
    }else if(d.valid)editBalls({...state.balls,[d.id]:d.p});
    else if(!inside(d.p)&&d.id!=='cue'&&edit)remove(d.id);
    else toast('该位置超出台面或与其他球重叠');
  }else if(d.id&&!edit&&d.id!=='cue')aim(state.balls[d.id]);
  draw()
};
table.onpointercancel=()=>{drag=null;draw()};
table.oncontextmenu=e=>{e.preventDefault();if(!blocked()&&edit)remove(nearest(art.coords(e)))};
const tip=$('tip');
function setOffset(key,value){
  // Keep the edited axis. Reduce only the other offset if the combination is impossible.
  const r=tipLimit(),other=key==='left_mm'?'up_mm':'left_mm';
  shot[key]=clamp(value,-r,r);
  const available=Math.floor(Math.sqrt(Math.max(0,r*r-shot[key]**2))*100)/100;
  shot[other]=clamp(shot[other],-available,available)
}
function setTip(e){
  const [x,y]=art.tipPoint(e,tipLimit());
  changeTip(()=>{
    shot.left_mm=+x.toFixed(2);
    setOffset('up_mm',+y.toFixed(2))
  })
}
tip.onpointerdown=e=>{if(e.button!==0||blocked())return;tip.setPointerCapture(e.pointerId);setTip(e)};
tip.onpointermove=e=>{if(tip.hasPointerCapture(e.pointerId))setTip(e)};
tip.ondblclick=$('center').onclick=()=>changeTip(()=>{shot.left_mm=shot.up_mm=0});
for(const [id,key] of Object.entries({power:'drive',drive:'drive',angle:'azimuth_deg',pitch:'elevation_deg',elevation:'elevation_deg',side:'left_mm',up:'up_mm'})){
  const el=$(id);
  el[el.type==='range'?'oninput':'onchange']=()=>{
    if(!Number.isFinite(el.valueAsNumber)){fields();return}
    if(id==='side'||id==='up')return changeTip(()=>setOffset(key,el.valueAsNumber));
    change(()=>shot[key]=id==='angle'?el.valueAsNumber:clamp(el.valueAsNumber,+el.min,+el.max))
  };
  el.onkeydown=e=>{if(e.key==='Enter')el.blur()}
}
$('minus').onclick=()=>adjust(-1);$('plus').onclick=()=>adjust(1);
$('neutral').onclick=()=>change(()=>shot={...defaultShot(),azimuth_deg:shot.azimuth_deg-(pivot.frame(shot)?.turnDeg??0)});
$('aim').onclick=()=>toggleEdit(false);$('edit').onclick=()=>toggleEdit(true);
$('guide').onchange=plan;
$('undo').onclick=()=>execute('undo');$('redo').onclick=()=>execute('redo');
$('audio').onclick=()=>{
  audio=!audio;unlock();syncShotAudio();$('audio').innerHTML=icon(audio?'sound':'mute');
  $('audio').title=audio?'关闭音效':'打开音效';$('audio').setAttribute('aria-label',$('audio').title)
};
$('replay').onclick=()=>{
  unlock();
  if(playing){paused=!paused;syncShotAudio();buttons()}
  else if(last)playback(last,true)
};
$('timeline').oninput=()=>{if(playing){paused=true;elapsed=+$('timeline').value;buttons();draw()}};
$('skip').onclick=()=>finish();
$('shoot').onclick=()=>{if(!blocked())execute('step',{action:shot,noise})};
$('stop').onclick=()=>auto?stopAuto():pauseCPU();
const menu=$('tools');
document.addEventListener('click',e=>{
  if(menu.open&&(!menu.contains(e.target)||e.target.closest('button')))menu.open=false
});
menu.addEventListener('focusout',e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.open=false});
$('suggest').onclick=()=>execute('suggest',{noise});
$('auto').onclick=()=>{
  if(auto){stopAuto();return}
  if(blocked())return;
  auto=true;execute('ai',{noise});
};
function seat(){
  return state.cpu==null?{}:{cpu:state.cpu,level:state.level}
}
function reset(preset,mode,cpu=state.cpu,level=state.level){
  toggleEdit(false);
  const game={mode,cpu:mode==='match'?cpu:null,level};
  if(preset==='custom')return execute('reset',{balls:custom||state.balls,...game,on:mode===state.mode?state.initial_on:undefined});
  return execute('reset',{preset,...game});
}
$('preset').onchange=()=>{
  const k=$('preset').value;
  reset(k,['rack','freeball'].includes(k)?'match':['solo','draw','pack','spin','masse','jump','rail','bridge'].includes(k)?'practice':state.mode)
};
$('restart').onclick=()=>reset(state.preset,state.mode);
$('level').onchange=()=>execute('level',{level:$('level').value});
$('mode').onchange=()=>{
  const mode=$('mode').value;
  if(mode==='human'||mode==='computer'){
    const preset=['rack','freeball','line','cut','custom'].includes(state.preset)&&Object.keys(state.balls).length>1?state.preset:'rack';
    reset(preset,'match',mode==='human'?1:0);
  }else if(mode==='match'&&Object.keys(state.balls).length<2)reset('rack',mode,null);
  else if(state.cpu!=null||state.shots===0&&state.preset!=='custom')reset(state.preset,mode,null);
  else execute('reset',{balls:state.balls,mode})
};
$('save').onclick=()=>{
  const {balls,mode,cloth,on,cue_profile}=state;
  const file=new Blob([JSON.stringify({balls,mode:state.done?'practice':mode,cloth,on,cue_profile},null,2)],{type:'application/json'});
  const link=document.createElement('a');link.href=URL.createObjectURL(file);
  link.download='DeepSnooker-'+Date.now()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
};
$('upload').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];$('file').value='';
  if(!file)return;
  try{
    if(file.size>16384)throw Error();
    const d=JSON.parse(await file.text());
    if(!d?.balls)throw Error();
    await execute('reset',{balls:d.balls,mode:d.mode||'practice',cloth:d.cloth||state.cloth,on:d.on,cue_profile:d.cue_profile})
  }catch{toast('球形文件无效，请导入 16 KB 以内的 JSON 文件')}
};
function show(title,html){
  stopAuto();if(playing){paused=true;buttons()}
  $('title').textContent=title;$('content').innerHTML=html;
  $('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close();
$('home').onclick=()=>table.focus();
$('analysis').onclick=()=>{
  showPlan(lastPlan)
};
function showPlan(p){
  if(!p)return;
  const c=p.context;
  let body='<p><strong>'+aiChoice(p)+'</strong></p><p>'+p.reason+'。</p><p>决策时 AI '+(c.lead>0?'领先 '+c.lead+' 分':c.lead<0?'落后 '+(-c.lead)+' 分':'与对手同分')+'，台面剩余 '+c.remaining+' 分。</p>';
  if(p.position_model==='position_v1'){
    body+='<p>'+(p.level==='precise'?'精控连杆 · 出杆误差 0.25 倍':'连杆 · 出杆误差 0.55 倍')+'。在进攻时估算未来六杆得分，出杆后根据实际落点重新规划。</p>';
    if(p.sequence?.length){
      body+='<p><strong>预计球路</strong>　按计划打进时的母球落点，坐标单位为米。</p>'+
        '<table><tr><th>杆次</th><th>目标</th><th>球袋</th><th>力度</th><th>母球落点</th></tr>'+
        p.sequence.map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+nameOf(s.target)+'</td><td>'+pockets[s.pocket]+'</td><td>'+format(s.action.drive)+'</td><td>'+s.cue.map(n=>format(n,2)).join(' / ')+'</td></tr>').join('')+'</table>';
    }
  }else if(p.model==='pot_v1')body+='<p>大师 · 进球网络会比较 13 种瞄准偏移，并评估自己和对手的下一杆机会。最终选择由物理试打和裁判结果决定。</p>';
  if(p.alternatives.length){
    body+='<p>路线试算 '+p.tried+' 杆。下表比较候选杆法，同一组误差下各试打 '+p.alternatives[0].samples+' 次。次数只供比较，实际出杆另行抽样。</p>'+
      '<table><tr><th>目标</th><th>力度</th><th>得分</th><th>犯规</th><th>造成遮挡</th><th>评价</th></tr>'+
      p.alternatives.map(a=>'<tr><td>'+nameOf(a.target)+(a.pocket?' · '+pockets[a.pocket]:'')+'</td><td>'+format(a.action.drive)+'</td><td>'+a.scored+'</td><td>'+a.fouls+'</td><td>'+a.snookers+'</td><td>'+format(a.value)+'</td></tr>').join('')+'</table>';
  }
  const incomplete=p.alternatives.reduce((n,a)=>n+a.samples-a.completed,0);
  if(incomplete)body+='<p>有 '+incomplete+' 次试算未完成。评分已计入中断风险。</p>';
  if(p.elections)body+='<p>判罚选择的评价　'+Object.entries(p.elections).map(([k,v])=>({play:'自己打',play_again:'现位让杆',replace:'复位重解',choose_break:'对方开球'})[k]+' '+(v==null?'无可用杆法':format(v))).join('　')+'</p>';
  show('AI 决策',body+'<p>评价综合得分、下一杆机会、留球风险和局势。数值越高越有利，不代表胜率。</p>')
}
$('dialog').onclose=scheduleCPU;
$('history').onclick=()=>show('击球记录',records.length?
  '<p>当前页面最近 '+records.length+' 杆，含已撤销的试杆。逐杆记录实际出杆参数。</p><table><tr><th>结果</th><th>方位</th><th>力度</th></tr>'+
  records.map(r=>'<tr><td>'+r.summary+'</td><td>'+(r.angle==null?'—':format(r.angle)+'°')+'</td><td>'+(r.speed==null?'—':format(r.speed,3))+'</td></tr>').join('')+'</table>':
  '<p>还没有出杆。击球后在这里查看本次页面的结果、实际方位和力度。</p>');
$('conditions').onclick=$('settings').onclick=()=>{
  if(blocked())return;
  show('模拟设置','<div class="row">台面<select id="cloth">'+Object.entries(cloths).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+
  '</select></div><p>标准和快速台呢的滚动减速度分别为 0.125 和 0.10 m/s²。回放台呢采用离线游戏标定参数。</p>'+
  '<div class="row">球杆挤压<select id="cueProfile">'+Object.entries(cues).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+
  '</select></div><p>自动模式在标准和快速台呢使用标准挤压，在回放台呢关闭挤压。关闭后仍计算弧线和碰球投掷。</p>'+
  '<div class="row">出杆误差<select id="noise">'+levels.map((s,i)=>'<option value="'+[0,.5,1,2][i]+'">'+s+'</option>').join('')+
  '</select></div><p>基准波动按瞄准 0.10°、力度 3%、打点各 0.5 mm、仰角 0.25° 抽样。轨迹预览显示原计划。开启波动后，推荐一杆和自动连打会为直接进攻比较多种杆法，每种试打 8 次。实际击球另行抽样。</p><button class="primary" id="apply">应用设置</button>');
  $('cloth').value=state.cloth;$('noise').value=noise;$('cueProfile').value=state.cue_profile;
  $('apply').onclick=()=>{
    clearRecommendation();noise=+$('noise').value;$('noiseLabel').textContent=levels[$('noise').selectedIndex];
    const k=$('cloth').value,cue_profile=$('cueProfile').value;
    $('dialog').close();
    if(k!==state.cloth||cue_profile!==state.cue_profile){
      delete shot.deflection_deg;
      execute('cloth',{cloth:k,cue_profile})
    }
  }
};
$('api').onclick=()=>show('训练接口','<p>使用 Python 控制这张球桌。下面的示例会实际击球，每次提交使用刚读到的版本号，避免覆盖其他操作。</p><pre>import json, urllib.request as http\nurl = "'+location.origin+'/api/"\ns = json.load(http.urlopen(url+"state"))["state"]\nreq = http.Request(url+"ai",\n    json.dumps({"version":s["version"]}).encode(),\n    {"Content-Type":"application/json"})\nprint(json.load(http.urlopen(req))["reward"])</pre>'+
  '<p>无界面训练可以创建多个独立球房。</p><pre>from snooker_room import Room\nenv = Room("line", mode="match")\nresult = env.step(env.suggest()["action"])\nprint(result["state"], result["reward"])</pre><p>详细说明见项目的 docs/ROOM.md。</p>');
$('help').onclick=()=>show('球房指南','<p><strong>瞄准</strong>　点击台面或空白处拖动调整方向。上方 0°，向右 90°。左右键微调 0.1°，按住 Shift 微调 0.01°，上下键调整力度。空格击球或暂停回放。</p>'+
  '<p><strong>摆球</strong>　自由击球时可直接拖动球摆位。双人计分请先切换到摆球。在摆球模式下选择工具栏里的球并点击空位添加。右键或拖出台面移除。改动球形会清零计分，可用 Ctrl+Z 或 ⌘Z 撤销。</p>'+
  '<p><strong>打点</strong>　点击或拖动母球盘，双击回中。左塞、高杆为正。外圈代表离中心 13 mm，超过原标定范围的部分是估算值。想试强低杆，可选「低杆练习」直接击球。q 是力度参数。障碍球、胶边、袋口和木库共同限制仰角。试用「越球架杆」，调整打点看可用范围。滑条暖色区表示受阻，系统会自动抬杆到下一段可用角度，按实际角度计算轨迹。</p>'+
  '<p><strong>加塞方式</strong>　先用中杆瞄准，再选打点或拖动手位滑条。平移保持杆向。固定手架时向右摆后手得到左塞，固定后手时向左移手架得到左塞。距离按母球中心到支点的台面投影计算。方向栏显示转动后的实际杆向，回中撤销转角。</p>'+
  '<p><strong>击点</strong>　实心点是设定的杆轴偏移，青色圈是沿原瞄准方向、按实际仰角看到的球面初触位置。勾选弧面皮头后，按 9.6 mm 曲率半径估算接触点，再计算击球速度、侧旋和挤压。悬停在击点读数上可看实打杆向下的坐标。</p>'+
  '<p><strong>加塞练习</strong>　开启预测轨迹，打点栏显示出杆瞬间的偏角。单球练习时，台面上方显示沿瞄准线前进 550 mm 后的净偏移。若先触库或未达到距离则不显示。可在模拟设置里更换球杆挤压强度。</p>'+
  '<p><strong>扎杆与跳球</strong>　力度最高 8 q，仰角最高 85°。选择练习球形即可试打。扎杆用高仰角配合偏心打点，跳球用高仰角靠近中心击打。金线是首段飞行，圆圈标出落台点。选择 0.1× 慢放可看清越球过程。双人计分会判罚首段腾空直接越球。</p>'+
  '<p><strong>人机对战</strong>　左上角选择我先或 AI 先。AI 会选位、出杆、处理对手犯规，得分后继续击球。可切换入门、标准、高手、大师、连杆和精控连杆。连杆档会预演最多三杆，再用走位网络估算后续机会。高手、大师和连杆的出杆误差相同。精控连杆把误差倍数从 0.55 降到 0.25。点「暂停 AI」或按 Esc，已提交的杆会完成。撤销到 AI 回合时点击「继续 AI」。在「工具 → AI 决策」查看选择依据。</p>'+
  '<p><strong>比赛</strong>　自由击球允许任意进球。标准球局开球、母球落袋或飞出台面时，可直接拖母球在高亮 D 区内选位。进红球后可指定彩球。平分争黑时由抽签方选择开球人。</p>'+
  '<p><strong>判罚</strong>　犯规后先复核 Miss 和自由球，再选自己打、让犯规方在现位续打或判 Miss 后复位重解。复位保留罚分。若能打到全球，连续两次失误后再次复位会警告，再次未先碰应击球判负。</p>'+
  '<p><strong>自由球</strong>　犯规留下斯诺克时，可选自己打，再指定另一颗球代打，也可放弃指定。让杆或复位会取消自由球。D 区遮挡用多点检查，是否尽力由双方裁定。自动连打遇到判罚会暂停。</p>'+
  '<p><strong>工具</strong>　「推荐一杆」会填入 AI 试算的杆法。开启出杆波动时，下方的试杆得分次数只供参考，悬停可查看停点分布。「自动连打」让 AI 代替双方出杆，按 Esc 停止。球形可以保存为 JSON 文件。</p>');
window.addEventListener('keydown',e=>{
  if($('dialog').open)return;
  if(e.key==='Escape'&&menu.open){menu.open=false;return}
  if(e.target.matches('input[type=number],select,summary,#ruling *,#pivotControls *')&&e.key!=='Escape')return;
  if(e.key==='Escape'&&(computerTurn()||playing?.plan?.strategy)){if(!cpuPaused)pauseCPU();return}
  if(e.key==='Escape'){stopAuto();if(!playing&&!busy)toggleEdit(false);return}
  if(e.code==='Space'){
    e.preventDefault();if(e.repeat)return;if(playing&&!auto)$('replay').click();else $('shoot').click();return
  }
  if(blocked())return;
  if(e.ctrlKey||e.metaKey){
    const key=e.key.toLowerCase();
    if(!e.altKey&&(key==='z'||(e.ctrlKey&&key==='y'))){
      e.preventDefault();$(key==='z'&&!e.shiftKey?'undo':'redo').click()
    }
    return
  }
  if(e.key.startsWith('Arrow')){
    e.preventDefault();
    if(['ArrowLeft','ArrowRight'].includes(e.key))adjust(e.key==='ArrowLeft'?-1:1,e.shiftKey ? .01 : .1);
    else change(()=>shot.drive=clamp(shot.drive+(e.key==='ArrowUp'?1:-1)*(e.shiftKey ? .01 : .05),.05,+$('power').max))
  }
});
try{
  if(!art.canvasReady)throw new Error('Canvas 2D 不可用');
  if(typeof ResizeObserver==='function')new ResizeObserver(draw).observe(table);
  else window.addEventListener('resize',draw);
  if(webTable){
    const home=$('home');
    home.title='返回项目首页';
    home.setAttribute('aria-label','返回项目首页');
    home.onclick=()=>location.assign('/');
    const tab=$('api');
    tab.replaceChildren();
    if(location.pathname==='/flat'){
      tab.textContent='切回 3D 球房';tab.onclick=()=>location.assign('/studio')
    }else tab.hidden=true;
    $('status').title='同一浏览器的 3D 和 2D 共用球桌。需要保留球形时，请在工具里保存。';
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll().then(scheduleCPU);else clearTimeout(cpuTimer)})
  }
  fields();buttons();poll();setInterval(poll,webTable?3000:700)
}catch(error){renderingFailure(error)}
