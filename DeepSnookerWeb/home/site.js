import {mountQueue} from '../play/queue.js';
let matchmaking;
const page=document.documentElement.dataset.page;
// The bilingual lobby can serve the shared practice shell without its query.
// Select the lesson before setup. No seat is opened until the player confirms.
const lesson=page==='tutorial'||(page==='practice'&&
  new URLSearchParams(location.search).get('mode')==='tutorial');
if(lesson)document.documentElement.dataset.page='tutorial';
if(page==='match'||page==='practice'||lesson)setup(page==='match');

async function setup(match){
  const $=id=>document.getElementById(id);
  const pick=name=>document.querySelector('input[name="'+name+'"]:checked').value;
  const title=lesson?'新手教程':match?'对战模式':'训练模式';
  document.title=title+' · DeepSnooker';
  $('title').textContent=title;
  const start=$('start'),resume=$('resume'),dialog=$('replace');
  const label=lesson?'开始跟练':match?'开始比赛':'开始练习';
  start.textContent=label;
  const {practiceRequest,drills,player,savedAid}=await import('../play/game.js');
  document.querySelector('[name=guide][value='+savedAid()+']').checked=true;
  function gameUrl(follow=false){
    const mode=pick('guide');
    if(!follow&&lesson)return '/game';
    if(follow&&lesson)return '/game#lesson='+pick('course')+'&guide=full';
    try{localStorage.setItem('ds.play.guide',mode);return '/game'}
    catch{return '/game#guide='+mode}
  }
  let local=null;
  resume.onclick=async e=>{
    if(busy){e.preventDefault();return}
    if(!local){resume.href=gameUrl();return}
    e.preventDefault();
    lock(true);revision++;$('notice').textContent='正在恢复本机存档…';
    try{
      const restored=await SnookerClient.restore(local);
      if(restored)location.assign(gameUrl());
      else {lock(false);await refresh();$('notice').textContent='其他页面已有球局，请确认当前进度。'}
    }catch(error){
      lock(false);
      $('notice').textContent=error.message||'未能恢复，请刷新后重试。';
    }
  };
  let busy=false,revision=0,pending=null,layouts,bed;
  if(lesson){
    $('lessons').hidden=$('courseNote').hidden=false;
    $('guidance').hidden=true;
    document.querySelector('[name=guide][value=full]').checked=true;
    import('../play/tutorial.js').then(({demo})=>{
      demo($('sampleLesson'));$('sampleLesson').hidden=false;
    }).catch(()=>{$('sampleLesson').hidden=true});
  }else if(!match){
    const compact=matchMedia('(max-width:880px), (orientation:landscape) and (max-height:550px)');
    const locatePreview=()=>{
      const preview=$('preview');
      if(compact.matches)$('practice').append(preview);
      else $('setup').after(preview);
    };
    locatePreview();
    compact.addEventListener('change',locatePreview);
    for(const [key,drill] of Object.entries(drills)){
      const label=document.createElement('label');
      const input=document.createElement('input');
      input.type='radio';input.name='drill';input.value=key;
      input.checked=key==='practice';
      const caption=document.createElement('span');
      caption.textContent=drill.name;
      label.append(input,caption);$('drills').append(label);
    }
    SnookerClient.request('layouts').then(data=>{
      layouts=data;options();
    }).catch(()=>{$('preview').hidden=true});
  }
  function preview(key){
    if(!layouts?.[key])return;
    const {AW,AH,R,at,build,color,sphere}=SnookerBoard;
    const canvas=$('diagram'),ctx=canvas.getContext('2d');
    if(!ctx)return;
    const scale=canvas.width/AW;
    bed??=build(scale);
    // Same baulk-end orientation as the player's overhead camera.
    ctx.setTransform(scale,0,0,-scale,0,scale*AH);
    ctx.drawImage(bed,0,0,AW,AH);
    for(const [id,point] of Object.entries(layouts[key]))sphere(ctx,...at(point),R,color(id));
    const ids=Object.keys(layouts[key]),reds=ids.filter(id=>id.startsWith('red')).length;
    const colours=ids.length-reds-1;
    $('preview').querySelector('figcaption').textContent=drills[key].name+'　·　'+reds+' 红'+(colours?' '+colours+' 彩':'');
    canvas.setAttribute('aria-label',drills[key].name+'初始球形俯视图');
    $('preview').hidden=false;
  }
  if(!lesson)matchmaking=mountQueue({setup:true,freeze(){
    if(busy||dialog.open)return null;
    lock(true);return {};
  },release(){lock(false)}});
  const friends=match?friendLobby($,pick):null;
  function options(){
    $('aidNote').textContent={
      full:'按当前力度、打点和仰角试算球路及停点。',
      simple:'显示母球入射线和首碰后的大致分离方向。',
      off:'关闭路线、球心吸附和瞄准放大镜。'
    }[pick('guide')];
    const local=pick('opponent')==='local';
    $('localNote').hidden=!local;
    $('levelBox').hidden=$('openerBox').hidden=local||pick('opponent')==='friend';
    friends?.select();
    if(!match&&!lesson){
      const key=pick('drill');
      $('description').textContent=drills[key].guide;
      preview(key);
    }
  }
  try{
    const prefs=JSON.parse(localStorage.getItem('ds.play.match'));
    if(prefs){
      for(const id of ['opener','level']){
        if(Array.from($(id).options).some(o=>o.value===prefs[id]))$(id).value=prefs[id];
      }
      if(prefs.local===true)document.querySelector('[value=local]').checked=true;
    }
  }catch{}
  if(match&&friends.fromLink())$('friendMode').checked=true;
  $('setup').onchange=options;
  options();

  function describe(t){
    return t.mode==='match'?player(t,0)+' '+t.scores[0]+' ∶ '+t.scores[1]+' '+player(t,1):
      (drills[t.preset]?.name||'自定义球形')+' · '+t.shots+' 杆';
  }
  function paint(t){
    local=!t||t.version===1?SnookerClient.saved():null;
    const expired=new URLSearchParams(location.search).has('expired');
    t=local||t;
    resume.hidden=!t||t.version<=1||t.done||(!expired&&!lesson&&match!==(t.mode==='match'));
    if(!resume.hidden){
      const label=resume.querySelector('span');
      label.textContent=(local?'恢复':'继续')+(t.mode==='match'?'比赛':'练习');
      if(local){
        const stamp=document.createElement('small');
        stamp.textContent='本机存档 · '+new Date(t.at).toLocaleString('zh-CN',
          {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
        label.prepend(stamp);
      }
      resume.querySelector('strong').textContent=describe(t);
    }
  }
  async function refresh(){
    if(busy||dialog.open||document.hidden)return;
    const rev=++revision;
    try{
      const t=await SnookerClient.request('session');
      if(rev===revision){
        paint(t);
        $('notice').textContent=!t&&!local&&new URLSearchParams(location.search).has('expired')?
          '当前浏览器没有可恢复的球局，请重新选择练习或比赛。':'';
      }
    }catch(e){
      if(rev===revision){paint(null);$('notice').textContent=e.message}
    }
  }
  function lock(on){
    busy=start.disabled=on;
    for(const field of document.querySelectorAll('#setup input,#setup select'))field.disabled=on;
    start.textContent=on?'正在进入…':label;
  }
  function fail(e){
    pending=null;lock(false);
    $('notice').textContent=e.status===409?'其他页面已更新球局，请重新确认。':
      e.status?e.message:'连接中断。请检查当前球局后再开始。';
  }
  async function commit(){
    if(!pending)return;
    const {version,body}=pending;
    pending=null;
    try{
      await SnookerClient.request('reset',{version,...body,newFrame:true});
      if(match)try{
        localStorage.setItem('ds.play.match',JSON.stringify({local:body.cpu===null,
          level:$('level').value,opener:$('opener').value}));
      }catch{}
      location.assign(gameUrl(true));
    }catch(e){fail(e)}
  }
  start.onclick=async()=>{
    if(busy||$('friendMode').checked)return;
    lock(true);revision++;$('notice').textContent='';
    const body=match?{mode:'match',preset:'rack',cloth:'standard',cue_profile:'auto',
      cpu:pick('opponent')==='local'?null:Number($('opener').value),level:$('level').value}:
      practiceRequest(lesson?'longpot':pick('drill'));
    try{
      const {nonce,table}=await SnookerClient.request('enter',{});
      document.documentElement.dataset.web=nonce;
      paint(table);
      pending={version:table.version,body};
      if(table.version===1&&!local){await commit();return}
      $('detail').textContent=local?
        describe(local)+'。开始新局将覆盖这份本机存档，是否继续？':
        describe(table)+'。继续将替换球位、比分、待处理判罚和上一杆回放。同一浏览器的其他页面也会同步。';
      if(lesson)$('detail').textContent+=' 跟练需要新开一张练习桌。';
      dialog.showModal();
    }catch(e){fail(e)}
  };
  $('keep').onclick=()=>dialog.close();
  $('confirm').onclick=()=>{dialog.close();commit()};
  dialog.onclose=()=>{if(pending){pending=null;lock(false);refresh()}};
  window.addEventListener('pageshow',e=>{
    if(e.persisted){pending=null;lock(false);if(dialog.open)dialog.close();refresh()}
  });
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('storage',e=>{if(!e.key||e.key==='ds.web.save.v1')refresh()});
  lock(false);
  refresh();
}

function friendLobby($,pick){
  const invite=()=>/^#(?:room|watch)=([1-9]\d{5})$/.exec(location.hash)?.[1];
  const watching=()=>!!invite()&&location.hash.startsWith('#watch=');
  const fromLink=()=>location.hash==='#friends'||!!invite();
  const notice=text=>{$('friendNotice').textContent=text};
  const guide={full:'完整模拟',simple:'简易扩散',off:'零辅助'};
  let active=false,room=null,nonce=null,writing=false,checking=false,revision=0;
  const url=()=>location.origin+'/match#room='+room.code;
  const request=(cmd,body)=>SnookerClient.request('friend/'+cmd,body,AbortSignal.timeout?.(10000),nonce);
  let hallBusy=false,lastHall=-Infinity,full=false;
  const browsing=()=>active&&!room&&!invite();
  function visibility(){
    const listed=$('listRoom').checked;
    $('visibilityNote').textContent=listed?'登录玩家可入座，仅限快捷短语和表情':'仅凭邀请链接或房间号加入';
    $('createRoom').textContent=full?'暂无空桌':listed?'创建公开球桌':'创建私密房间';
    $('createRoom').disabled=writing||full;
  }
  function showTables({capacity,free,tables}){
    full=free===0;
    $('roomCount').textContent='空桌 '+free+' / '+capacity;
    const list=$('openSeats'),previous=new Map([...list.children].map(b=>[b.dataset.key,b]));
    for(const t of tables){
      let button=previous.get(t.listing);
      if(!button){
        button=document.createElement('button');
        button.type='button';button.className='openSeat';button.dataset.key=t.listing;
        const summary=document.createElement('span'),action=document.createElement('b');
        action.textContent='入座';
        button.append(summary,action);
        button.onclick=()=>send('join',{listing:t.listing});
        list.append(button);
      }
      previous.delete(t.listing);
      const label=guide[t.guide]+' · '+(t.seconds?t.seconds+' s':'不限时');
      const status=t.ready?'房主已准备':'等待对手';
      if(button.title!==label+status){
        const detail=document.createElement('small');detail.textContent=status;
        button.firstChild.replaceChildren(label,detail);
        button.title=label+status;
      }
      button.disabled=writing;
    }
    for(const b of previous.values())b.remove();
    $('hallNote').textContent=tables.length?(full?'满桌时仍可加入已有房间。':'') :
      full?'暂无空桌，可凭邀请加入已有房间。':'暂无公开约战，可在下方公开招募对手。';
    visibility();
  }
  async function loadHall(force=false){
    if(!browsing()||hallBusy||writing||document.hidden||(!force&&performance.now()-lastHall<4500))return;
    hallBusy=true;lastHall=performance.now();$('reloadHall').disabled=true;
    const current=revision;
    try{
      const data=await request('lobby');
      if(current===revision&&browsing())showTables(data);
    }catch{
      if(current===revision&&browsing()){
        full=false;visibility();$('openSeats').replaceChildren();$('roomCount').textContent='';
        $('hallNote').textContent='大厅暂时不可用，仍可使用邀请链接。';
      }
    }finally{hallBusy=false;$('reloadHall').disabled=false}
  }
  $('listRoom').onchange=visibility;
  $('reloadHall').onclick=()=>loadHall(true);
  function render(){
    const invited=!!invite();
    $('setup').classList.toggle('friends',active);
    $('friends').hidden=!active;
    $('start').hidden=active;
    $('guidance').hidden=active&&(!!room||invited);
    if(!active)return;
    $('entrance').hidden=!!room;
    $('openHall').hidden=$('visibility').hidden=invited;
    for(const b of $('openSeats').children)b.disabled=writing;
    $('lobby').hidden=!room;
    $('friendSettings').hidden=$('createRoom').hidden=invited;$('cancelInvite').hidden=!invited;
    $('codeLabel').textContent=watching()?'好友邀请你观战':invited?'好友邀请你加入房间':'输入房间号参赛，或输入观战码观看比赛';
    $('joinRoom').hidden=watching();
    $('watchRoom').hidden=invited&&!watching();
    $('watchRoom').classList.toggle('primary',watching());
    $('joinRoom').classList.toggle('primary',invited);
    for(const id of ['joinRoom','watchRoom','createRoom','readyRoom','leaveRoom'])$(id).disabled=writing;
    if(!room){visibility();return}
    const waiting=room.phase==='waiting',joined=room.peer!=='empty';
    $('roomNumber').textContent=room.code;
    $('codeKind').textContent=room.viewer?'观战码':'房间号';
    $('copyInvite').hidden=joined||room.viewer;
    $('shareInvite').hidden=joined||room.viewer||!navigator.share;
    $('watchInvite').hidden=!room.watch||room.viewer;
    $('watchNumber').textContent=room.watch||'';
    $('roomRules').textContent=[room.listed?'公开约战 · 仅限快捷回应':'私密房间','随机开球',guide[room.guide],room.seconds?'每杆 '+room.seconds+' 秒':'不限时',
      room.watch?'观战 '+room.viewers+' 人':'关闭观战'].join(' · ');
    $('leaveRoom').textContent=room.viewer?'退出观战':'退出房间';
    $('leaveRoom').hidden=!room.viewer&&room.phase==='playing';
    if(room.viewer){
      $('seatMe').textContent='你 · 观众';$('myReady').textContent='只读';
      $('seatPeer').textContent='比赛';$('theirReady').textContent=waiting?'等待双方准备':'已开局';
      $('readyRoom').textContent=waiting?'等待开球':'进入观战';
      $('readyRoom').disabled=waiting||writing;
      return;
    }
    $('seatMe').textContent=room.host?'你 · 房主':'你';
    $('seatPeer').textContent=room.listed?(room.host?'对手':'房主'):(room.host?'好友':'好友 · 房主');
    $('myReady').textContent=waiting?(room.ready?'已准备':'未准备'):room.phase==='playing'?'比赛中':'本局已结束';
    $('theirReady').textContent=({empty:'等待加入',away:'暂时离线',left:'已离开'})[room.peer]||
      (waiting?(room.peerReady?'已准备':'未准备'):'在线');
    $('myReady').classList.toggle('lit',room.ready);
    $('theirReady').classList.toggle('lit',room.peerReady&&room.peer==='online');
    $('readyRoom').textContent=waiting?(room.ready?'等待好友准备':'准备'):room.phase==='playing'?'返回比赛':'查看赛果';
    $('readyRoom').disabled=writing||(waiting&&room.ready);
  }
  function update(data){
    const waiting=room?.phase==='waiting'&&room.code===data.friend?.code;
    if(room&&!data.friend)notice('房间已关闭或超时，请重新约战。');
    if(room?.peer==='online'&&data.friend?.peer==='empty')notice('好友已离开，可以重新邀请。');
    if(room?.peer==='empty'&&data.friend?.peer==='online')notice('');
    room=data.friend;
    if(room?.role)room.host=room.role==='owner';
    nonce=data.nonce;
    if(room&&invite()&&room.code!==invite())notice('你仍在其他房间。请先结束原局再接受邀请。');
    if(active&&waiting&&room?.phase==='playing'){location.replace('/duel');return}
    render();
  }
  async function check(){
    if(!active||writing||checking||document.hidden)return;
    checking=true;
    const id=revision;
    try{
      const data=await request('status');
      if(id!==revision)return;
      if($('friendNotice').textContent==='连接中断，正在重连…')notice('');
      update(data);
    }catch(e){if(id===revision&&e.status!==503)notice('连接中断，正在重连…')}
    finally{checking=false;loadHall()}
  }
  async function send(cmd,body){
    if(!active||writing)return;
    writing=true;revision++;notice('');render();
    try{
      if(['create','join','watch'].includes(cmd))await matchmaking?.beforeManual();
      const data=await request(cmd,body??{version:room.version});
      if(cmd==='leave'){room=null;$('listRoom').checked=false;clearInvite()}
      if(cmd==='watch'&&data.friend.phase!=='waiting'){location.replace('/duel');return}
      update(data);
    }catch(e){notice(e.status||e.name==='Error'?e.message:'连接中断，请确认房间状态后重试。')}
    finally{writing=false;render();loadHall(true)}
  }
  function clearInvite(){
    history.replaceState(null,'','/match#friends');
    $('code').value='';$('inviteLink').hidden=true;notice('');render();
  }
  $('cancelInvite').onclick=clearInvite;
  $('createRoom').onclick=()=>send('create',{guide:pick('guide'),seconds:Number($('seconds').value),watch:$('allowWatch').checked,listed:$('listRoom').checked});
  $('joinForm').onsubmit=e=>{
    e.preventDefault();
    send(watching()||e.submitter===$('watchRoom')?'watch':'join',{code:$('code').value.trim()});
  };
  $('readyRoom').onclick=()=>room.phase==='waiting'?send('ready'):location.assign('/duel');
  $('leaveRoom').onclick=()=>send('leave');
  $('copyInvite').onclick=()=>copyLink(url());
  $('copyWatch').onclick=()=>copyLink(location.origin+'/match#watch='+room.watch);
  async function copyLink(link){
    try{
      await navigator.clipboard.writeText(link);
      notice(['127.0.0.1','localhost'].includes(location.hostname)?
        '已复制。本机链接仅供本机试用，跨设备请用局域网地址。':'邀请链接已复制。');
    }catch{
      const input=$('inviteLink');
      input.value=link;input.hidden=false;input.select();
      notice('请复制上方链接发给好友。');
    }
  };
  $('shareInvite').onclick=async()=>{
    try{await navigator.share({title:'DeepSnooker 好友对战',text:'房间 '+room.code,url:url()})}
    catch(e){if(e.name!=='AbortError')$('copyInvite').click()}
  };
  function select(){
    const selected=$('friendMode').checked;
    if(selected===active)return;
    active=selected;
    if(active&&invite())$('code').value=invite();
    render();check();
  }
  window.addEventListener('hashchange',()=>{
    if(!fromLink())return;
    $('code').value=invite()||'';
    $('friendMode').checked=true;$('setup').onchange();render();check();
  });
  window.addEventListener('pageshow',check);
  document.addEventListener('visibilitychange',check);
  setInterval(check,1200);
  return {select,fromLink};
}
