// A direct invitation always bypasses the chooser. Room state, not the URL,
// decides whether the player may create another room.
(()=>{
  const $=key=>document.getElementById(key);
  const setup=$('setup'),mode=$('friendMode'),list=$('listRoom');
  if(document.documentElement.dataset.page!=='match'||!setup||!mode||!list||$('onlinePaths'))return;
  const en=location.pathname.startsWith('/en/');
  const txt=(zh,english)=>en?english:zh;
  const box=document.createElement('div');
  box.id='onlinePaths';
  box.setAttribute('role','group');
  box.setAttribute('aria-label',txt('选择联机方式','Choose how to play online'));
  const paths=[
    ['private',txt('好友对战','Play a friend'),txt('邀请链接或房间号','Invite link or room code')],
    ['public',txt('大厅匹配','Find a match'),txt('加入公开桌，或等待对手','Join an open table or host one')]
  ];
  for(const [value,label,detail] of paths){
    const button=document.createElement('button');
    button.type='button';button.dataset.path=value;
    const title=document.createElement('strong'),note=document.createElement('small');
    title.textContent=label;note.textContent=detail;
    button.append(title,note);
    button.onclick=()=>select(value);
    box.append(button);
  }
  $('guidance').before(box);
  const invite=()=>/^#(?:room|watch)=[1-9]\d{5}$/.test(location.hash);
  function select(kind){
    setup.dataset.online=kind;
    for(const button of box.children)
      button.setAttribute('aria-pressed',String(button.dataset.path===kind));
    if(list.checked!==(kind==='public')){
      list.checked=kind==='public';
      list.dispatchEvent(new Event('change'));
    }
    if(kind==='public'&&$('reloadHall').offsetWidth&&!$('reloadHall').disabled)$('reloadHall').click();
  }
  function sync(){
    const invited=invite();
    if(invited)select('private');
    if(!mode.checked||!$('lobby').hidden||invited)box.hidden=true;
    else box.hidden=false;
    if(!mode.checked&&setup.dataset.online)select('');
    if(mode.checked&&!invited&&$('lobby').hidden&&setup.dataset.online==='public'&&!list.checked)select('public');
    mode.nextElementSibling.textContent=txt('联机大厅','Online lobby');
    if(mode.checked){
      $('title').textContent=mode.nextElementSibling.textContent;
      document.title=mode.nextElementSibling.textContent+' · DeepSnooker';
    }else if($('title').textContent===mode.nextElementSibling.textContent){
      $('title').textContent=txt('对战模式','Match setup');
      document.title=$('title').textContent+' · DeepSnooker';
    }
    $('friends').setAttribute('aria-label',mode.nextElementSibling.textContent);
  }
  mode.addEventListener('change',()=>select(''));
  setup.addEventListener('change',sync);
  new MutationObserver(sync).observe($('lobby'),{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(sync).observe($('friends'),{attributes:true,attributeFilter:['hidden']});
  addEventListener('hashchange',sync);
  addEventListener('pageshow',sync);
  select(invite()?'private':'');sync();
})();


// Keep the practice choice local to each visit. No storage or seat request here.
;(()=>{
  const root=document.documentElement,params=new URLSearchParams(location.search);
  if(root.dataset.page!=='practice'||params.get('mode')==='tutorial'||
     root.dataset.guest!=='1'||root.hasAttribute('data-owner')||document.getElementById('guestPrompt'))return;
  if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return;
  const en=location.pathname.startsWith('/en/');
  const dialog=document.createElement('dialog');
  dialog.id='guestPrompt';
  dialog.setAttribute('aria-labelledby','guestTitle');
  dialog.setAttribute('aria-describedby','guestBenefits guestPolicy');
  const add=(tag,id,zh,eng)=>{
    const node=document.createElement(tag);
    node.id=id;
    node.textContent=en?eng:zh;
    dialog.append(node);
    return node;
  };
  add('h2','guestTitle','登录，随时接着练','Pick up where you left off');
  dialog.querySelector('h2').tabIndex=-1;
  dialog.querySelector('h2').autofocus=true;
  add('p','guestBenefits','登录后，练习进度会自动保存到云端，换设备也能继续。你还可以进入联机大厅，邀请好友、匹配对手，查看比赛战绩。','Sign in to save practice progress across devices, invite friends, find opponents and view match results.');
  add('p','guestPolicy','目前仍可使用游客模式练习，进度仅保存在本浏览器。后续将逐步收紧游客权限。','You can still practise as a guest. Progress stays in this browser. Guest access will be limited gradually.');
  const actions=document.createElement('div');
  const login=add('a','guestSignIn','登录','Sign in');
  login.href='/account?next='+encodeURIComponent(location.pathname);
  const stay=add('button','guestContinue','继续游客练习','Continue as guest');
  stay.type='button';
  stay.addEventListener('click',()=>dialog.close());
  actions.append(login,stay);
  dialog.append(actions);
  document.body.append(dialog);
  const note=document.querySelector('.guest-note a');
  if(note)note.href=login.href;
  function show(){
    if(!dialog.open&&dialog.isConnected)dialog.showModal();
  }
  show();
  window.addEventListener('pageshow',event=>{if(event.persisted)show()});
})();
