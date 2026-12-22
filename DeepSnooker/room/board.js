'use strict';
// Millimetres in the local drawing plane. Both overhead views share the same
// cloth, cushion mouths, spots, ball radius and cue geometry.
const SnookerBoard = (() => {
  const W=1778,L=3569,B=130,R=26.19375,AW=L+B*2,AH=W+B*2,TAU=2*Math.PI;
  const colors={cue:'#fff9e3',red:'#f12032',yellow:'#ffcf18',brown:'#a65e36',
    blue:'#1475f5',pink:'#ff93ac',black:'#202432',green:'#099557'};
  const color=id=>colors[id?.startsWith('red')?'red':id];
  const at=p=>[B+p[1]*1000,B+W-p[0]*1000];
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
  function build(scale=1,baize='classic'){
    const buf=document.createElement('canvas');
    buf.width=Math.round(AW*scale);buf.height=Math.round(AH*scale);
    const g=buf.getContext('2d');
    if(scale!==1)g.scale(buf.width/AW,buf.height/AH);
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
    const classic=baize==='classic'||baize==='tournament'||baize==='emerald';
    const heritage=baize==='pine'||baize==='meadow';
    const [pigment,cushion]=({
      classic:[['#0b841e','#087919','#056113','#043c0b'],['#06320a','#218827','#147520','#0b5116','#032609']],
      tournament:[['#009f5e','#009357','#007542','#004228'],['#00291c','#009a59','#047a42','#005328','#001e0e']],
      emerald:[['#0c820e','#0a7d0c','#076c0c','#054707'],['#083407','#218720','#157412','#0b550c','#032808']],
      vivid:[['#11981d','#10921e','#0e821c','#086417'],['#074614','#23a632','#158324','#09621a','#033e11']],
      pine:[['#218451','#1c7b4b','#166c42','#105736'],['#174831','#378354','#25714a','#215f3c','#103f29']],
      meadow:[['#298445','#267d40','#1e6e3a','#12522f'],['#17422b','#418853','#297746','#20653c','#113922']],
      brushed:[['#168d3b','#148338','#107532','#0a5729'],['#17422b','#418853','#297746','#20653c','#113922']],
      teal:[['#256f7d','#226574','#1a5868','#164852'],['#123540','#327385','#255d71','#184d5d','#103540']]
    })[baize];
    const felt=gradient(g.createRadialGradient(AW/2,AH/2,50,AW/2,AH/2,AW*.57),pigment);
    rect(g,81,81,AW-162,AH-162,72,felt);
    // Same spacing as the three pairs of diffusers in the player's view.
    g.save();rounded(g,81,81,AW-162,AH-162,72);g.clip();
    for(const x of [AW/2-1050,AW/2,AW/2+1050]){
      const light=g.createRadialGradient(x,AH/2,20,x,AH/2,1040);
      light.addColorStop(0,classic?'#b8ed940b':'#f6f9dd0e');light.addColorStop(1,'#e4f6eb00');
      g.fillStyle=light;g.fillRect(0,0,AW,AH);
    }
    if(classic){
      // Overlap the two cushion shadows at the corners, as on the 3D bed.
      for(const [x,y] of [[AW,0],[0,AH]]){
        const edge=g.createLinearGradient(0,0,x,y);
        const extent=x+y;
        for(const [mm,alpha] of [[110,'59'],[155,'2b'],[290,'00']]){
          edge.addColorStop(mm/extent,'#021503'+alpha);
          edge.addColorStop(1-mm/extent,'#021503'+alpha);
        }
        g.fillStyle=edge;g.fillRect(0,0,AW,AH)
      }
    }
    g.restore();
    // Pixel readback is optional. The felt gradient already covers the table.
    try{
      const inset=Math.ceil(85*scale);
      const pixels=g.getImageData(inset,inset,buf.width-inset*2,buf.height-inset*2), data=pixels.data;
      // Correlated fibres lie along the length of the table. Use a
      // fixed sequence and a lower contrast at small render scales.
      const contrast=(classic?7:baize==='brushed'?10:baize==='meadow'?11:heritage?8:8.6)*Math.sqrt(scale);
      const red=classic ? .32 : 1,blue=baize==='tournament' ? .68 : baize==='emerald' ? .23 : classic ? .31 : 1;
      let tuft=0;
      for(let i=0;i<data.length;i+=4){
        const grain=rand()+rand()-1;
        tuft=heritage?tuft*.82+grain*.18:tuft*.67+grain*.33;
        const t=(grain+(heritage?1.65:.86)*tuft)*contrast;
        // Most of the return comes from the dyed wool, even at bright tips.
        data[i]+=t*red;data[i+1]+=t;data[i+2]+=t*blue
      }
      g.putImageData(pixels,inset,inset);
    }catch(error){
      console.warn('浏览器限制画布像素读取，已跳过台呢纹理。',error)
    }
    // A recessed half iron between two straight cap ends. The green
    // cheeks are drawn over the slate opening, not behind a round icon.
    const mouth=41;
    function middlePocket(){
      g.save();g.translate(AW/2,0);
      const cap=mouth+8;
      rect(g,-cap,5,2*cap,79,2,'#261814');
      g.beginPath();g.moveTo(-mouth,41);g.lineTo(-mouth,84);
      g.lineTo(-51,102);g.quadraticCurveTo(0,151,51,102);
      g.lineTo(mouth,84);g.lineTo(mouth,41);g.closePath();
      g.fillStyle=gradient(g.createRadialGradient(0,71,4,0,71,63),['#030403','#0c100f','#181d16']);
      g.fill();g.save();g.clip();
      for(let i=-8;i<=8;i++)for(const sign of [-1,1]){
        stroke(g,i*14,28,i*14+sign*41,128,'#c4b69d38',1.45)
      }
      g.restore();
      g.beginPath();g.moveTo(-mouth,46);g.quadraticCurveTo(0,1,mouth,46);
      g.lineTo(mouth,67);g.quadraticCurveTo(0,21,-mouth,67);g.closePath();
      g.fillStyle=gradient(g.createLinearGradient(0,25,0,61),['#945f3d','#40291d','#100f0b']);g.fill();
      g.beginPath();g.moveTo(-cap,5);g.quadraticCurveTo(0,-1,cap,5);
      g.lineTo(cap,40);g.lineTo(mouth,46);g.quadraticCurveTo(0,1,-mouth,46);g.lineTo(-cap,40);g.closePath();
      g.fillStyle=gradient(g.createLinearGradient(-mouth,0,mouth,0),['#945c3b','#d4aa76','#ebc593','#d9ad7e','#8c593b']);
      g.fill();g.lineWidth=2;g.strokeStyle='#2a1714a6';g.stroke();
      for(let j=-7;j<=7;j++){
        const x=j*5;
        stroke(g,x-1.6,20+.013*(x-1.6)**2,x+1.6,20+.013*(x+1.6)**2,'#fff2ceaf',1.35)
      }
      g.restore()
    }
    middlePocket();
    g.save();g.translate(0,AH);g.scale(1,-1);middlePocket();g.restore();
    function rail(x,y,rot,length,startMiddle=false,endMiddle=false){
      g.save();g.translate(x,y);g.rotate(rot);
      g.beginPath();
      if(startMiddle){
        g.moveTo(mouth,-48);g.lineTo(mouth,-44);g.bezierCurveTo(53,-10,86,0,129,0)
      }else{g.moveTo(59,-48);g.quadraticCurveTo(73,-2,114,0)}
      if(endMiddle){
        g.lineTo(length-129,0);g.bezierCurveTo(length-86,0,length-53,-10,length-mouth,-44);
        g.lineTo(length-mouth,-48)
      }else{g.lineTo(length-114,0);g.quadraticCurveTo(length-73,-2,length-59,-48)}
      g.closePath();
      // Keep the rail footprint tied to the cushion even on rotated
      // rails. Canvas shadow offsets otherwise stay in screen pixels.
      g.shadowBlur=22*scale;g.shadowColor='#001912bc';
      g.shadowOffsetX=-Math.sin(rot)*6*scale;g.shadowOffsetY=Math.cos(rot)*6*scale;
      g.fillStyle=gradient(g.createLinearGradient(0,-49,0,3),cushion);
      g.fill();g.shadowBlur=g.shadowOffsetX=g.shadowOffsetY=0;
      stroke(g,startMiddle?46:75,-42,length-(endMiddle?46:75),-42,classic?'#86c76a45':'#56bf8747',3);
      g.restore()
    }
    for(let i=0;i<2;i++){
      rail(B+i*L/2,B,0,L/2,i===1,i===0);
      rail(AW-B-i*L/2,AH-B,Math.PI,L/2,i===1,i===0)
    }
    rail(B,AH-B,-Math.PI/2,W);rail(AW-B,B,Math.PI/2,W);
    function hole(x,y){
      const r=68;
      circle(g,x,y,r+4,'#1c1613');
      circle(g,x,y,r+1,gradient(g.createLinearGradient(x-r,y-r,x+r,y+r),['#74533e','#190f0c','#98674a']));
      circle(g,x,y,r-6,gradient(g.createRadialGradient(x,y-12,0,x,y,r),['#020608','#030807','#0d1513','#222824']));
      g.beginPath();g.arc(x,y,r-11,Math.PI*.25,Math.PI*.8);g.strokeStyle='#73523a80';g.lineWidth=3;g.stroke();
    }
    for(let flipped of [false,true]){
      g.save();
      if(flipped){g.translate(0,AH);g.scale(1,-1)}
      for(let right of [false,true]){
        g.save();
        if(right){g.translate(AW,0);g.scale(-1,1)}
        g.beginPath();g.moveTo(4,197);g.lineTo(4,139);g.arcTo(4,4,140,4,134);g.lineTo(197,4);
        g.lineTo(197,76);g.lineTo(162,80);g.quadraticCurveTo(104,90,77,152);g.lineTo(77,197);g.closePath();
        g.fillStyle=gradient(g.createLinearGradient(12,9,145,149),['#70533a','#c19d68','#dbbf8a','#95704a','#583d28']);g.fill();
        for(let p of [[40,173],[173,40]])circle(g,...p,5,'#654321');
        hole(107,107);g.restore()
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
  function bedShadow(ctx,x,y,r,height=0){
    if(r<.1||height< -4||height>=240)return;
    const h=Math.max(height,0),flight=Math.min(1,h/45);
    const shift=(26+h)*(.22+.30*flight*flight*(3-2*flight))/Math.max(820,1310-h);
    // Match the 3D panel shadow. Only the cast component moves towards
    // the rails. Keep the dark contact patch under the ball itself.
    ctx.save();
    ctx.translate(x+(x-AW/2)*shift,y+(y-AH/2)*shift);
    ctx.scale(1.14,1);
    const spread=r*1.63+h*.70;
    ctx.globalAlpha*=Math.min(1,(240-h)/130)/(1+h*.019);
    const fade=ctx.createRadialGradient(0,0,0,0,0,spread);
    fade.addColorStop(0,'#010504e0');fade.addColorStop(.62,'#01060550');
    fade.addColorStop(.82,'#020a0819');fade.addColorStop(1,'#01070600');
    circle(ctx,0,0,spread,fade);
    ctx.restore();
    if(h>45)return;
    ctx.save();
    ctx.globalAlpha*=(1-flight)/(1+h*.218);
    const radius=r*1.38;
    const core=ctx.createRadialGradient(x,y,0,x,y,radius);
    core.addColorStop(0,'#010302fc');core.addColorStop(.56,'#010302e6');
    core.addColorStop(.72,'#010302c3');core.addColorStop(.86,'#0103023b');core.addColorStop(1,'#01030200');
    circle(ctx,x,y,radius,core);
    ctx.restore();
  }
  function sphere(ctx,x,y,r,col,shadow=true){
    if(r<.1)return;
    ctx.save();
    if(shadow)bedShadow(ctx,x,y,r);
    circle(ctx,x,y,r,col);
    circle(ctx,x,y,r,gradient(ctx.createRadialGradient(x-.32*r,y-.45*r,r*.04,x,y,r),
      ['#ffffff80','#ffffff14','#ffffff00','#00000022','#0000007f']));
    ctx.beginPath();ctx.ellipse(x-.3*r,y-.46*r,.18*r,.109*r,-.5,0,TAU);
    ctx.fillStyle='#fffffff0';ctx.fill();
    circle(ctx,x+.26*r,y-.49*r,.065*r,'#ffffff99');
    ctx.restore()
  }
  function cue(c,p,angle,pull,shot,pivot){
    const [x,y]=at(p);
    c.save();c.translate(x,y);c.rotate((angle-90)*Math.PI/180);
    const left=shot.left_mm,up=shot.up_mm;
    const e=shot.elevation_deg*Math.PI/180;
    const crown=shot.tip_crown_mm||0;
    const contact=Math.sqrt((R+crown)**2-left*left-up*up)-crown;
    const gap=(contact+14+pull)*Math.cos(e)-up*Math.sin(e);
    // at() maps the physical left vector (-sin a, cos a) to canvas
    // (cos a, sin a), i.e. positive local Y after the rotation above.
    c.save();c.translate(-gap,left);
    c.scale(Math.cos(e),1);
    c.shadowBlur=9;c.shadowColor='#021b1680';c.shadowOffsetY=6;
    c.beginPath();c.moveTo(0,-5.2);c.lineTo(-1038,-13);c.lineTo(-1384,-15);c.lineTo(-1450,-15);c.lineTo(-1450,15);c.lineTo(-1384,15);c.lineTo(-1038,13);c.lineTo(0,5.2);c.closePath();
    c.fillStyle=gradient(c.createLinearGradient(0,-12,0,12),['#785332','#e6be81','#ffe4af','#b78850','#80572e']);c.fill();
    c.shadowBlur=c.shadowOffsetY=0;
    c.beginPath();c.moveTo(-610,0);c.lineTo(-955,-12.5);c.lineTo(-1450,-15);c.lineTo(-1450,15);c.lineTo(-955,12.5);c.closePath();
    c.fillStyle=gradient(c.createLinearGradient(0,-16,0,16),['#0d1015','#46474b','#141820','#080b0c']);c.fill();
    for(let i of [-995,-970,-1280])rect(c,i,-13,6,26,1,'#cba46b');
    rect(c,-32,-6.5,27,13,1,'#fff4ca');rect(c,-6,-6.6,7,13.2,2,'#6497a4');
    c.restore();
    if(pivot&&pivot.fixedSpan>=gap&&pivot.fixedSpan<=gap+1450*Math.cos(e)){
      circle(c,-pivot.fixedSpan,left,18,'#142621cc',8);
      circle(c,-pivot.fixedSpan,left,18,'#ffe39c',4)
    }
    c.restore()
  }
  return {W,L,B,R,AW,AH,at,color,circle,stroke,gradient,build,bedShadow,sphere,cue};
})();
