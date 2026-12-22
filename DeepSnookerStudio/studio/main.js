import {loadHand} from './hand.js';
import {makeStage} from './scene.js';
const id=k=>document.getElementById(k);
function tipPoint(e,limit){
  const r=id('tip').getBoundingClientRect();
  let x=200-400*(e.clientX-r.left)/r.width,y=200-400*(e.clientY-r.top)/r.height;
  if(Math.abs(x)<3)x=0;if(Math.abs(y)<3)y=0;
  const scale=limit/Math.max(125,Math.hypot(x,y));
  return [x*scale,y*scale]
}
function contact(x,y,limit,hit){
  const g=id('tip').getContext('2d');
  g.save();g.clearRect(0,0,400,400);g.translate(200,200);
  const disc=(a,b,r,c,line=0)=>{
    g.beginPath();g.arc(a,b,r,0,Math.PI*2);g.lineWidth=line||1;g.strokeStyle=g.fillStyle=c;line?g.stroke():g.fill()
  };
  const grad=g.createRadialGradient(-38,-61,10,-24,-34,182);
  for(const [k,v] of [[0,'#fffef9'],[.49,window.RoomArt.color('cue')],[.8,'#cdcfc9'],[.94,'#949993'],[1,'#717773']])grad.addColorStop(k,v);
  g.shadowColor='#0009';g.shadowBlur=22;g.shadowOffsetY=9;disc(0,0,143,grad);g.shadowBlur=g.shadowOffsetY=0;
  disc(0,0,125,'#52594e99',1.6);g.setLineDash([4,6]);disc(0,0,62.5,'#323a3399',1.7);g.setLineDash([]);
  g.beginPath();g.moveTo(0,-143);g.lineTo(0,143);g.moveTo(-143,0);g.lineTo(143,0);
  for(let i=-3;i<=3;i++){g.moveTo(31.25*i,-5);g.lineTo(31.25*i,5);g.moveTo(-5,31.25*i);g.lineTo(5,31.25*i)}
  g.strokeStyle='#55584fa6';g.stroke();g.fillStyle='#b9bbba';g.font='24px "Microsoft YaHei"';g.textAlign='center';g.textBaseline='middle';
  for(const [s,u,v] of [['高',0,-174],['低',0,178],['左',-175,2],['右',175,2]])g.fillText(s,u,v);
  const a=-x*125/limit,b=-y*125/limit;
  disc(a,b,15,'#442816');disc(a,b,12,'#df813b');disc(a,b,4,'#fff5dc');
  CuePivot.mark(g,hit,125/limit);g.restore()
}
function script(path){
  return new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src=path;s.onload=resolve;s.onerror=()=>reject(Error(path));document.head.appendChild(s)
  })
}
try{
  const geometry=await fetch('/api/table');
  if(!geometry.ok)throw Error('球桌几何参数读取失败');
  window.RoomArt=Object.assign(makeStage(id('table'),await geometry.json(),await loadHand()),{contact,tipPoint,pockets:{LB:'左上袋',RB:'左下袋',LT:'右上袋',RT:'右下袋',LM:'上中袋',RM:'下中袋'}});
  await script('/client.js');
  await script('/desk.js');
  await script('/room.js');
  await script('/director.js');
}catch(e){
  console.error(e);id('problem').hidden=false;id('problemTitle').textContent='无法启动三维渲染';
  id('problemDetail').textContent='请使用支持 WebGL 2 的现代浏览器并启用硬件加速。'+e.message;
  id('retry').hidden=false;id('retry').onclick=()=>location.reload()
}
