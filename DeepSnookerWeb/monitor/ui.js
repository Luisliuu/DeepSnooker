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
function render(d){
  const c=d.counts;
  for(const key of ['used','cached','free'])text(key,d[key]);
  text('total','共 '+d.capacity+' 桌');
  text('load','使用率 '+Math.round(100*d.used/d.capacity)+'%');
  text('released',c.absent+c.idle);
  text('reasons','无操作 '+c.idle+' · 失联 '+c.absent);
  text('policy','无操作 '+d.inactive+' 秒或失联 '+d.absent+' 秒后腾桌。最后操作后暂存最多 '+Math.round(d.idle/60)+' 分钟，满桌时优先替换最早的暂存局。');
  const map=[],rows=[],bySlot=new Map(d.tables.map(t=>[t.slot,t]));
  for(let i=1;i<=d.capacity;i++){
    const t=bySlot.get(i);
    const group=!t?'free':t.busy?'busy':t.remaining<=30?'due':'playing';
    const tile=cell('span',two(i),group);
    tile.title=two(i)+' 号桌 · '+(!t?'可用':modes[t.mode]+' · '+t.shots+' 杆 · '+(t.busy?'处理中':span(t.remaining)+'后释放'));
    tile.setAttribute('aria-label',tile.title);
    map.push(tile);
    if(!t)continue;
    const row=document.createElement('tr');
    const values=[two(i),modes[t.mode],t.shots,span(t.quiet),span(t.seen),t.busy?'处理中':span(t.remaining)];
    values.forEach((value,j)=>{
      const td=cell('td',value,j===5&&group==='due'?'warn':'');
      if(j>=3)td.dataset.label=['上次操作','上次请求','预计释放'][j-3];
      row.append(td);
    });
    rows.push(row);
  }
  $('map').replaceChildren(...map);$('rows').replaceChildren(...rows);
  visible('table',!!rows.length);visible('empty',!rows.length);
  const practice=d.tables.filter(t=>t.mode==='practice').length;
  text('modes','练习 '+practice+' · 对战 '+(d.used-practice));
  $('history').replaceChildren(...d.events.map(evt=>{
    const li=document.createElement('li');
    li.append(cell('span',(evt.slot?two(evt.slot)+' 号桌 · ':'')+kind[evt.kind]),cell('time',at(d.updated-evt.ago)));
    return li;
  }));
  visible('none',!d.events.length);
  text('counts','本次运行累计开局 '+c.opened+' · 恢复 '+c.resumed+' · 满桌请求 '+c.full+' · 暂存到期 '+c.expired);
  text('uptime','已运行 '+span(d.uptime)+' · 按浏览器会话统计');
  text('status',at(d.updated)+' 更新');$('status').className='live';
  trends.update();
}
let timer,serial=0,polling=true,logged=false;
function conceal(){
  trends.reset();
  visible('report',false);
  for(const id of ['map','rows','history'])$(id).replaceChildren();
  for(const id of ['free','used','total','load','cached','released','reasons','counts','uptime','modes','policy'])text(id,'');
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
 function ingest(data){
   snap=data;days.clear();
   for(const [date,users,seconds,hits,denied,from,to] of data.days){
     days.set(date,{...first(),date,users,seconds,hits,denied,from,to,meanTime:users?seconds/users:null,slots:[]});
   }
   for(const [d,q,n,sum,peak,stamp] of data.slots){
     const item=days.get(d);
     if(item){item.slots.push([q,n,sum,peak,stamp]);accumulate(item,n,sum,peak,stamp)}
   }
   dates=Array.from(days.keys()).sort((a,b)=>a-b);
   if(focusDay||!days.has(selected))selected=maxDay();
   if(!days.has(selected))selected=dates[dates.length-1];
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
     visible('analysis',true);ingest(r.data);
   }catch{
     if(id!==requestID)return;
     status(snap?'统计更新中断，以下为 '+at(snap.at)+' 的历史快照。':'暂未收到统计数据。采集启动后自动更新。',true);
   }
 }
 function reset(){
   requestID++;snap=null;days.clear();dates=[];lastRead=0;
   visible('analysis',false);visible('archive',false);visible('views',false);
   for(const key of ['dayPick','daily','byHour','byDay'])$(key).replaceChildren();
   for(const key of ['average','mean','hits','people','hours','denied','peak','when','point','dayInfo','coverage'])text(key,'');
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
   const item=days.get(selected),size=step();
   const slots=Array.from({length:96/size},first);
   for(const [q,n,sum,p,t] of item.slots)accumulate(slots[Math.floor(q/size)],n,sum,p,t);
   if(point==null)point=Math.floor(hourOf(item.max?item.when:item.to)/size);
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
   const fmt=metric==='meanTime'?n=>String(+n.toFixed(1)):String;
   const vals=seq.map(d=>{
     const v=days.get(d);if(!v||!v.count)return null;
     if(metric==='meanTime')return v.meanTime==null?null:{y:v.meanTime/60};
     return {y:metric==='high'?v.max:v.users};
   });
   chart('byDay',vals,seq.map(short),seq.indexOf(selected),i=>select(seq[i]),fmt);
   const u=days.get(selected),index=dayList().indexOf(selected);
   text('compare',(metric==='meanTime'?'单位为分钟':'单位为人')+' · 点击柱形切换日期');
   text('dayInfo',short(selected)+' · '+u.users+' 人 · 人均 '+duration(u.meanTime));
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
