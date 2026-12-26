import {guide,distance} from './stroke.js';

// Paths, widths and landing rings share the engine's metre coordinates.
// The short fans describe direction only, never spin or a predicted stop.
const ivory='#fffced',gold='#ffcf77',ice='#b3edff';
export function spread(balls,angle,table){
  const {contact,hit}=guide(balls,angle,table),rad=angle*Math.PI/180;
  const lines=[{points:[balls.cue,contact],ink:ivory,width:.003,alpha:.73}];
  const rings=[];
  const dx=Math.cos(rad),dy=Math.sin(rad);
  function fan(p,x,y,ink){
    const n=Math.hypot(x,y);
    if(n<.035)return;
    x/=n;y/=n;
    // Narrow the fan near the rails. The outer edges stay on the bed.
    const room=(gap,d)=>d>1e-6?gap/d:Infinity;
    const len=Math.min(.18+.31*n,room(p[0],-x+.11),room(table.width-p[0],x+.11),
      room(p[1],-y+.11),room(table.length-p[1],y+.11));
    if(len<.018)return;
    const points=[p,[p[0]+len*x,p[1]+len*y]];
    lines.push({points,ink,width:.005,fan:len*.21,alpha:.46});
    lines.push({points,ink,width:.0035,alpha:.84});
  }
  if(hit){
    rings.push({p:contact,r:table.radius,ink:ivory,alpha:.86});
    const target=balls[hit],n=distance(target,contact)||1;
    const nx=(target[0]-contact[0])/n,ny=(target[1]-contact[1])/n;
    const proj=nx*dx+ny*dy;
    fan(target,nx*proj,ny*proj,gold);
    fan(contact,dx-proj*nx,dy-proj*ny,ice);
  }else{
    const side=Math.min(contact[0],table.width-contact[0])<=table.radius+1e-6;
    fan(contact,side?-dx:dx,side?dy:-dy,ice);
  }
  return {lines,rings};
}

export function simulated(result,table){
  const lines=[],rings=[];
  for(const [id,path] of Object.entries(result.paths)){
    const cue=id==='cue',first=id===result.first;
    const ink=cue?ivory:first?gold:ice;
    const alpha=cue ? .94:first ? .85:.52;
    const exit=result.events.find(e=>e.ball===id&&(e.kind==='pot'||e.kind==='out'));
    const points=[];
    // Ignore rest frames. Retain sampled curves, airborne heights and exact
    // impact ticks, including the last visible sample of a potted ball.
    for(let i=0;i<path.length;i++){
      const p=path[i];
      if((exit&&result.ticks[i]>exit.ms)||p[2]<-.005)break;
      if(p[0]<-table.radius||p[1]<-table.radius||
         p[0]>table.width+table.radius||p[1]>table.length+table.radius)break;
      if(!points.length||distance(points.at(-1),p)>.0001||Math.abs(p[2]-points.at(-1)[2])>.0001)points.push(p);
    }
    if(points.length<2)continue;
    if(!cue&&!first&&points.every(p=>distance(p,points[0])<.008))continue;
    lines.push({points,ink,alpha,width:cue ? .0045:.0036});
    if(!exit&&!result.truncated&&!Object.hasOwn(result.pots,id)&&!result.off_table?.includes(id)){
      rings.push({p:points.at(-1),r:table.radius,ink,alpha});
    }
  }
  return {lines,rings};
}

// One trailing preview per settled input. Never apply an old angle, power
// or table version, and never replay a failed request as a real stroke.
export function previewQueue(request,changed,delay=230){
  let next=null,running=null,timer;
  async function run(){
    if(!next||running||next.status!=='loading')return;
    const job=next;
    try{
      job.cancel=new AbortController();
      running=Promise.resolve(request(job.body,job.cancel.signal));
      const data=await running;
      if(next===job){
        job.marks=simulated(data,job.table);
        job.status='ready';
      }
    }catch{
      if(next===job)job.status='failed';
    }finally{
      running=null;
      if(next===job)changed();
      else if(next)schedule();
    }
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(run,typeof delay==='function'?delay():delay)}
  function clear(){clearTimeout(timer);next?.cancel?.abort();next=null}
  return {
    update(body,table){
      const key=JSON.stringify(body);
      if(next?.key!==key){
        clear();
        next={key,body,table,status:'loading',marks:null};
        schedule();
      }
      return next;
    },
    clear,
    // Cancel disposable local work. Only the compatibility request can
    // hold a table lock, so let an HTTP read already in flight finish.
    async beforeShot(){
      clear();
      if(running)await running.catch(()=>{});
    }
  };
}
