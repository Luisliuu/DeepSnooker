const page=document.documentElement.dataset.page;
if(page==='match'||page==='practice')setup(page==='match');

async function setup(match){
  const $=id=>document.getElementById(id);
  const pick=name=>document.querySelector('input[name="'+name+'"]:checked').value;
  const title=match?'对战模式':'训练模式';
  document.title=title+' · DeepSnooker';
  $('title').textContent=title;
  const start=$('start'),resume=$('resume'),dialog=$('replace');
  const label=match?'开始比赛':'开始练习';
  start.textContent=label;
  const {practiceRequest,drills,player,savedAid}=await import('../play/game.js');
  document.querySelector('[name=guide][value='+savedAid()+']').checked=true;
  function gameUrl(){
    const mode=pick('guide');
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
  if(!match){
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
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.drawImage(bed,0,0,AW,AH);
    for(const [id,point] of Object.entries(layouts[key]))sphere(ctx,...at(point),R,color(id));
    $('preview').querySelector('figcaption').textContent=drills[key].name+'　·　初始球形';
    $('preview').hidden=false;
  }
  function options(){
    $('aidNote').textContent={
      full:'按当前力度、打点和仰角试算球路及停点。',
      simple:'显示母球入射线和首碰后的大致分离方向。',
      off:'关闭路线、球心吸附和瞄准放大镜。'
    }[pick('guide')];
    const local=pick('opponent')==='local';
    $('localNote').hidden=!local;
    $('levelBox').hidden=$('openerBox').hidden=local;
    if(!match){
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
    resume.hidden=!t||t.version<=1||t.done||(!expired && match!==(t.mode==='match'));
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
      await SnookerClient.request('reset',{version,...body});
      if(match)try{
        localStorage.setItem('ds.play.match',JSON.stringify({local:body.cpu===null,
          level:$('level').value,opener:$('opener').value}));
      }catch{}
      location.assign(gameUrl());
    }catch(e){fail(e)}
  }
  start.onclick=async()=>{
    if(busy)return;
    lock(true);revision++;$('notice').textContent='';
    const body=match?{mode:'match',preset:'rack',cloth:'standard',cue_profile:'auto',
      cpu:pick('opponent')==='local'?null:Number($('opener').value),level:$('level').value}:
      practiceRequest(pick('drill'));
    try{
      const {nonce,table}=await SnookerClient.request('enter',{});
      document.documentElement.dataset.web=nonce;
      paint(table);
      pending={version:table.version,body};
      if(table.version===1&&!local){await commit();return}
      $('detail').textContent=local?
        describe(local)+'。开始新局将覆盖这份本机存档，是否继续？':
        describe(table)+'。继续将替换球位、比分、待处理判罚和上一杆回放。同一浏览器的其他页面也会同步。';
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
