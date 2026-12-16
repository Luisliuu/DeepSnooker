'use strict';
const RoomArt = (() => {
  const W=1778,L=3569,B=130,R=26.19375,AW=L+B*2,AH=W+B*2,TAU=2*Math.PI;
  const colors={cue:'#fff9e3',red:'#f12032',yellow:'#ffcf18',brown:'#a65e36',
    blue:'#1475f5',pink:'#ff93ac',black:'#202432',green:'#099557'};
  const color=id=>colors[id?.startsWith('red')?'red':id];
  const canvas=document.getElementById('table'), tip=document.getElementById('tip');
  const c=canvas.getContext('2d'), u=tip.getContext('2d');
  let surface=null;
  const at=p=>[B+p[1]*1000,B+W-p[0]*1000];
  const coords=(e)=>{
    const rect=canvas.getBoundingClientRect();
    return [(B+W-(e.clientY-rect.top)*AH/rect.height)/1000,((e.clientX-rect.left)*AW/rect.width-B)/1000];
  };
  function circle(ctx,x,y,r,col,line=0){
    ctx.beginPath();ctx.arc(x,y,r,0,TAU);
    if(line){ctx.strokeStyle=col;ctx.lineWidth=line;ctx.stroke()}
    else{ctx.fillStyle=col;ctx.fill()}
  }
  function rounded(ctx,x,y,w,h,r){
    ctx.beginPath();
    if(typeof ctx.roundRect==='function'){ctx.roundRect(x,y,w,h,r);return}
    // All table and cue parts use positive dimensions and a uniform radius.
    r=Math.min(r,w/2,h/2);
    ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()
  }
  function rect(ctx,x,y,w,h,r,col){
    rounded(ctx,x,y,w,h,r);ctx.fillStyle=col;ctx.fill()
  }
  function stroke(ctx,x,y,a,b,col,w){
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.strokeStyle=col;ctx.lineWidth=w;ctx.stroke();
  }
  function gradient(g,colors){colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));return g}
  function build(){
    const buf=document.createElement('canvas');
    buf.width=AW;buf.height=AH;
    const g=buf.getContext('2d');
    rect(g,0,0,AW,AH,144,'#100c0a');
    rect(g,4,4,AW-8,AH-10,138,'#875438');
    rect(g,9,9,AW-18,AH-24,133,gradient(g.createLinearGradient(0,0,0,AH),['#45261d','#6a3f29','#42241c']));
    g.save();rounded(g,10,10,AW-20,AH-26,132);g.clip();
    let seed=59;
    const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    // Fine grain runs along the four rails.
    for(let i=0;i<2800;i++){
      const side=i%4, a=rand()*AW,v=rand()*100,d=rand()*600;
      g.save();g.translate(side<2?0:side===2?0:AW,side===1?AH:0);
      if(side===1)g.scale(1,-1);
      if(side>=2)g.rotate((side===2?1:-1)*Math.PI/2);
      if(side===2)g.scale(1,-1);
      if(side===3)g.scale(-1,-1);
      stroke(g,a,v,a+d,v+rand()*3-1.5,i%3?'#12090733':'#f5aa6424',1+rand()*3);
      g.restore()
    }
    g.restore();
    rect(g,26,25,AW-52,AH-56,108,'#c6925655');
    rect(g,30,29,AW-60,AH-64,104,gradient(g.createLinearGradient(0,0,0,AH),['#643822','#361d18','#4d2a20']));
    rect(g,69,69,AW-138,AH-138,92,'#16130f');
    const felt=gradient(g.createRadialGradient(AW*.48,AH*.42,50,AW*.48,AH*.45,AW*.58),
      ['#247852','#206f4a','#1b6845','#134f37']);
    rect(g,81,81,AW-162,AH-162,72,felt);
    // Pixel readback is optional. The felt gradient already covers the table.
    try{
      const pixels=g.getImageData(85,85,AW-170,AH-170), data=pixels.data;
      for(let i=0;i<data.length;i+=4){
        const t=(rand()+rand()-1)*15;
        data[i]+=t;data[i+1]+=t;data[i+2]+=t
      }
      g.putImageData(pixels,85,85);
    }catch(error){
      console.warn('浏览器限制画布像素读取，已跳过台呢纹理。',error)
    }
    function rail(x,y,rot,length,a,b){
      g.save();g.translate(x,y);g.rotate(rot);
      g.beginPath();g.moveTo(a-38,-48);g.quadraticCurveTo(a-24,-2,a+17,0);
      g.lineTo(length-b-17,0);g.quadraticCurveTo(length-b+24,-2,length-b+38,-48);g.closePath();
      g.shadowBlur=20;g.shadowColor='#001912cf';g.shadowOffsetY=7;
      g.fillStyle=gradient(g.createLinearGradient(0,-49,0,3),['#164530','#37815c','#26744e','#226843','#113e2b']);
      g.fill();g.shadowBlur=g.shadowOffsetY=0;
      stroke(g,a-22,-42,length-b+22,-42,'#56bf8747',3);
      g.restore()
    }
    for(let i=0;i<2;i++){
      rail(B+i*L/2,B,0,L/2,i?87:97,i?97:87);
      rail(AW-B-i*L/2,AH-B,Math.PI,L/2,i?87:97,i?97:87)
    }
    rail(B,AH-B,-Math.PI/2,W,97,97);rail(AW-B,B,Math.PI/2,W,97,97);
    function hole(x,y,middle){
      const r=middle?65:68;
      circle(g,x,y,r+4,'#1c1613');
      circle(g,x,y,r+1,gradient(g.createLinearGradient(x-r,y-r,x+r,y+r),['#74533e','#190f0c','#98674a']));
      circle(g,x,y,r-6,gradient(g.createRadialGradient(x,y-12,0,x,y,r),['#020608','#030807','#0d1513','#222824']));
      g.beginPath();g.arc(x,y,r-11,Math.PI*.25,Math.PI*.8);g.strokeStyle='#73523a80';g.lineWidth=3;g.stroke();
    }
    for(let flipped of [false,true]){
      g.save();
      if(flipped){g.translate(0,AH);g.scale(1,-1)}
      let brass=gradient(g.createLinearGradient(AW/2-98,0,AW/2+98,0),
        ['#674933','#ad8c5b','#d4b583','#91704a','#61452e']);
      rect(g,AW/2-99,3,198,73,12,brass);hole(AW/2,65,true);
      for(let right of [false,true]){
        g.save();
        if(right){g.translate(AW,0);g.scale(-1,1)}
        g.beginPath();g.moveTo(4,197);g.lineTo(4,139);g.arcTo(4,4,140,4,134);g.lineTo(197,4);
        g.lineTo(197,76);g.lineTo(162,80);g.quadraticCurveTo(104,90,77,152);g.lineTo(77,197);g.closePath();
        g.fillStyle=gradient(g.createLinearGradient(12,9,145,149),['#70533a','#c19d68','#dbbf8a','#95704a','#583d28']);g.fill();
        for(let p of [[40,173],[173,40]])circle(g,...p,5,'#654321');
        hole(107,107,false);g.restore()
      }
      g.restore()
    }
    // The baulk line, D and six spots are drawn in the same metre coordinate system.
    const bx=B+737;
    stroke(g,bx,B+2,bx,AH-B-2,'#daefe880',2.9);
    g.beginPath();g.arc(bx,AH/2,296.4,Math.PI/2,Math.PI*1.5);g.stroke();
    for(let p of [[bx,AH/2+296],[bx,AH/2-296],[bx,AH/2],[AW/2,AH/2],[B+.75*L,AH/2],[B+L-324,AH/2]])
      circle(g,...p,5,'#d5f3dfad');
    return buf
  }
  function sphere(ctx,x,y,r,col,shadow=true){
    if(r<.1)return;
    ctx.save();
    if(shadow){
      const scale=typeof ctx.getTransform==='function'?ctx.getTransform().a:1;
      ctx.shadowColor='#0108059c';ctx.shadowBlur=r*.45*scale;ctx.shadowOffsetY=r*.36*scale;
      circle(ctx,x,y,r,'#0a120b');ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    }
    circle(ctx,x,y,r,col);
    circle(ctx,x,y,r,gradient(ctx.createRadialGradient(x-.32*r,y-.45*r,r*.04,x,y,r),
      ['#ffffff80','#ffffff14','#ffffff00','#00000022','#0000007f']));
    ctx.beginPath();ctx.ellipse(x-.3*r,y-.46*r,.18*r,.109*r,-.5,0,TAU);
    ctx.fillStyle='#fffffff0';ctx.fill();
    circle(ctx,x+.26*r,y-.49*r,.065*r,'#ffffff99');
    ctx.restore()
  }
  function cue(p,angle,pull,shot){
    const [x,y]=at(p);
    c.save();c.translate(x,y);c.rotate((angle-90)*Math.PI/180);
    const left=shot.left_mm,up=shot.up_mm;
    const e=shot.elevation_deg*Math.PI/180;
    const contact=Math.sqrt(R*R-left*left-up*up);
    c.translate(up*Math.sin(e)-(contact+14+pull)*Math.cos(e),-left);
    c.scale(Math.cos(e),1);
    c.shadowBlur=9;c.shadowColor='#021b1680';c.shadowOffsetY=6;
    c.beginPath();c.moveTo(0,-5.2);c.lineTo(-1038,-13);c.lineTo(-1384,-15);c.lineTo(-1450,-15);c.lineTo(-1450,15);c.lineTo(-1384,15);c.lineTo(-1038,13);c.lineTo(0,5.2);c.closePath();
    c.fillStyle=gradient(c.createLinearGradient(0,-12,0,12),['#785332','#e6be81','#ffe4af','#b78850','#80572e']);c.fill();
    c.shadowBlur=c.shadowOffsetY=0;
    c.beginPath();c.moveTo(-610,0);c.lineTo(-955,-12.5);c.lineTo(-1450,-15);c.lineTo(-1450,15);c.lineTo(-955,12.5);c.closePath();
    c.fillStyle=gradient(c.createLinearGradient(0,-16,0,16),['#0d1015','#46474b','#141820','#080b0c']);c.fill();
    for(let i of [-995,-970,-1280])rect(c,i,-13,6,26,1,'#cba46b');
    rect(c,-32,-6.5,27,13,1,'#fff4ca');rect(c,-6,-6.6,7,13.2,2,'#6497a4');
    c.restore()
  }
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
  function positions(data,ms){
    let lo=0,hi=data.ticks.length-1;
    while(hi-lo>1){let m=(hi+lo)>>1;if(data.ticks[m]<=ms)lo=m;else hi=m}
    const f=Math.min(1,Math.max(0,(ms-data.ticks[lo])/(data.ticks[hi]-data.ticks[lo]||1)));
    let result={...data.start};
    for(const [k,a] of Object.entries(data.paths))result[k]=a[lo].map((v,j)=>v+(a[hi][j]-v)*f);
    for(const e of data.events)if((e.kind==='pot'||e.kind==='out')&&e.ms<=ms)delete result[e.ball];
    return result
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
    sphere(g,X(t),Y(h),r,colors.cue,false)
  }
  function paint({balls,shot,preview,playing,time,ghost,pull,hideCue,highlight,obstruction,guide,inHand}){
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
    if(!playing&&!hideCue)cue(balls.cue,angle,pull||0,shot);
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
  function contact(left,up,limit){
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
    u.restore()
  }
  return {coords,paint,contact,tipPoint,color,canvasReady:!!(c&&u)};
})();
