// Loaded only for a seated player. Editing and polling do not issue game commands.
(() => {
  'use strict';
  const {friend,web,owner,guestDuel}=document.documentElement.dataset;
  if(friend!=='1'||!web||(!owner&&!guestDuel))return;
  const en=location.pathname.startsWith('/en/');
  const t=(zh,eng)=>en?eng:zh;
  const make=(parent,tag,cls,content)=>{
    const el=document.createElement(tag);el.className=cls;
    if(content)el.textContent=content;
    parent.append(el);return el;
  };
  const root=make(document.body,'aside','ds-chat');
  const toggle=make(root,'button','chat-open');
  toggle.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M4 18V6q0-2 2-2h12q2 0 2 2v10q0 2-2 2h-8l-6 3zM8 9h8m-8 4h5"/></svg>';
  make(toggle,'span','chat-label',t('聊天','Chat'));
  const count=make(toggle,'span','chat-count');
  const panel=make(root,'div','chat-panel');
  panel.id='ds-chat-panel';panel.hidden=true;
  toggle.setAttribute('aria-controls',panel.id);
  toggle.setAttribute('aria-expanded','false');
  const caption=make(panel,'div','chat-top');
  make(caption,'strong','',t('球桌聊天','Table chat'));
  const close=make(caption,'button','chat-close','×');
  close.setAttribute('aria-label',t('收起聊天','Close chat'));
  make(panel,'p','chat-info',t('仅双方可见 · 最近 50 条 · 静默 30 分钟清空','Players only · Last 50 · Cleared after 30 min of silence'));
  const log=make(panel,'div','chat-log');
  log.setAttribute('role','log');log.setAttribute('aria-live','polite');
  const note=make(panel,'div','chat-status');
  note.setAttribute('role','status');
  const form=make(panel,'form','chat-compose');
  const input=make(form,'input','');
  input.type='text';input.maxLength=160;input.autocomplete='off';input.enterKeyHint='send';
  input.placeholder=t('和对手聊几句…','Message your opponent…');
  input.setAttribute('aria-label',t('聊天消息','Chat message'));
  const send=make(form,'button','',t('发送','Send'));
  let cursor=0,unread=0,reading=false,posting=false,closed=false,joined=false,attempt=null;
  let timer;
  const clock=new Intl.DateTimeFormat(en?'en-GB':'zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
  function update(){
    count.textContent=unread?String(unread):'';
    toggle.setAttribute('aria-label',t('聊天','Chat')+(unread?' ('+unread+')':''));
    send.disabled=closed||posting||!joined||!input.value.trim();
    input.disabled=closed;
  }
  function layout(){
    const vp=window.visualViewport;
    if(!vp)return;
    root.style.setProperty('--chat-top',vp.offsetTop+'px');
    root.style.setProperty('--chat-height',vp.height+'px');
  }
  function display(show){
    panel.hidden=!show;
    toggle.setAttribute('aria-expanded',String(show));
    if(show){
      unread=0;layout();log.scrollTop=log.scrollHeight;poll();
      if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true});
    }else{input.blur();toggle.focus({preventScroll:true})}
    update();
  }
  toggle.onclick=()=>display(panel.hidden);
  close.onclick=()=>display(false);
  root.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();display(false)}
    if(e.key==='Enter'&&e.isComposing)e.preventDefault();
  });
  for(const type of ['pointerdown','pointermove','pointerup','keydown','keyup','wheel','touchstart','touchmove']){
    root.addEventListener(type,e=>e.stopPropagation());
  }
  window.visualViewport?.addEventListener('resize',layout);
  window.visualViewport?.addEventListener('scroll',layout);
  function receive(data){
    joined=data.ready;
    if(!data.first||data.first>cursor&&cursor){
      log.replaceChildren();cursor=0;unread=0;
    }
    while(log.firstChild&&Number(log.firstChild.dataset.key)<data.first)log.firstChild.remove();
    const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<34;
    for(const m of data.messages){
      if(m.seq<=cursor)continue;
      const msg=make(log,'div',m.mine?'chat-mine':'chat-other');
      msg.dataset.key=String(m.seq);
      make(msg,'small','',(m.mine?t('我','You'):t('对方','Opponent'))+' · '+clock.format(m.at*1000));
      make(msg,'div','chat-bubble',m.text);
      if(!m.mine&&panel.hidden)unread=Math.min(unread+1,50);
      cursor=m.seq;
    }
    if(bottom||posting)log.scrollTop=log.scrollHeight;
    note.textContent=!joined?t('等待对手进入新版球桌…','Waiting for your opponent to open the updated table…'):
      !cursor?t('打个招呼吧，比赛计时照常进行。','Say hello. The shot clock keeps running.'):t('聊天时比赛仍在计时','The shot clock keeps running');
    update();
  }
  async function request(msg){
    const response=await fetch(guestDuel?'/account/friends/chat':'/account/chat',{method:'POST',cache:'no-store',
      headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout?.(6000),
      body:JSON.stringify({scope:owner,nonce:web,after:cursor,...msg})});
    if([401,403,410].includes(response.status)){
      closed=true;log.replaceChildren();input.value='';unread=0;attempt=null;
      note.textContent=t('聊天已结束','Chat ended');update();return;
    }
    if(response.status===429){note.textContent=t('发送太快，请稍后再试。','Slow down and send again.');return}
    if(response.status===400){note.textContent=t('请输入 1 至 160 个字的单行文字。','Use 1 to 160 characters on one line.');return}
    if(!response.ok)throw Error();
    const data=await response.json();
    receive(data);return true;
  }
  function schedule(){
    clearTimeout(timer);
    if(!closed&&!document.hidden)timer=setTimeout(poll,panel.hidden?4600:1600);
  }
  async function poll(){
    if(closed||document.hidden||reading||posting)return;
    reading=true;
    try{pendingRead=request();await pendingRead}catch{note.textContent=t('正在重新连接…','Reconnecting…')}
    finally{reading=false;schedule()}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(send.disabled||posting)return;
    const text=input.value.trim();
    if(!text)return;
    if(attempt?.text!==text)attempt={text,id:crypto.randomUUID().replaceAll('-','')};
    posting=true;update();
    try{
      // Serialize reads and writes so a slow empty response cannot erase a new message.
      if(reading)await pendingRead;
      if(!closed&&await request(attempt)){
        if(input.value.trim()===text)input.value='';
        attempt=null;
      }
    }catch{note.textContent=t('未确认送达，请再点发送。','Not confirmed. Tap Send again.')}
    finally{posting=false;update();schedule()}
  };
  let pendingRead;
  input.addEventListener('input',update);
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)poll()});
  window.addEventListener('pagehide',()=>{clearTimeout(timer);log.replaceChildren();cursor=0;attempt=null;input.value=''});
  window.addEventListener('pageshow',poll);
  update();poll();
})();
