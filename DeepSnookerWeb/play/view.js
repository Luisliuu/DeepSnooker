import {guide,clamp} from './stroke.js';
import {spread} from './guides.js';

const overviewCloth={classic:'#095316',tournament:'#00673d',emerald:'#084707',vivid:'#086417',
  pine:'#105736',meadow:'#12522f',brushed:'#19553d',teal:'#164852'};

// Fit the same rails in the WebGL overhead camera, editor and 2D fallback.
// Scale is in CSS pixels per millimetre, independent of render resolution.
export function tableFit(width,height){
  const {AW,AH}=SnookerBoard,vertical=height>width;
  const margin=Math.max(6,Math.min(width,height)*.025);
  const scale=Math.min((width-margin*2)/(vertical?AH:AW),(height-margin*2)/(vertical?AW:AH));
  return {vertical,scale:width<24||height<24?0:scale};
}

export function tableView(canvas,bed,loupe,table,prefs={}){
  const {AW,AH,B,R,at,build,circle,bedShadow,sphere,cue}=SnookerBoard;
  const color=id=>id==='cue'&&prefs.cueColour?prefs.cueColour:SnookerBoard.color(id);
  const ctx=canvas.getContext('2d');
  let vertical=false,ratio=1,scale=1,surface=null,baize,layoutWidth,layoutHeight;

  function resize(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    layoutWidth=width;layoutHeight=height;
    // Dialog opening/closing and rotation can transiently report a 1px
    // box. Do not build a negative table scale or use the stale projection.
    ({vertical,scale}=tableFit(width,height));
    if(!scale)return;
    ratio=clamp(window.devicePixelRatio||1,1.5,3);
    const px=scale*ratio;
    if(!surface||baize!==prefs.baize||surface.width<Math.min(AW,px*AW)*.85){
      baize=prefs.baize;
      surface=build(clamp(px*1.15,.38,1),baize);
    }
    for(const layer of [bed,canvas]){
      layer.width=Math.round(width*ratio);layer.height=Math.round(height*ratio);
      const g=layer.getContext('2d');
      g.translate(layer.width/2,layer.height/2);
      if(vertical)g.rotate(-Math.PI/2);
      // SnookerBoard.at puts +x at the top. Looking down on the 3D bed,
      // +x runs down in landscape and right after the portrait rotation.
      g.scale(px,-px);
      g.translate(-AW/2,-AH/2);
    }
    const g=bed.getContext('2d');
    g.imageSmoothingQuality='high';
    g.drawImage(surface,0,0,AW,AH);
  }

  function point(e,balls,snap=true){
    if(!scale)return null;
    const box=canvas.getBoundingClientRect();
    if(!box.width||!box.height)return null;
    const {x:px,y:py}=ctx.getTransform().inverse().transformPoint({
      x:(e.clientX-box.left)*canvas.width/box.width,
      y:(e.clientY-box.top)*canvas.height/box.height
    });
    if(px<0||py<0||px>AW||py>AH)return null;
    const p=[(AH-B-py)/1000,(px-B)/1000];
    if(!snap)return p;
    // A direct tap on a small ball selects its centre. Empty cloth stays exact.
    let nearest=Math.max(R,Math.min(70,(e.pointerType==='mouse'?5:11)/scale));
    let result=p;
    for(const [id,pos] of Object.entries(balls)){
      if(id==='cue')continue;
      const [cx,cy]=at(pos),d=Math.hypot(cx-px,cy-py);
      if(d<nearest){result=pos;nearest=d}
    }
    return result;
  }
  function aiming(c,marks,unit){
    c.save();
    c.beginPath();c.rect(B,B,AW-2*B,AH-2*B);c.clip();
    c.lineJoin=c.lineCap='round';
    for(const {points,ink,width,alpha,fan} of marks.lines){
      const [x,y]=at(points[0]);
      c.beginPath();c.moveTo(x,y);
      if(fan){
        const [u,v]=at(points[1]),d=Math.hypot(u-x,v-y);
        const dx=(v-y)/d*fan*500,dy=(x-u)/d*fan*500;
        const fade=c.createLinearGradient(x,y,u,v);
        fade.addColorStop(0,ink);fade.addColorStop(1,ink+'18');
        c.lineTo(u+dx,v+dy);c.lineTo(u-dx,v-dy);
        c.globalAlpha=alpha;c.fillStyle=fade;c.fill();
      }else{
        for(let i=1;i<points.length;i++)c.lineTo(...at(points[i]));
        c.globalAlpha=alpha;c.lineWidth=Math.max(1.25/unit,width*1000);
        c.strokeStyle=ink;c.stroke();
      }
    }
    for(const {p,r,ink,alpha} of marks.rings){
      c.globalAlpha=alpha;
      circle(c,...at(p),r*1000,ink+'22');
      circle(c,...at(p),r*1000,ink,1.2/unit);
    }
    c.restore();
  }
  // A low eye line can hide the entire outgoing path behind the target.
  // Reuse the same simulation and cloth transform for a small plan view.
  function overview(map,marks,balls){
    const c=map.getContext('2d'),u=map.width/AW;
    c.setTransform(u,0,0,-u,0,u*AH);
    c.fillStyle='#071511';c.fillRect(0,0,AW,AH);
    c.fillStyle=overviewCloth[prefs.baize]||overviewCloth.classic;
    c.fillRect(B,B,AW-2*B,AH-2*B);
    c.fillStyle='#ffffff44';c.fillRect(B+737,B,9,AH-2*B);
    for(const x of [B,AW/2,AW-B])for(const y of [B,AH-B])circle(c,x,y,68,'#04100f');
    aiming(c,marks,Math.max(1,map.clientWidth)/AW);
    for(const [id,p] of Object.entries(balls))sphere(c,...at(p),R*1.12,color(id),false);
  }
  function magnify(balls,angle){
    // In WebGL overhead mode only the loupe needs the flat texture.
    if(layoutWidth!==canvas.clientWidth||layoutHeight!==canvas.clientHeight||baize!==prefs.baize)resize();
    if(!scale||!loupe)return;
    const g=guide(balls,angle,table);
    const center=g.hit?balls[g.hit].map((v,i)=>(v+g.contact[i])/2):g.contact;
    const [x,y]=at(center);
    const {x:cx}=ctx.getTransform().transformPoint({x,y});
    loupe.hidden=false;
    loupe.style.left=cx>canvas.width/2?'4%':'auto';
    loupe.style.right=cx>canvas.width/2?'auto':'4%';
    const lens=loupe.getContext('2d');
    // Render the same geometry at lens resolution. On small screens a
    // screenshot crop would enlarge a ball drawn in just a few pixels.
    const zoom=loupe.width/224;
    lens.resetTransform();
    lens.clearRect(0,0,loupe.width,loupe.height);
    lens.translate(loupe.width/2,loupe.height/2);
    if(vertical)lens.rotate(-Math.PI/2);
    lens.scale(zoom,-zoom);lens.translate(-x,-y);
    lens.drawImage(surface,0,0,AW,AH);
    aiming(lens,spread(balls,angle,table),loupe.clientWidth/280);
    for(const [id,p] of Object.entries(balls)){
      if(Math.hypot(p[0]-center[0],p[1]-center[1])<.17)sphere(lens,...at(p),R,color(id));
    }
    if(g.hit)circle(lens,x,y,2.8,'#ffde9c');
  }
  function draw({balls,shot,pivot,offset=0,showCue=false,showGuide=false,focus=null}){
    if(baize!==prefs.baize)resize();
    if(!scale)return;
    ctx.save();ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);ctx.restore();
    // Draw every shadow before any ball. In a tight rack the shadow
    // of the last ball must not paint over its neighbours.
    for(const p of Object.values(balls))bedShadow(ctx,...at(p),R,(p[2]||0)*1000);
    if(showGuide&&balls.cue)aiming(ctx,showGuide,scale);
    if(showCue&&balls.cue)cue(ctx,balls.cue,shot.azimuth_deg,offset,shot,pivot);
    for(const [id,p] of Object.entries(balls)){
      const [x,y]=at(p),h=(p[2]||0)*1000;
      if(focus===id)circle(ctx,x,y,R+4/scale,'#ffe49cca',1.2/scale);
      sphere(ctx,x,y,R*clamp(1+h/46,0,1.06),color(id),false);
    }
  }
  return {resize,point,draw,magnify,overview};
}
