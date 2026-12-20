import {tableView} from './view.js';
import {distance,names} from './stroke.js';

const $=id=>document.getElementById(id);
const colors=['red','yellow','green','brown','blue','pink','black'];

export function available(balls,color){
  if(color!=='red')return balls[color]?null:color;
  for(let n=1;n<=15;n++)if(!balls['red'+n])return 'red'+n;
  return null;
}
export function fits(table,balls,key,p){
  const r=table.radius;
  return p&&p[0]>=r&&p[0]<=table.width-r&&p[1]>=r&&p[1]<=table.length-r&&
    Object.entries(balls).every(([id,q])=>id===key||distance(p,q)>=2*r-1e-9);
}

// Edits live only in this dialog until one version-checked reset is accepted.
// The server still checks support at the jaws and exact contact tolerances.
export function ballEditor(apply){
  const modal=$('arranger'),canvas=$('draftBoard'),hint=$('editTip');
  let view,table,initial,balls,version,selected,adding,drag,saving=false;
  const buttons=new Map();
  for(const color of colors){
    const el=document.createElement('button');
    el.title='添加'+(color==='red'?'红球':names[color]);
    el.setAttribute('aria-label',el.title);
    const dot=document.createElement('i');
    dot.style.backgroundColor=SnookerBoard.color(color);
    el.append(dot);$('rack').append(el);buttons.set(color,el);
    el.onclick=()=>{
      if(drag||saving)return;
      adding=adding===color?null:color;selected=null;
      render();
    };
  }
  function render(message){
    if(!modal.open)return;
    view.draw({balls,focus:selected});
    for(const [color,el] of buttons){
      el.disabled=saving||!available(balls,color);
      el.setAttribute('aria-pressed',String(adding===color));
    }
    $('removeBall').disabled=saving||!selected||selected==='cue';
    for(const id of ['restore','empty','discard','apply'])$(id).disabled=saving;
    hint.textContent=message||(saving?'正在应用…':adding?'点按空位添加目标球':
      selected?'拖动或点按空位移动所选球':'拖动摆球，应用后重新计分并清空回放');
  }
  function reset(value){
    balls={...value};selected=adding=drag=null;render();
  }
  function resize(){
    if(modal.open){release();view.resize();render()}
  }
  function release(){
    const g=drag;drag=null;
    if(g&&canvas.hasPointerCapture(g.id))canvas.releasePointerCapture(g.id);
  }
  function place(key,p){
    if(!fits(table,balls,key,p)){
      render('请在台面内选一个不与其他球重叠的位置');return false;
    }
    balls[key]=p;selected=key;adding=null;render();return true;
  }
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||drag||saving)return;
    const p=view.point(e,{});
    if(!p)return;
    if(adding){place(available(balls,adding),p);return}
    const nearest=Object.keys(balls).sort((a,b)=>distance(balls[a],p)-distance(balls[b],p))[0];
    if(distance(balls[nearest],p)>(e.pointerType==='mouse' ? .045 : .082)){
      if(selected)place(selected,p);
      return;
    }
    selected=nearest;render();
    drag={id:e.pointerId,key:nearest,start:p,origin:balls[nearest]};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    const p=view.point(e,{});
    if(!p)return;
    const q=drag.origin.map((v,i)=>v+p[i]-drag.start[i]);
    place(drag.key,q);
  };
  canvas.onpointerup=e=>{if(e.pointerId===drag?.id)release()};
  canvas.onlostpointercapture=canvas.onpointercancel=e=>{
    if(e.pointerId===drag?.id){balls[drag.key]=drag.origin;release();render()}
  };
  $('restore').onclick=()=>reset(initial);
  $('empty').onclick=()=>reset({cue:balls.cue});
  $('removeBall').onclick=()=>{
    if(selected&&selected!=='cue'){delete balls[selected];selected=null;render()}
  };
  $('discard').onclick=()=>modal.close();
  modal.oncancel=e=>{if(saving)e.preventDefault()};
  modal.onclose=release;
  $('apply').onclick=async()=>{
    if(saving||drag)return;
    if(JSON.stringify(balls)===JSON.stringify(initial)){modal.close();return}
    saving=true;render();
    try{await apply(version,balls)}
    catch(e){saving=false;render(e.message)}
    finally{saving=false}
  };
  new ResizeObserver(resize).observe(canvas);
  return {
    get open(){return modal.open},
    cancel(){modal.close()},
    openFor(state,geometry){
      table=geometry;version=state.version;initial=state.balls;
      view??=tableView(canvas,$('draftCloth'),null,geometry);
      modal.showModal();view.resize();reset(initial);
    }
  };
}
