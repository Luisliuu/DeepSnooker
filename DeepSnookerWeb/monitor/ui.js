'use strict';
const $=id=>document.getElementById(id);
const text=(k,v)=>{$(k).textContent=String(v)};
const visible=(id,on)=>{$(id).hidden=!on};
const two=n=>String(n).padStart(2,'0');
const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Shanghai'});
const at=n=>clock.format(n*1000);
const span=n=>n>=3600?Math.floor(n/3600)+' 时 '+Math.floor(n%3600/60)+' 分':n>=60?Math.floor(n/60)+' 分 '+two(n%60)+' 秒':n+' 秒';
const modes={practice:'练习',ai:'人机对战',local:'同桌双人',friend:'好友约战'};
const kind={opened:'入桌',idle:'无操作腾桌',absent:'失联腾桌',resumed:'恢复球局',expired:'暂存到期',reused:'替换最早暂存',full:'满桌请求'};
const cell=(tag,value,cls='')=>{const e=document.createElement(tag);e.textContent=value;e.className=cls;return e};
const duration=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(two).join(':');
function seatRow(table,values){
  const labels=$(table).querySelectorAll('th'),tr=document.createElement('tr');
  values.forEach((value,i)=>{
    const td=cell('td','');td.dataset.name=labels[i].textContent;
    td.append(value);tr.append(td);
  });
  return tr;
}
function occupancy(id,num,cap){
  $(id).replaceChildren(String(num),cell('small','/ '+cap));
}
let ticking=[];
function tick(){
  const now=performance.now();
  for(const {el,start,base} of ticking)el.textContent=duration(base+Math.min(8,Math.floor((now-start)/1000)));
}
setInterval(tick,1000);
function timerCell(seconds,live){
  const el=cell('span',duration(seconds));
  if(live)ticking.push({el,start:performance.now(),base:seconds});
  return el;
}
function friendRows(pool){
  const f=pool?.tables||[], phases={waiting:'等待中',playing:'比赛中',finished:'已结束'};
  const sum=(key,list=f)=>list.reduce((acc,t)=>acc+t[key],0);
  const playing=f.filter(t=>t.phase==='playing'),map=[],rows=[];
  const warning=pool===null;
  visible('friends',pool!==undefined);
  visible('friendPolicy',!!pool);
  visible('friendEmpty',!f.length);
  visible('friendList',!!f.length);
  text('friendEmpty',warning?'联机快照暂不可用，正在重试。':'暂无联机房间');
  $('friendEmpty').classList.toggle('warn',warning);
  if(pool){
    occupancy('fUsed',pool.used,pool.capacity);
    text('fLoad','比赛中 '+playing.length+' · 等待 '+f.filter(t=>t.phase==='waiting').length);
    text('playingNow',sum('connected',playing));
    text('allSeats','全部房间已入座 '+sum('players')+' 人');
    text('watchNow',sum('viewers'));
    text('watchRooms',f.filter(t=>t.viewers).length+' 个房间有观众');
    for(let i=1;i<=pool.capacity;i++){
      const t=f.find(x=>x.slot===i),name='L'+two(i);
      const tile=cell('span',name,t?t.phase:'free');
      tile.append(cell('small',t?phases[t.phase]:'空闲'));map.push(tile);
      if(!t)continue;
      const val=[name,cell('span',phases[t.phase],'phase '+t.phase),
        t.players+' / 2',t.connected,t.viewers,t.shots,
        t.phase==='waiting'?'—':timerCell(t.elapsed,t.phase==='playing'),timerCell(t.age,true)];
      const tr=seatRow('friendTable',val);
      if(t.connected<t.players)tr.children[3].classList.add('quiet');
      rows.push(tr);
    }
  }else{
    for(const id of ['fUsed','playingNow','watchNow'])text(id,'—');
    for(const id of ['fLoad','allSeats','watchRooms'])text(id,warning?'快照不可用':'未接入独立桌');
  }
  $('friendMap').replaceChildren(...map);$('friendRows').replaceChildren(...rows);
}
function render(d){
  ticking=[];
  const linked=Object.hasOwn(d,'friend');
  const mixed=d.tables.some(t=>t.mode==='friend');
  const main=mixed?d.tables.filter(t=>t.mode!=='friend'):d.tables;
  const matches=mixed?d.tables.filter(t=>t.mode==='friend'&&t.phase):[];
  const pool=linked?d.friend:mixed?{tables:matches,used:matches.length,capacity:d.capacity}:undefined;
  friendRows(pool);
  text('mainTitle',mixed?'共用桌位':'个人球桌');
  text('usedLabel',mixed?'共用桌占用':'个人桌占用');
  const c=d.counts;
  occupancy('used',d.used,d.capacity);
  for(const key of ['cached','free'])text(key,d[key]);
  text('total','共 '+d.capacity+' 桌');
  text('load','使用率 '+Math.round(100*d.used/d.capacity)+'%');
  text('released',c.absent+c.idle);
  text('reasons','无操作 '+c.idle+' · 失联 '+c.absent);
  text('policy','无操作 '+d.inactive+' 秒或失联 '+d.absent+' 秒后腾桌。个人桌暂存最多 '+Math.round(d.idle/60)+' 分钟，在桌时长从首次入桌算起。');
  const map=[],rows=[],bySlot=new Map(d.tables.map(t=>[t.slot,t]));
  for(let i=1;i<=d.capacity;i++){
    const t=bySlot.get(i);
    const group=!t?'free':t.busy?'busy':t.remaining<=30?'due':'playing';
    const tile=cell('span',two(i),group);
    tile.title=two(i)+' 号桌 · '+(!t?'可用':modes[t.mode]+' · '+t.shots+' 杆 · '+(t.busy?'处理中':span(t.remaining)+'后释放'));
    tile.setAttribute('aria-label',tile.title);
    map.push(tile);
    if(!t||t.mode==='friend')continue;
    const row=seatRow('table',['P'+two(i),modes[t.mode],t.shots,t.mode==='local'?2:1,timerCell(t.age,true),
      span(t.quiet),span(t.seen),t.busy?'处理中':span(t.remaining)]);
    if(group==='due')row.lastChild.className='warn';
    rows.push(row);
  }
  $('map').replaceChildren(...map);$('rows').replaceChildren(...rows);
  visible('table',!!rows.length);visible('empty',!rows.length);
  const practice=main.filter(t=>t.mode==='practice').length;
  text('modes','练习 '+practice+' · 对战 '+(main.length-practice));
  const events=[d,...(d.friend?[d.friend]:[])].flatMap((s,i)=>s.events.map(evt=>({
    stamp:s.updated-evt.ago,title:(i?'联机 ':'个人 ')+(evt.slot?two(evt.slot)+' · ':'')+
      (i&&evt.kind==='expired'?'房间释放':kind[evt.kind])})));
  $('history').replaceChildren(...events.sort((a,b)=>b.stamp-a.stamp).slice(0,24).map(evt=>{
    const li=document.createElement('li');
    li.append(cell('span',evt.title),cell('time',at(evt.stamp)));return li;
  }));
  visible('none',!events.length);
  text('counts','个人桌累计开桌 '+c.opened+' · 恢复 '+c.resumed+' · 满桌 '+c.full+
    (d.friend?'  /  联机累计开房 '+d.friend.counts.opened+' · 已释放 '+d.friend.counts.expired:''));
  text('uptime','个人服务运行 '+span(d.uptime)+(d.friend?' · 联机服务运行 '+span(d.friend.uptime):''));
  text('status',at(d.updated)+' 更新');$('status').className='live';
  trends.update();
}
let timer,serial=0,polling=true,logged=false;
function conceal(){
  trends.reset();ticking=[];
  visible('report',false);
  for(const id of ['map','rows','history','friendRows','friendMap'])$(id).replaceChildren();
  for(const id of ['free','used','total','load','cached','released','reasons','counts','uptime','modes','policy','playingNow','watchNow','watchRooms','allSeats','fUsed','fLoad','friendEmpty'])text(id,'');
  $('status').className='';
}
function state(message=''){
  visible('entry',!polling);visible('out',logged);visible('retry',polling);
  text('notice',message);visible('notice',!!message);
  if(!polling||message){conceal();text('status',message?'暂停显示':'请登录')}
}
async function request(path,body){
  const control=new AbortController(),timeout=setTimeout(()=>control.abort(),8500);
  try{
    const options={cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error',signal:control.signal};
    if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await fetch('/monitor/'+path,options);
    return {status:res.status,data:res.ok?await res.json():null};
  }finally{clearTimeout(timeout)}
}
async function refresh(){
  clearTimeout(timer);
  if(!polling||document.hidden)return;
  const id=++serial;
  $('retry').disabled=true;
  try{
    const {status,data}=await request('data');
    if(id!==serial)return;
    if(status===401){
      text('error',logged?'登录已失效，请重新输入口令。':'');
      logged=polling=false;state();return;
    }
    if(status===503){logged=true;state('暂时没有有效快照，无法判断桌况。每 5 秒自动重试。');return}
    if(status!==200)throw Error();
    logged=true;state();render(data);
  }catch{
    if(id===serial)state('连接中断，无法确认当前桌况。每 5 秒自动重试。');
  }finally{
    if(id===serial){
      $('retry').disabled=false;
      if(polling&&!document.hidden)timer=setTimeout(refresh,5000);
    }
  }
}
function mask(){
  $('code').type='password';text('show','显示');
}
$('show').onclick=()=>{
  if($('code').type==='password'){$('code').type='text';text('show','隐藏')}else mask();
};
$('login').onsubmit=async e=>{
  e.preventDefault();
  if($('submit').disabled)return;
  $('submit').disabled=true;mask();text('error','');text('submit','正在验证…');
  try{
    const {status}=await request('login',{code:$('code').value,remember:$('remember').checked});
    $('code').value='';
    if(status!==200){
      text('error',status===429?'尝试次数过多，请稍后再试。':status===401?'口令有误，请重新输入。':'暂时无法登录，请稍后再试。');
      return;
    }
    logged=polling=true;state();text('status','正在连接');await refresh();
  }catch{text('error','连接失败，请检查网络后重试。')}
  finally{$('submit').disabled=false;text('submit','进入监控')}
};
$('out').onclick=async()=>{
  ++serial;clearTimeout(timer);polling=false;conceal();$('out').disabled=true;text('status','正在退出');
  try{
    const {status}=await request('logout',{});
    if(status!==200)throw Error();
    logged=false;state();text('error','');$('remember').checked=false;mask();
  }catch{
    text('notice','无法确认退出，请恢复网络后再次退出。');visible('notice',true);text('status','退出未完成');visible('retry',false);
  }finally{$('out').disabled=false}
};
$('retry').onclick=refresh;
function pause(){clearTimeout(timer);++serial;mask();conceal();if(polling)text('status','正在连接')}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else refresh()});
window.addEventListener('pagehide',pause);
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
// The dataset contains aggregate numbers only. Dates are UTC+8 day numbers.
const trends=(()=>{
 const dayName=n=>new Date(n*86400000).toISOString().slice(0,10);
 const short=n=>dayName(n).slice(5).replace('-','/');
 const quarter=i=>two(Math.floor(i/4))+':'+two(i%4*15);
 const duration=s=>s==null?'—':span(Math.round(s));
 const round=n=>n===0?'0':n<.01?'<0.01':String(+n.toFixed(2));
 const first=()=>({count:0,sum:0,max:0,when:0});
 const accumulate=(obj,n,sum,peak,stamp)=>{
   if(!obj.count||peak>obj.max){obj.max=peak;obj.when=stamp}
   obj.count+=n;obj.sum+=sum;
 };
 let enabled=false,requestID=0,lastRead=0,snap=null,selected=null,dates=[],days=new Map(),point=null,focusDay=true;
 const has=el=>!$(el).hidden;
 const step=()=>Number($('resolution').value);
 const period=()=>Number($('window').value);
 const hourOf=t=>Math.floor((t+28800)%86400/900);
 const maxDay=()=>Math.floor((snap.at+28800)/86400);
 const dayList=()=>dates.filter(d=>d>maxDay()-period());
 let dataset=null,isFriend=false;
 function clearSeries(){
   snap=null;days.clear();dates=[];point=null;
   visible('analysis',false);
   for(const key of ['dayPick','daily','byHour','byDay','roundRows'])$(key).replaceChildren();
   for(const key of ['average','mean','hits','people','hours','denied','peak','when','point','dayInfo','coverage',
       'starts','abandoned','finishes','gameTime','topTables','topPlayers','topWatch','meanWatch'])text(key,'');
 }
 function setPool(friends){
   isFriend=friends;point=null;
   const data=friends?dataset?.friend:dataset;
   visible('pools',!!dataset&&Object.hasOwn(dataset,'friend'));
   $('primaryBtn').setAttribute('aria-pressed',String(!friends));
   $('friendBtn').setAttribute('aria-pressed',String(friends));
   const extra=friends||(!dataset?.friend&&!!data?.audience?.length&&!Object.hasOwn(data,'friend'));
   for(const k of ['frameRecord','matchStats','hourKind'])visible(k,extra);
   visible('hourTitle',!extra);
   const choices={users:'玩家数',meanTime:'人均时长',high:'在线峰值'};
   if(extra)Object.assign(choices,{games:'完成对局',gameTime:'每局时长',viewers:'观战峰值',players:'在赛选手峰值'});
   else $('hourKind').value='active';
   const cur=$('trend').value;
   $('trend').replaceChildren(...Object.entries(choices).map(([key,value])=>{
     const o=cell('option',value);o.value=key;return o;
   }));
   $('trend').value=choices[cur]?cur:'users';
   if(!data?.days?.length){
     clearSeries();status('联机统计暂不可用，等待新的采样。',true);return;
   }
   visible('analysis',true);ingest(data);
 }
 $('primaryBtn').onclick=()=>setPool(false);
 $('friendBtn').onclick=()=>setPool(true);
 $('hourKind').onchange=()=>{point=null;if(snap)drawHour()};
 function ingest(data){
   snap=data;days.clear();
   for(const [date,users,seconds,hits,denied,from,to] of data.days){
     days.set(date,{...first(),date,users,seconds,hits,denied,from,to,meanTime:users?seconds/users:null,slots:[],
       tables:{...first(),slots:[]},players:{...first(),slots:[]},viewers:{...first(),slots:[]},
       started:0,completed:0,abandoned:0,elapsed:0,gameTime:null});
   }
   for(const [d,q,n,sum,peak,stamp] of data.slots){
     const item=days.get(d);
     if(item){item.slots.push([q,n,sum,peak,stamp]);accumulate(item,n,sum,peak,stamp)}
   }
   for(const [d,started,completed,elapsed,abandoned] of data.frames||[]){
     const item=days.get(d);
     if(item)Object.assign(item,{started,completed,elapsed,abandoned,gameTime:completed?elapsed/completed:null});
   }
   for(const [d,q,n,ts,tp,ps,pp,vs,vp] of data.audience||[]){
     const item=days.get(d);
     if(!item)continue;
     for(const [key,total,peak] of [['tables',ts,tp],['players',ps,pp],['viewers',vs,vp]]){
       const group=item[key];group.slots.push([q,n,total,peak,0]);
       accumulate(group,n,total,peak,0);
     }
   }
   dates=Array.from(days.keys()).sort((a,b)=>a-b);
   if(focusDay||!days.has(selected))selected=maxDay();
   if(!days.has(selected))selected=dates[dates.length-1];
   if(selected<=maxDay()-period())$('window').value='90';
   const items=dates.slice().reverse().map(n=>{const o=cell('option',dayName(n));o.value=n;return o});
   $('dayPick').replaceChildren(...items);
   draw();
 }
 function status(msg,problem=false){text('historyState',msg);$('historyState').classList.toggle('problem',problem)}
 async function sync(force=false){
   if(!enabled||!logged||!polling||document.hidden||(!force&&Date.now()-lastRead<29000))return;
   lastRead=Date.now();const id=++requestID;
   try{
     const r=await request('history');
     if(id!==requestID||!enabled||!logged)return;
     if(r.status===401){logged=polling=false;state();return}
     if(r.status!==200||!r.data.days.length)throw Error();
     dataset=r.data;setPool(isFriend&&Object.hasOwn(dataset,'friend'));
   }catch{
     if(id!==requestID)return;
     status(snap?'统计更新中断，以下为 '+at(snap.at)+' 的历史快照。':'暂未收到统计数据。采集启动后自动更新。',true);
   }
 }
 function reset(){
   requestID++;dataset=null;lastRead=0;clearSeries();
   visible('archive',false);visible('views',false);visible('pools',false);
   status('正在读取统计…');
 }
 function view(history){
   enabled=history;
   visible('views',true);visible('archive',enabled);visible('report',!enabled);
   $('liveBtn').setAttribute('aria-pressed',String(!enabled));$('histBtn').setAttribute('aria-pressed',String(enabled));
   if(enabled)sync();else {$('historyState').classList.remove('problem')}
 }
 function chart(id,vals,labels,chosen,choose,yFormat){
   const box=$(id),w=Math.max(234,box.clientWidth),h=box.clientHeight||170;
   const create=(tag,attrs,content)=>{
     const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
     for(const [key,v] of Object.entries(attrs))e.setAttribute(key,v);
     if(content!=null)e.textContent=content;return e;
   };
   const g=create('svg',{viewBox:'0 0 '+w+' '+h,'aria-hidden':'true'});
   const add=(tag,attrs,value)=>g.append(create(tag,attrs,value));
   const actualMax=Math.max(1,...vals.map(v=>v?.top??v?.y??0));
   const unit=actualMax<=4?1:Math.ceil(actualMax/4);
   const max=unit*4,start=36,bottom=h-24,top=14,width=w-start-8,col=width/vals.length;
   const y=v=>bottom-(bottom-top)*v/max;
   const stride=Math.max(1,Math.ceil(vals.length/Math.max(4,Math.floor(width/48))));
   for(let j=0;j<=4;j++){
     const yy=y(j*unit);
     add('line',{x1:start,y1:yy,x2:w-8,y2:yy,stroke:'#dfe6dd','stroke-dasharray':j?'3 3':'0'});
     add('text',{x:start-6,y:yy+4,'text-anchor':'end'},yFormat(j*unit));
   }
   let last=null;
   vals.forEach((v,i)=>{
     const x=start+i*col,m=x+col/2,bar=Math.max(1,Math.min(36,col*.64));
     if(i===chosen||!v)add('rect',{x,y:top,width:Math.max(1,col-.7),height:bottom-top,fill:i===chosen?'#d9eadc':'#ebece6',opacity:i===chosen?1:.6});
     if(v){
       const rectH=Math.max(1.5,bottom-y(v.y));
       add('rect',{x:m-bar/2,y:bottom-rectH,width:bar,height:rectH,rx:Math.min(3,bar/4,rectH/2),fill:i===chosen?'#08503c':'#278063'});
       if(v.top!=null){
         if(last)add('line',{x1:last.x,y1:last.y,x2:m,y2:y(v.top),stroke:'#bb8027','stroke-width':1.4});
         add('circle',{cx:m,cy:y(v.top),r:Math.min(3.4,.35*col),fill:'#b37a26'});
         last={x:m,y:y(v.top)};
       }else if(vals.length===7&&col>=34)add('text',{x:m,y:y(v.y)-5,'text-anchor':'middle'},yFormat(v.y));
     }else last=null;
     if(i%stride===0&&m<w-13)add('text',{x:m,y:h-5,'text-anchor':'middle'},labels[i]);
   });
   box.replaceChildren(g);
   const hit=e=>{
     const r=box.getBoundingClientRect(),i=Math.floor(((e.clientX-r.left)*w/r.width-start)/col);
     if(i>=0&&i<vals.length&&chosen!==i)choose(i);
   };
   box.onclick=hit;
   if(id==='byHour')box.onpointermove=e=>{if(e.pointerType==='mouse')hit(e)};
   box.onkeydown=e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();choose(Math.min(vals.length-1,Math.max(0,chosen+(e.key==='ArrowLeft'?-1:1))));
     }
   };
 }
 function drawHour(){
   const item=days.get(selected),size=step(),metric=$('hourKind').value;
   if(!item)return;
   const data=metric==='active'?item:item[metric];
   text('avgLegend',({active:'平均在线',tables:'平均桌数',viewers:'平均观战',players:'平均在赛'})[metric]);
   const slots=Array.from({length:96/size},first);
   for(const [q,n,sum,p,t] of data.slots)accumulate(slots[Math.floor(q/size)],n,sum,p,t);
   if(point==null){
     const peak=slots.findIndex(v=>v.count&&v.max===data.max);
     point=data.max&&peak>=0?peak:Math.floor(hourOf(item.to)/size);
   }
   point=Math.min(slots.length-1,Math.max(0,point));
   chart('byHour',slots.map(v=>v.count?{y:v.sum/v.count,top:v.max}:null),
     slots.map((_,i)=>quarter(i*size).slice(0,2)+'时'),point,i=>{point=i;drawHour()},String);
   const v=slots[point],a=quarter(size*point),b=quarter(size*(point+1));
   text('point',a+'–'+b+' · '+(v.count?'均值 '+round(v.sum/v.count)+' · 峰值 '+v.max:'未采样'));
   $('prevQ').disabled=point===0;$('nextQ').disabled=point===slots.length-1;
 }
 function select(d){
   if(!days.has(d))return;
   if(d<=maxDay()-period())$('window').value='90';
   selected=d;focusDay=d===maxDay();point=null;draw();
 }
 function drawDay(){
   const seq=Array.from({length:period()},(_,i)=>maxDay()-period()+1+i),metric=$('trend').value;
   const minutes=['meanTime','gameTime'].includes(metric);
   const fmt=minutes?n=>String(+n.toFixed(1)):String;
   const vals=seq.map(d=>{
     const v=days.get(d);if(!v||!v.count)return null;
     if(minutes)return v[metric]==null?null:{y:v[metric]/60};
     if(metric==='games')return v.tables.count?{y:v.completed}:null;
     if(metric==='players'||metric==='viewers')return v[metric].count?{y:v[metric].max}:null;
     return {y:metric==='high'?v.max:v.users};
   });
   chart('byDay',vals,seq.map(short),seq.indexOf(selected),i=>select(seq[i]),fmt);
   const u=days.get(selected),index=dayList().indexOf(selected);
   text('compare',(minutes?'单位为分钟':metric==='games'?'单位为局':'单位为人')+' · 点击柱形切换日期');
   const value=vals[seq.indexOf(selected)];
   text('dayInfo',short(selected)+' · '+$('trend').selectedOptions[0].textContent+' '+
     (!value?'—':minutes?duration(value.y*60):value.y+(metric==='games'?' 局':' 人')));
   $('prevD').disabled=index<=0;$('nextD').disabled=index<0||index===dayList().length-1;
 }
 function draw(){
   if(!snap||!days.has(selected)||!enabled)return;
   const u=days.get(selected);
   $('dayPick').value=String(selected);$('today').disabled=selected===maxDay();
   status('北京时 '+at(snap.at)+' 更新 · '+(selected===maxDay()?'今日已采集 ':'采集区间 ')+at(u.from)+' – '+at(u.to)+' · 每 30 秒刷新');
   text('people',u.users);text('hits','成功击球 '+u.hits+' 杆');
   text('average',duration(u.meanTime));text('hours','合计 '+span(u.seconds));
   text('peak',u.count?u.max:'—');text('when',u.max?'首次峰值 '+at(u.when):'暂无在线玩家');
   text('mean',u.count?round(u.sum/u.count):'—');text('denied','计算繁忙 '+u.denied+' 次');
   const total=(v,k)=>v[k].count?v[k].max:'—';
   const tally=(v,k)=>v.tables.count?v[k]:'—';
   const timed=(v,time)=>v.tables.count?duration(time):'—';
   text('starts',tally(u,'started'));text('abandoned','中止 '+tally(u,'abandoned')+' 局');
   text('finishes',tally(u,'completed'));text('gameTime','每局平均 '+timed(u,u.gameTime));
   text('topTables',total(u,'tables')+' 桌');text('topPlayers','在赛峰值 '+total(u,'players')+' 人');
   text('topWatch',total(u,'viewers')+' 人');
   text('meanWatch','平均观战 '+(u.viewers.count?round(u.viewers.sum/u.viewers.count):'—')+' 人');
   $('roundRows').replaceChildren(...dayList().reverse().map(d=>{
     const v=days.get(d),a=cell('button',short(d));
     a.onclick=()=>{select(d);$('archive').scrollIntoView({block:'start'})};
     const row=seatRow('rounds',[a,tally(v,'started'),tally(v,'completed'),timed(v,v.gameTime),
       timed(v,v.elapsed),total(v,'tables'),total(v,'players'),total(v,'viewers')]);
     if(selected===d)row.className='chosen';return row;
   }));
   drawHour();drawDay();
   const names=Array.from(document.querySelectorAll('#records th'),n=>n.textContent);
   $('daily').replaceChildren(...dayList().reverse().map(d=>{
     const row=cell('tr','',selected===d?'chosen':''),v=days.get(d),a=cell('button',short(d));
     a.onclick=()=>{select(d);$('archive').scrollIntoView({block:'start'})};
     const values=['',v.users,duration(v.meanTime),v.count?round(v.sum/v.count):'—',v.max,v.max?at(v.when):'—',v.hits,v.denied];
     values.forEach((value,i)=>{const td=cell('td',value);td.dataset.name=names[i];if(!i)td.append(a);row.append(td)});
     return row;
   }));
   text('coverage','自 '+dayName(dates[0])+' 起 · 有样本 '+dayList().length+' 天');
 }
 $('histBtn').onclick=()=>{lastRead=0;view(true);draw()};
 $('liveBtn').onclick=()=>view(false);
 $('resolution').onchange=()=>{point=null;drawHour()};
 $('window').onchange=()=>select(selected<=maxDay()-period()?maxDay():selected);
 $('trend').onchange=drawDay;$('dayPick').onchange=()=>select(Number($('dayPick').value));
 $('prevD').onclick=()=>select(dayList()[dayList().indexOf(selected)-1]);
 $('nextD').onclick=()=>select(dayList()[dayList().indexOf(selected)+1]);
 $('prevQ').onclick=()=>{point--;drawHour()};$('nextQ').onclick=()=>{point++;drawHour()};
 $('today').onclick=()=>select(maxDay());
 $('retry').addEventListener('click',()=>{lastRead=0});
 let redraw;
 window.addEventListener('resize',()=>{clearTimeout(redraw);redraw=setTimeout(()=>{if(enabled&&has('analysis'))draw()},100)});
 return {reset,update:()=>view(enabled)};
})();

refresh();
