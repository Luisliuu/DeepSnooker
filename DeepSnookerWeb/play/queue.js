// An account owns its signed checkpoint. Only this tab follows the invitation.
const root=document.documentElement.dataset;
const prefix=location.pathname.startsWith('/en/')?'/en':'';
const text=(zh,en)=>prefix?en:zh;
const scope=root.owner||'local',key='ds.queue.'+scope,back='ds.beforeDuel.'+scope;
const call=(path,data)=>SnookerClient.request('friend/'+path,data,AbortSignal.timeout?.(6500));
function read(name){
  try{return JSON.parse(sessionStorage.getItem(name))}catch{return null}
}
function write(name,value){
  try{
    if(value)sessionStorage.setItem(name,JSON.stringify(value));
    else sessionStorage.removeItem(name);
  }catch{if(value)throw Error(text('请允许浏览器保存进度。','Allow browser storage first.'))}
}
function remember(save){
  write(back,save?{id:save.id,version:save.version,mode:save.mode}:null);
}
export function previousGame(){
  const ref=read(back),save=SnookerClient.saved();
  return ref&&save&&ref.id===save.id&&ref.version===save.version?save:null;
}
export function recoveryPage(){
  return prefix+(read(back)?.mode==='practice'?'/practice':'/match');
}
export async function returnToGame(){
  const save=previousGame();
  if(!save)throw Error(text('原球局已更新，请在开局页查看。','Save changed. Check the setup page.'));
  // Restore only into an empty table. The server rejects stale writes.
  const {nonce,table}=await SnookerClient.request('enter',{});
  document.documentElement.dataset.web=nonce;
  if(table.version===1)await SnookerClient.restore(save,true);
  else if(table.version!==save.version||table.mode!==save.mode)throw Error(text('已有其他球局，请检查当前进度。','Table changed. Check your progress.'));
  write(back,null);
  location.replace(prefix+'/game');
}
function add(parent,tag,id,label=''){
  const el=document.createElement(tag);
  if(id)el.id=id;
  if(tag==='button')el.type='button';
  el.textContent=label;
  parent.append(el);
  return el;
}
export function mountQueue({setup=false,freeze,release}){
  if(root.guest==='1'||root.friend||document.getElementById('queueToggle'))return;
  const toggle=add(document.body,'button','queueToggle');
  if(setup)document.getElementById('guidance').before(toggle);
  const sheet=add(document.body,'dialog','queueSheet');
  const heading=add(sheet,'div');heading.className='qLine';
  const title=text('联机大厅','Online lobby');
  add(heading,'h2','queueHeading',title);
  sheet.setAttribute('aria-labelledby','queueHeading');
  toggle.setAttribute('aria-haspopup','dialog');
  const close=add(heading,'button','queueClose',text('收起','Close'));
  close.onclick=()=>sheet.close();
  const status=add(sheet,'div','queueState');
  add(sheet,'small',null,text('简易辅助 · 每杆 60 秒。配对后自动保存当前进度并入场，赛后可续局。',
    'Simple guides · 60s per shot. Your game is saved automatically before joining. Resume after the match.'));
  const action=add(sheet,'button','queueAction');
  const links=add(sheet,'div','queueLinks');links.className='qLine';
  for(const [name,path] of [[text('等待时练习','Practice'),'/practice'],[text('人机对战','Play AI'),'/match']]){
    add(links,'a',null,name).href=prefix+path;
  }
  const error=add(sheet,'div','queueError');error.setAttribute('role','alert');
  const listTitle=add(sheet,'h3');
  const list=add(sheet,'div','queueRooms');
  const toast=add(document.body,'div','queueToast');toast.hidden=true;toast.setAttribute('role','status');
  let tab=read(key),count=null,offer='',due=0,frozen=false,done=false,working=false;
  let next=0,nextList=0,messageUntil=0,lastList='',cancel=false,listBusy=false;
  function message(s){
    error.textContent=s;toast.textContent=s;messageUntil=Date.now()+5000;
  }
  function unfreeze(){
    if(frozen){frozen=false;write(back,null);release()}
  }
  function clear(){
    tab=null;offer='';cancel=false;write(key,null);unfreeze();nextList=0;
  }
  function render(){
    const n=count??'–',left=Math.ceil((due-performance.now())/1000);
    const found=left>0?text('已匹配 · '+left+' 秒后入场','Matched · '+left+'s'):
      frozen?text('已保存 · 等待对手入场','Saved · Waiting for opponent'):text('正在等待本杆结束','Waiting for this turn');
    const waiting=text(n+' 人匹配中',n+' queued');
    const label=(offer?text('已匹配','Matched'):tab?text('匹配中','Queued'):title)+' · '+n;
    if(toggle.textContent!==label)toggle.textContent=label;
    toggle.dataset.active=String(!!tab);
    toggle.setAttribute('aria-label',title+' · '+waiting);
    status.textContent=offer?found:tab?text('正在寻找对手 · ','Searching · ')+waiting:waiting;
    action.textContent=tab?text('取消匹配','Cancel search'):text('开始匹配','Find a match');
    links.hidden=!setup||!tab||!!offer;
    if(offer&&toast.textContent!==found)toast.textContent=found;
    if(!offer&&Date.now()>=messageUntil&&error.textContent){error.textContent='';messageUntil=0}
    toast.hidden=sheet.open||(!offer&&Date.now()>=messageUntil);
  }
  function updateList(data){
    listTitle.textContent=text('可加入的公开桌','Open tables')+' · '+data.tables.length;
    const hash=JSON.stringify(data.tables);
    if(hash===lastList)return;
    lastList=hash;list.replaceChildren();
    if(!data.tables.length)add(list,'small',null,text('暂时没有空位，可先开始匹配。','No open seats. Try matchmaking.'));
    for(const [i,t] of data.tables.entries()){
      const row=add(list,'div');row.className='qLine qRoom';
      const guide={simple:text('简易','Simple'),full:text('完整','Full'),off:text('无辅助','Off')}[t.guide];
      add(row,'span',null,'#'+(i+1)+' · '+guide+' · '+(t.seconds?t.seconds+'s':text('不限时','No clock')));
      add(row,'button',null,text('入座','Join')).onclick=()=>run('join',t.listing);
    }
  }
  async function rooms(){
    if(document.hidden||done||listBusy||Date.now()<nextList||tab&&!sheet.open)return;
    listBusy=true;
    nextList=Date.now()+(sheet.open?3500:6000);
    try{
      const data=await call('lobby?counts=1');
      if(!tab)count=data.waiting??null;
      updateList(data);render();
    }catch{if(!tab)count=null;lastList='';list.replaceChildren();listTitle.textContent=text('列表暂不可用','List unavailable')}
    finally{listBusy=false}
  }
  function save(){
    if(frozen)return true;
    const state=freeze();
    if(!state)return false; // Animation, calculation, gesture or unfinished edit.
    frozen=true;
    const s=SnookerClient.saved();
    if(!setup&&!state.done&&state.version>1&&!SnookerClient.savedAt(state.version))
      throw Error(text('无法保存进度，请检查浏览器存储权限。','Check browser storage to save your game.'));
    remember(setup?s:state.done?null:s);
    return true;
  }
  async function go(path){
    done=true;write(key,null);
    const ref=read(back);
    if(ref&&!setup&&root.web){
      // Best effort. The signed checkpoint is already durable. If the
      // slot changed or the network dropped, normal idle cleanup takes over.
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),1000);
      try{await SnookerClient.request('park',{version:ref.version},controller.signal)}
      catch{}finally{clearTimeout(timer)}
    }
    location.replace(prefix+path);
  }
  async function run(kind,listing){
    if(working||done)return;
    working=true;
    try{
      if(kind==='start'){
        tab=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        write(key,tab);error.textContent='';
      }
      if(kind==='join'&&tab)await request('cancel');
      if(done)return;
      if(kind==='join'){
        if(!save())throw Error(text('请先完成当前操作。','Finish the current action first.'));
        await call('join',{listing});await go('/match#friends');return;
      }
      if(!tab)return;
      if(kind==='poll'&&offer&&performance.now()>=due){
        try{if(save())kind='confirm'}
        catch(e){unfreeze();cancel=true;message(e.message)}
      }
      await request(cancel?'cancel':kind);
    }catch(e){
      if(kind==='join'||e.status===503||e.status===429)unfreeze();
      if(e.status===409||e.status===403||e.status===401||kind==='start')clear();
      message(e.status?e.message:e.name==='Error'?e.message:text('连接中断，正在重新检查。','Reconnecting…'));
    }finally{
      working=false;next=Date.now()+(offer?600:1500);render();
    }
  }
  async function request(action){
    const r=await call('queue',{action,tab,offer});
    count=r.waiting;
    if(r.phase==='playing'){await go('/duel');return}
    if(r.phase==='idle'){
      if(!cancel&&action!=='cancel')message(text('匹配已超时，可重新开始。','Search expired. Start again.'));
      clear();return;
    }
    if(offer&&!r.offer)message(text('对手暂时离开，继续为你匹配。','Opponent left. Searching again.'));
    if(r.offer!==offer){
      unfreeze();offer=r.offer;due=performance.now()+r.waitMs;
      if(offer)messageUntil=0;
    }
    if(action==='start'&&!setup)sheet.close();
  }
  toggle.onclick=()=>{sheet.showModal();nextList=0;rooms();render()};
  action.onclick=()=>{
    if(tab){cancel=true;if(!working)run('cancel')}
    else run('start');
  };
  function tick(){
    if(done||document.hidden)return;
    if(tab&&Date.now()>=next)run('poll');
    rooms();if(offer||messageUntil)render();
  }
  sheet.addEventListener('keydown',e=>e.stopPropagation());
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pageshow',e=>{
    if(e.persisted){if(done)location.reload();else{tab=read(key);next=nextList=0;tick()}}
  });
  setInterval(tick,400);render();tick();
  return {
    async beforeManual(){
      if(working||done||tab)throw Error(text('请先在联机大厅取消匹配。','Cancel the search first.'));
    }
  };
}
