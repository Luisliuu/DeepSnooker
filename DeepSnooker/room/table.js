'use strict';
const RoomArt = (() => {
  const {W,L,B,R,AW,AH,at,color,circle,stroke,gradient,build,sphere,cue}=SnookerBoard;
  const {positions}=SnookerClient;
  const canvas=document.getElementById('table'), tip=document.getElementById('tip');
  const c=canvas.getContext('2d'), u=tip.getContext('2d');
  let surface=null;
  const coords=(e)=>{
    const rect=canvas.getBoundingClientRect();
    return [(B+W-(e.clientY-rect.top)*AH/rect.height)/1000,((e.clientX-rect.left)*AW/rect.width-B)/1000];
  };
  function path(data,until,guide){
    const first=data.events.find(e=>e.kind==='contact');
    const endAt=key=>data.events.find(e=>(e.kind==='pot'||e.kind==='out')&&e.ball===key)?.ms??Infinity;
    for(const [k,pts] of Object.entries(data.paths)){
      if(guide&&k!=='cue'&&!first?.balls.includes(k))continue;
      c.beginPath();const stop=Math.min(endAt(k),until);
      for(let i=0;i<data.ticks.length&&data.ticks[i]<=stop;i++){
        const [x,y]=at(pts[i]);
        if(i===0)c.moveTo(x,y);else c.lineTo(x,y)
      }
      c.setLineDash(guide?[18,16]:[]);c.strokeStyle=k==='cue'?(guide?'#f3fff9cc':'#d2fff98c'):(guide?'#ffe2a4e6':'#fdd08780');
      c.lineWidth=guide?4.3:3.5;c.stroke();c.setLineDash([]);
      if(guide&&endAt(k)===Infinity)circle(c,...at(pts[pts.length-1]),R,'#e7fff690',3);
    }
    const f=data.flight;
    if(f?.peak_mm>=8){
      const stop=Math.min(until,f.end_ms);
      c.beginPath();c.moveTo(...at(data.start.cue));
      for(let i=1;data.ticks[i]<=stop;i++)c.lineTo(...at(data.paths.cue[i]));
      const point=positions(data,stop).cue;
      if(point)c.lineTo(...at(point));
      c.lineWidth=6;c.strokeStyle='#ffd180';c.stroke();
      if(point&&f.landing_ms!=null&&until>=f.landing_ms)circle(c,...at(point),17,'#ffd180',5)
    }
    if(guide&&first){
      const hit=data.paths.cue[data.ticks.indexOf(first.ms)];
      circle(c,...at(hit),R,'#ffffff55');circle(c,...at(hit),R,'#fffffff0',3)
    }
  }
  const flight=document.getElementById('flight'), graph=flight.getContext('2d');
  let plotted=null;
  function profile(data,ms){
    const f=data?.flight;
    flight.hidden=!f||f.peak_mm<8||ms>f.end_ms+450;
    if(flight.hidden)return;
    // Keep the graph away from the takeoff point. Its axes are time and
    // actual ball-bottom height. Preserve a common vertical scale for balls.
    if(plotted!==data){
      const [x,y]=at(data.start.cue);
      flight.classList.toggle('left',x>AW/2);
      flight.classList.toggle('top',y>AH/2);
      plotted=data
    }
    const g=graph, end=f.end_ms, t=ms==null?f.peak_ms:Math.min(end,ms);
    const scale=112/(f.peak_mm+2*R),r=R*scale,base=165-r;
    const X=time=>32+536*time/end;
    const Y=height=>base-scale*Math.max(0,height);
    const samples=data.paths.cue;
    g.clearRect(0,0,600,188);
    g.font='500 25px system-ui';g.fillStyle='#fcf8eb';g.textAlign='left';
    g.fillText('最高离台  '+f.peak_mm.toFixed(1)+' mm',22,35);
    g.textAlign='right';g.fillStyle='#e6c690';
    g.fillText(Math.round(end)+' ms  '+(f.landing_ms!=null?'落台':data.off_table.includes('cue')&&data.events[0]?.kind==='out'?'飞出':'触碰'),578,35);
    stroke(g,20,166,580,166,'#97bcb5',2);
    for(const e of f.over)sphere(g,X(e.time_ms),base,r,color(e.ball),false);
    g.beginPath();g.moveTo(32,base);
    for(let i=1;data.ticks[i]<end;i++)g.lineTo(X(data.ticks[i]),Y(samples[i][2]*1000));
    g.lineTo(X(end),Y(f.end_height_mm));
    g.strokeStyle='#f5d191';g.lineWidth=3;g.stroke();
    const h=ms==null?f.peak_mm:t>=end?f.end_height_mm:1000*(positions(data,t).cue?.[2]||0);
    sphere(g,X(t),Y(h),r,color('cue'),false)
  }
  function paint({balls,shot,pivot,preview,playing,time,ghost,pull,hideCue,highlight,obstruction,guide,inHand}){
    const angle=shot.azimuth_deg;
    const dpr=Math.min(3,Math.max(2,window.devicePixelRatio));
    const w=Math.round(canvas.clientWidth*dpr),h=Math.round(w*AH/AW);
    if(!w)return;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    if(!surface)surface=build();
    c.setTransform(w/AW,0,0,h/AH,0,0);c.clearRect(0,0,AW,AH);c.drawImage(surface,0,0);
    if(inHand){
      c.save();c.beginPath();c.arc(B+737,AH/2,296.4,Math.PI/2,Math.PI*1.5);c.closePath();
      c.fillStyle='#f4df8629';c.fill();c.lineWidth=5;c.strokeStyle='#fff1b5';c.stroke();c.restore()
    }
    profile(playing||preview,playing?time:null);
    if(playing){path(playing,time,false);balls=positions(playing,time)}
    else if(preview)path(preview,Infinity,true);
    else if(!hideCue&&guide){
      const [x,y]=at(balls.cue),rad=angle*Math.PI/180;
      const dx=Math.sin(rad),dy=-Math.cos(rad);
      const t=Math.min(dx?((dx>0?AW-B:B)-x)/dx:Infinity,dy?((dy>0?AH-B:B)-y)/dy:Infinity);
      c.setLineDash([16,16]);stroke(c,x,y,x+dx*t,y+dy*t,'#ffffff80',3);c.setLineDash([])
    }
    const ordered=Object.entries(balls).sort((a,b)=>(a[1][2]||0)-(b[1][2]||0));
    for(const [,p] of ordered){
      if(p[2]>.001){
        const [x,y]=at(p),h=p[2]*1000;
        circle(c,x,y+5,R+Math.min(10,h*.1),'#082d2580')
      }
    }
    for(let [id,p] of ordered){
      if(id===ghost?.id)continue;
      const [x,y]=at(p);
      if(obstruction===id&&!playing)circle(c,x,y,R+9,'#ffbf68',4);
      if(highlight===id)circle(c,x,y,R+10,'#ffe5a0',4);
      const h=(p[2]||0)*1000;
      if(h>1){
        const lift=120*h/(150+h);
        sphere(c,x,y-lift,R*(1+lift/500),color(id),false)
      }else sphere(c,x,y,R*Math.min(1,1+h*.025),color(id))
    }
    if(!playing&&!hideCue)cue(c,balls.cue,angle,pull||0,shot,pivot);
    if(ghost){const [x,y]=at(ghost.p);sphere(c,x,y,R,color(ghost.id));circle(c,x,y,R+8,ghost.valid?'#98ffda':'#ff6057',5)}
  }
  // The crosshair is a magnified view of the selectable tip offsets.
  const tipR=140;
  function tipPoint(e,limit){
    const box=tip.getBoundingClientRect();
    const x=200-400*(e.clientX-box.left)/box.width,y=200-400*(e.clientY-box.top)/box.height;
    const side=Math.abs(x)<3?0:x,up=Math.abs(y)<3?0:y;
    const scale=limit/Math.max(tipR,Math.hypot(side,up));
    return [side*scale,up*scale];
  }
  function contact(left,up,limit,hit){
    u.clearRect(0,0,400,400);u.save();u.translate(200,200);
    u.shadowColor='#40362426';u.shadowBlur=12;u.shadowOffsetY=7;
    circle(u,0,0,151,'#fdfcf8');
    u.shadowBlur=u.shadowOffsetY=0;
    circle(u,0,0,151,gradient(u.createRadialGradient(-54,-67,10,-12,-20,176),
      ['#ffffff','#fdfcf9','#f8f6f0','#e5e1d7','#c9c5b9']));
    circle(u,0,0,151,'#bcb8ac',1.5);
    circle(u,0,0,tipR,'#746d606e',1.5);
    u.setLineDash([4,6]);circle(u,0,0,tipR/2,'#80796e7d',1.7);u.setLineDash([]);
    stroke(u,0,-tipR,0,tipR,'#7872679c',1.5);
    stroke(u,-tipR,0,tipR,0,'#7872679c',1.5);
    for(let dir of [-1,1])for(let i=1;i<=3;i++){
      const d=dir*tipR*i/4;
      stroke(u,d,-5,d,5,'#68645b',1.6);stroke(u,-5,d,5,d,'#68645b',1.6)
    }
    u.textAlign='center';u.textBaseline='middle';u.fillStyle='#615e56';u.font='25px "Microsoft YaHei UI",sans-serif';
    for(const [t,x,y] of [['高',0,-181],['低',0,182],['左',-182,0],['右',182,0]])u.fillText(t,x,y);
    const x=-left*tipR/limit,y=-up*tipR/limit;
    circle(u,x,y,16,'#fff');circle(u,x,y,13,'#972d25');circle(u,x,y,4,'#fff');
    CuePivot.mark(u,hit,tipR/limit);
    u.restore()
  }
  return {coords,paint,contact,tipPoint,color,canvasReady:!!(c&&u)};
})();
