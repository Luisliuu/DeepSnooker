'use strict';
const $=id=>document.getElementById(id);
const duration=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
const names={practice:'练习',local:'同屏双人',ai:'人机',friend:'好友约战',watch:'观战'};
const fmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function tag(name,text){
  const el=document.createElement(name);
  if(text!=null)el.textContent=text;
  return el;
}
let page=0,list=[],running=false;
function draw(){
  const term=$('find').value.trim().toLowerCase();
  const rows=list.filter(u=>(!$('online').checked||u.live.length)&&
    ['#'+u.id,u.name,u.email,...u.live.map(t=>t.desk)].some(s=>s.toLowerCase().includes(term)));
  page=Math.min(page,Math.max(0,Math.ceil(rows.length/30)-1));
  const start=page*30;
  $('players').replaceChildren(...rows.slice(start,start+30).map(u=>{
    const tr=tag('tr'),user=tag('td'),desk=tag('td');
    user.append(tag('strong',u.name+'  #'+u.id),tag('small',u.email));
    for(const t of u.live)desk.append(tag('span',t.desk+' · '+names[t.mode]+(t.shots==null?'':' · '+t.shots+' 杆')));
    if(!u.live.length)desk.textContent='—';
    tr.append(user,desk,...[u.today,u.play,u.viewed,u.watch].map(v=>tag('td',duration(v))),
              tag('td',u.count),tag('td',u.seen?fmt.format(u.seen*1000):'—'));
    return tr;
  }));
  $('empty').hidden=!!rows.length;
  $('range').textContent='共 '+rows.length+' 位 · 第 '+(page+1)+' 页';
  $('prev').disabled=!page;$('next').disabled=rows.length<=start+30;
}
function clear(){
  list=[];$('metrics').replaceChildren();draw();
}
async function update(){
  if(running||document.hidden)return;
  running=true;
  const day=$('day').value;
  try{
    const res=await fetch('/monitor/players/data?day='+encodeURIComponent(day),{cache:'no-store'});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(document.hidden||day!==$('day').value)return;
    list=data.users.sort((a,b)=>Number(!!b.live.length)-Number(!!a.live.length)||b.seen-a.seen);
    const total=k=>duration(list.reduce((n,u)=>n+u[k],0));
    $('day').value=data.day;
    $('metrics').replaceChildren(...[['注册账号',list.length],['当前活跃',list.filter(u=>u.live.length).length],
      ['当日打球',total('today')],['当日观战',total('viewed')]].map(([s,n])=>{
        const el=tag('article',s);el.append(tag('strong',n));return el;
      }));
    $('status').textContent=fmt.format(data.now*1000)+' 更新 · 15 秒自动刷新';
    draw();
  }catch{clear();$('status').textContent='暂时无法读取，请返回球桌监控重新登录。'}
  finally{running=false}
}
$('prev').onclick=()=>{page=Math.max(page-1,0);draw()};
$('next').onclick=()=>{page++;draw()};
$('find').oninput=$('online').onchange=()=>{page=0;draw()};
$('retry').onclick=$('day').onchange=()=>{page=0;update()};
addEventListener('pagehide',clear);
document.addEventListener('visibilitychange',()=>document.hidden?clear():update());
setInterval(update,15000);update();
