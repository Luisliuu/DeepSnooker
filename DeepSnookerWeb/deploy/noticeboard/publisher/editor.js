'use strict';
const $=id=>document.getElementById(id), admin=location.pathname==='/monitor/announcements';
$('back').hidden=!admin;
if(!admin&&location.hash){
  sessionStorage.setItem('ds-local',location.hash.slice(1));history.replaceState(null,'','/');
}
const auth=admin?'':sessionStorage.getItem('ds-local')||'';
let state=null,busy=false,en=false,pending=null,timer,queue=Promise.resolve(),changes=0;
let tab='live',target='',base='',offset=0,dirty=false,stale=false;
const keys=['title','text','titleEn','textEn','line','lineEn'];
const date=ms=>new Date(ms+28800000).toISOString().slice(0,16);
const fmt=t=>date(t).replace('T',' ');
const toMs=v=>v?Date.parse(v.slice(0,16)+':00+08:00'):0;
const now=()=>Date.now()+offset;
const labels={create:'新建',edit:'修改',pin:'置顶',unpin:'取消置顶',withdraw:'撤下',import:'迁入',delete:'删除',restore:'恢复'};
const actor={admin:'监控管理员',device:'本机签名',legacy:'旧版编辑器'};
const current=id=>state?.items.find(x=>x.id===id);
function phase(x){return x.withdrawn?'withdrawn':x.item.until&&x.item.until<=now()?'expired':x.start>now()?'scheduled':'live'}
async function api(path,body={}){
  let r;
  if(admin){
    if(path==='save'){sessionStorage.setItem('news-draft',JSON.stringify(body));return {}}
    if(path==='draft')return {draft:JSON.parse(sessionStorage.getItem('news-draft')||'null')};
    body={action:path==='status'?'status':'update',version:body.version||'',notice:path==='status'?body:body.notice};
  }
  try{
    r=await fetch(admin?location.pathname:'/'+path,{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json',...(admin?{'X-DS-Editor':'2'}:{'X-Editor':auth})},body:JSON.stringify(body)})
  }catch{throw Error(admin?'网络连接失败，请重新登录监控或刷新。':'连接已断开，请重新启动本机编辑器。')}
  if(admin&&r.status===401){sessionStorage.removeItem('news-draft');load();state=null;throw Error('授权已过期，请返回球房监控登录。')}
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'请求未完成，请刷新。');
  return data;
}
function msg(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error)}
function read(){
  return {...Object.fromEntries(keys.map(k=>[k,$(k).value])),important:$('important').checked,
    ticker:$('ticker').checked,pinned:$('pinned').checked,date:$('until').value,startDate:$('start').value,target,base};
}
function load(data={}){
  target=data.target||'';base=data.base||'';
  keys.forEach(k=>$(k).value=data[k]||'');
  $(data.important?'important':'normal').checked=true;
  $('ticker').checked=!!data.ticker;$('pinned').checked=!!data.pinned;
  $('english').open=!!(data.titleEn||data.textEn);
  $('until').value=data.date||'';$('start').value=data.startDate||'';
  render();controls();
}
function notice(){
  const v=Object.fromEntries(keys.map(k=>[k,$(k).value.trim()]));
  v.important=$('important').checked;v.ticker=$('ticker').checked;
  if(!v.ticker)v.line=v.lineEn='';
  v.until=toMs($('until').value);
  return v;
}
function line(v){return en?v.lineEn||v.titleEn||'New announcement on the home page.':v.line||v.title}
function render(){
  const v=notice(), english=en&&v.titleEn&&v.textEn,pin=$('pinned').checked,top=pin||v.important;
  $('summaryHint').hidden=v.text.length<45&&v.textEn.length<85&&!v.text.includes('\n')&&!v.textEn.includes('\n');
  $('heading').textContent=target?'编辑公告':'新建公告';$('copy').hidden=!target;
  $('publish').textContent=$('start').value?'预览并预约':target?'预览并更新':'预览并发布';
  $('nt').textContent=$('title').value.length+' / 60';$('nb').textContent=$('text').value.length+' / 1200';
  $('short').hidden=!v.ticker;$('strip').hidden=!v.ticker;
  $('strip').textContent=(en?'News  ·  ':'对战提醒  ·  ')+(line(v)||'公告标题');
  $('top').replaceChildren();$('bottom').replaceChildren();
  const title=document.createElement('h3'),text=document.createElement('p');
  title.textContent=(pin?(en?'Pinned · ':'置顶 · '):'')+(english?v.titleEn:v.title||'公告标题');
  text.textContent=english?v.textEn:v.text||'输入内容后，这里会同步显示预览。';
  $(top?'top':'bottom').append(title,text);
  $('fold').textContent=(top?'▸  ':'▾  ')+(en?'Updates':'更新公告');
  $('expiry').textContent=v.ticker?'滚动提醒需指定截止时间。':'留空表示长期展示，截止后自动隐藏。';
  $('help').textContent=(top?'首页直接展示。':'普通公告默认折叠，预览已展开。')+(en&&!english?'英文页显示中文原文。':'');
  $('en').setAttribute('aria-pressed',en);$('zh').setAttribute('aria-pressed',!en);
}
function controls(){
  stale=!!(state&&target&&current(target)?.revision!==base);
  $('refresh').disabled=busy;$('publish').disabled=busy||!state||stale;
  $('reset').disabled=busy;$('prev').disabled=busy||!state?.page;$('next').disabled=busy||!(tab==='trash'?state?.trashMore:state?.more);
  const selected=current(target);
  $('quick').hidden=!selected||stale;
  $('quick').inert=busy;
  $('takeDown').textContent=selected&&phase(selected)==='scheduled'?'取消预约':'撤下';
  $('edit').inert=busy;$('list').inert=busy;$('copy').disabled=busy;
  if(stale)msg('当前草稿对应的公告已变更，请重新载入或另存为新公告。',true);
}
function el(tag,text,cls){
  const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;
}
function edit(x,clone=false){
  if(dirty&&!confirm('用所选内容替换当前草稿？'))return;
  load({...x.item,target:clone?'':x.id,base:clone?'':x.revision,pinned:!clone&&!!x.pin,
    date:!clone&&x.item.until?date(x.item.until):'',startDate:!clone&&x.start>now()?date(x.start):''});
  dirty=false;changes++;save(true);
  msg(clone?'已复制为新草稿，请核对发布时间。':'已载入所选公告。');
  $('heading').scrollIntoView({block:'start'});$('title').focus({preventScroll:true});
}
function list(){
  const root=$('list');root.replaceChildren();
  for(const b of $('tabs').children)b.setAttribute('aria-pressed',b.dataset.tab===tab);
  const hist=tab==='history',trash=tab==='trash';
  $('manageHint').textContent=trash?'恢复后只回到历史记录，不会重新发布。':hist?'已结束的公告可复制重发或删除。删除会将整条公告和全部版本移入回收站。':'撤下后保留历史记录。删除会移入回收站。';
  $('pages').hidden=!state||!(hist||trash);
  if(!state)return;
  $('page').textContent='第 '+(state.page+1)+' 页';
  const items=trash?(state.trash||[]):hist?state.records:state.items.filter(x=>phase(x)===tab);
  if(!items.length)root.append(el('p',trash?'回收站为空。':hist?'还没有操作记录。':tab==='live'?'暂无展示中的公告。':'暂无待发布的公告。','empty'));
  for(const x of items){
    const row=el('article'),main=el('div'),ops=el('div','','tools'),v=x.item;
    const info=el('details'),head=el('summary');
    const status=trash?'已删除':hist?labels[x.op]:x.pin?'置顶':v.important?'重要':'普通';
    head.append(el('span',status,x.pin?'badge gold':'badge'),el('b',v.title));
    info.append(head,el('p',[v.text,v.titleEn,v.textEn,v.ticker?'滚动提醒 · '+(v.line||v.title):'',v.ticker?v.lineEn:''].filter(Boolean).join('\n\n')));
    const when=fmt(x.start)+' 起 · '+(v.until?fmt(v.until)+' 截止':'长期展示');
    const note=trash?fmt(x.at)+' 删除 · '+actor[x.actor]:hist?fmt(x.at)+' · '+actor[x.actor]+' · '+when:when+(v.ticker?' · 滚动提醒':'');
    main.append(info,el('small',note));
    const add=(label,fn,cls)=>{const b=el('button',label,cls);b.onclick=fn;ops.append(b)};
    const operation=op=>()=>ask({op,target:x.id},x);
    if(trash)add('恢复到历史',operation('restore'));
    else if(hist){
      add('复制重发',()=>edit(x,true));
      if(x.latest){
        if(current(x.id))add(phase(x)==='scheduled'?'取消预约':'撤下',operation('withdraw'),'warn');
        add('删除',operation('delete'),'danger')
      }
    }else{
      add('编辑',()=>edit(x));
      add(x.pin?'取消置顶':'置顶',()=>ask({op:x.pin?'unpin':'pin',target:x.id}));
      add(tab==='scheduled'?'取消预约':'撤下',operation('withdraw'),'warn');
      add('删除',operation('delete'),'danger');
    }
    row.append(main,ops,info.lastChild);root.append(row);
    const description=row.lastChild;description.hidden=true;
    info.ontoggle=()=>{description.hidden=!info.open};
  }
}
function online(next){
  state=next;if(next)offset=state.now-Date.now();
  const count=k=>state?.items.filter(x=>phase(x)===k).length;
  $('sync').textContent=state?'● 香港站已连接':'官网未连接';
  $('live').textContent=state?count('live')+' 条展示中　'+count('scheduled')+' 条待发布':'未连接';
  $('liveNote').textContent=!state?'请刷新状态或重新登录。':state.verified?'全部时间均为北京时间。点击标题查看正文。':'已保存到服务器，首页同步中。请稍后刷新。';
  list();controls();
}
async function refresh(page=0,silent=false){
  if(busy||pending)return;
  busy=true;controls();
  try{
    const next=await api('status',{page});
    if(silent&&state&&state.version!==next.version){
      if(!dirty&&!target){online(next);return}
      $('liveNote').textContent='公告有更新，请刷新状态后再操作。';return
    }
    if(silent&&state&&state.version===next.version&&state.verified===next.verified&&state.items.length===next.items.length&&state.items.every((x,i)=>x.id===next.items[i].id&&(x.start>state.now)===(next.items[i].start>next.now)))return;
    online(next);if(!silent&&!stale)msg('已读取官网最新状态。');
  }catch(e){online(null);msg(e.message,true);$('liveNote').textContent=e.message}
  finally{busy=false;controls()}
}
function save(silent=false){
  clearTimeout(timer);
  const v=read(),n=changes;
  queue=queue.then(async()=>{
    try{await api('save',v);if(changes===n&&!silent&&!stale)msg(admin?'草稿已保存在当前标签页。':'草稿已保存在本机。');return true}
    catch(e){msg(e.message,true);return false}
  });
  return queue;
}
function update(){dirty=true;changes++;render();clearTimeout(timer);timer=setTimeout(()=>save(),500)}
function ask(cmd,record){
  if(busy||!state)return;
  const x=current(cmd.target)||record,v=cmd.item||x?.item;
  if(!v)return;
  pending={version:state.version,notice:cmd};
  const publish=cmd.op==='save';
  const label=publish?(cmd.start?'确认预约':x?'确认更新':'确认发布'):cmd.op==='withdraw'&&phase(x)==='scheduled'?'取消预约':labels[cmd.op];
  $('question').textContent=label+'？';
  $('content').textContent=[v.title,v.text,v.titleEn,v.textEn,v.ticker?'对战提醒 · '+(v.line||v.title):'',v.ticker?v.lineEn:''].filter(Boolean).join('\n\n');
  $('note').textContent=publish?[(cmd.pinned?'置顶':v.important?'首页常显':'折叠显示'),cmd.start?fmt(cmd.start)+' 发布':'立即发布',v.until?fmt(v.until)+' 截止':'长期展示','北京时间',x&&phase(x)==='live'&&cmd.start?'当前版本将立即撤下，到时再发布。':''].filter(Boolean).join(' · '):'仅更改所选公告，操作将记入历史。';
  if(cmd.op==='delete')$('note').textContent='从官网撤下并将这条公告的所有版本移入回收站。可在回收站恢复。';
  if(cmd.op==='restore')$('note').textContent='恢复到历史记录，官网不会重新展示。';
  if(cmd.op==='withdraw')$('note').textContent='立即停止展示或取消预约。该公告仍保留在历史记录中。';
  $('accept').textContent=cmd.op==='delete'?'确认删除':label;
  $('accept').classList.toggle('destructive',cmd.op==='delete');
  $('confirm').showModal();$('content').scrollTop=0;
}
$('publish').onclick=()=>{
  if(stale)return;
  const v=notice(),start=toMs($('start').value);
  if(!$('edit').reportValidity()||!v.title||!v.text)return msg('请填写公告标题和正文。',true);
  if(!!v.titleEn!==!!v.textEn){$('english').open=true;return msg('英文标题和正文请一起填写。',true)}
  if(v.ticker&&!v.until)return msg('请设置对战提醒的截止时间。',true);
  if(start&&start<=now())return msg('请将发布时间设在未来。',true);
  if(v.until&&v.until<=Math.max(start,now()+15000))return msg('截止时间须晚于发布时间和当前时间。',true);
  ask({op:'save',target,item:v,start,pinned:$('pinned').checked})
};
$('accept').onclick=async()=>{
  if(busy||!pending)return;
  const req=pending,cmd=req.notice;pending=null;$('confirm').close();busy=true;controls();
  try{
    if(cmd.op==='save'&&!await save(true))return;
    const next=await api('publish',req);
    const x=next.items.find(x=>x.revision===next.revision);
    if(cmd.op==='save'){
      target=x.id;base=x.revision;dirty=false;tab=phase(x);changes++;await save(true);
    }else if(target===cmd.target){
      if(x){base=x.revision;$('pinned').checked=!!x.pin}
      else if(!dirty){load();changes++}
      else{target='';base='';$('start').value='';$('until').value='';$('pinned').checked=false}
      changes++;await save(true)
    }
    render();online(next);
    msg(next.verified?(cmd.op==='delete'?'已移入回收站。':cmd.op==='withdraw'?'已撤下，历史记录已保留。':cmd.op==='restore'?'已恢复至历史记录。':cmd.start?'预约已保存，服务器会自动发布。':'公告已更新。'):'服务器已保存，首页同步中，请刷新确认。',!next.verified);
  }catch(e){online(null);msg(e.message+' 请刷新状态。',true);$('liveNote').textContent=e.message}
  finally{busy=false;controls()}
};
$('confirm').onclose=()=>{pending=null};
$('cancel').onclick=()=>$('confirm').close();
$('edit').onsubmit=e=>e.preventDefault();$('edit').oninput=update;
$('tabs').onclick=e=>{if(e.target.dataset.tab&&!busy){tab=e.target.dataset.tab;$('list').scrollTop=0;if(state?.page)refresh(0);else{list();controls()}}};
$('takeDown').onclick=()=>ask({op:'withdraw',target});
$('remove').onclick=()=>ask({op:'delete',target});
$('refresh').onclick=()=>refresh();$('next').onclick=()=>refresh(state.page+1);$('prev').onclick=()=>refresh(state.page-1);
$('save').onclick=()=>save();
$('reset').onclick=()=>{if(!dirty||confirm('清空当前草稿？已发布的公告保持不变。')){load();dirty=false;changes++;save(true);msg('新建公告');$('title').focus()}};
$('copy').onclick=()=>{target='';base='';$('start').value='';$('until').value='';$('pinned').checked=false;update();controls()};
$('zh').onclick=()=>{en=false;render()};$('en').onclick=()=>{en=true;render()};
for(const [name,h] of [['hour',1],['day',24],['clear',0]])$(name).onclick=()=>{
  $('until').value=h?date(Math.max(now(),toMs($('start').value))+h*3600000):'';update()
};
$('later').onclick=()=>{$('start').value=date(Math.ceil(now()/60000)*60000+600000);update()};
$('immediate').onclick=()=>{$('start').value='';update()};
render();
(async()=>{
  try{const d=await api('draft');if(!changes&&d.draft){load(d.draft);dirty=!!(d.draft.title||d.draft.text)}}
  catch(e){msg(e.message,true)}
  await refresh();
  setInterval(()=>{if(!document.hidden&&state)refresh(state.page,true)},45000);
  if(!admin)setInterval(()=>api('heartbeat').catch(()=>{online(null);msg('请重新启动本地编辑器。',true)}),60000);
})();
