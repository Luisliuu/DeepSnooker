// Geometry is the same public, metre-based table descriptor used by the renderer.
// Build the cue's obstacle mesh once per worker, independently of shot dynamics.
function surfaces(table){
  const {width:w,length:l,profile,corner,end,pockets}=table,faces=[];
  function bank(origin,x,y,span,outline){
    // x and y are unit vectors along and across this cushion.
    const point=(u,d,h)=>[origin[0]+x[0]*u+y[0]*d,origin[1]+x[1]*u+y[1]*d,h];
    const rim=[...outline,...corner.map(([u,d])=>[span-u,d]).reverse()];
    function vertex([u,d],[r,h]){return point(u,d+r*Math.max(0,1-d/.062),h)}
    for(let i=1;i<rim.length;i++)for(let j=3;j<=5;j++){
      const a=rim[i-1],b=rim[i],near=profile[j-1],far=profile[j];
      faces.push(vertex(a,near),vertex(b,near),vertex(b,far),vertex(a,far));
    }
    const [a,b]=outline===end?[.084,span-.0825]:[.08,span-.08];
    for(const [u,d] of [[a,.046],[b,.046],[b,.155],[a,.155]])faces.push(point(u,d,.0524));
  }
  for(const side of [-1,1]){
    const x=side<0?0:w;
    for(const dir of [-1,1])bank([x,l/2],[0,dir],[side,0],l/2,end);
    bank([0,side<0?0:l],[1,0],[0,side],w,corner);
  }
  for(const [x,y,r,row,side] of pockets){
    const mid=Math.atan2(side,row),step=Math.PI*(row?1.14:.96)/20;
    const at=(a,r,h)=>[x+w/2+r*Math.sin(a),y+l/2+r*Math.cos(a),h];
    for(let i=-10;i<10;i++){
      const a=mid+i*step,b=a+step;
      faces.push(at(a,r-.009,.0525),at(b,r-.009,.0525),at(b,r+.047,.0525),at(a,r+.047,.0525));
    }
    for(const dir of [-1,1]){
      const a=mid+dir*10*step,[cx,cy]=at(a,r+.018,0);
      for(const [u,v] of [[-.024,-.033],[.024,-.033],[.024,.033],[-.024,.033]]){
        faces.push([cx+.007*Math.sin(mid)+u*Math.sin(a)+v*Math.cos(a),
          cy+.007*Math.cos(mid)+u*Math.cos(a)-v*Math.sin(a),.051]);
      }
    }
  }
  return faces.flat();
}

const mass={off:0,low:.025,auto:.04,standard:.04,high:.06};
const roll={standard:.125,fast:.10};
export async function createPredictor(bytes,table){
  const {instance}=await WebAssembly.instantiate(bytes,{math:Math});
  const wasm=instance.exports,memory=wasm.memory.buffer;
  const doubles=(address,size)=>new Float64Array(memory,address(),size);
  const mesh=surfaces(table);
  doubles(wasm.surface,384*12).set(mesh);
  doubles(wasm.profile,16).set(table.shaft.flat());
  if(!wasm.setup(table.width,table.length,table.radius,table.ball_margin,table.shaft.length,mesh.length/12))
    throw Error('Unsupported table');
  const input=doubles(wasm.input,44),bands=doubles(wasm.limits,851);
  const meta=doubles(wasm.summary,4),exits=doubles(wasm.exits,22);
  const times=doubles(wasm.times,1024),points=new Float32Array(memory,wasm.samples(),1024*22*3);
  return function predict(kind,state,action){
    const {balls,cloth='standard',cue_profile='auto'}=state;
    const ids=['cue',...Object.keys(balls).filter(k=>k!=='cue')];
    const n=ids.length;
    if(!balls.cue||n>22||!Object.hasOwn(roll,cloth)||!Object.hasOwn(mass,cue_profile))return null;
    for(let i=0;i<n;i++)input.set(balls[ids[i]],2*i);
    const {azimuth_deg:az,elevation_deg:el=1.5,left_mm:left=0,up_mm:up=0,tip_crown_mm:crown=0,drive}=action;
    const floor=wasm.clearance(n,az,left,up,crown);
    if(floor<0)return null;
    const ranges=[];
    for(let i=floor;i<bands.length;){
      if(bands[i]){i++;continue}
      const start=i++;
      while(i<bands.length&&!bands[i])i++;
      ranges.push([start/10,(i-1)/10]);
    }
    const next=ranges.find(([,hi])=>el<=hi);
    const effective=next?Math.max(el,next[0]):null;
    const low=ranges[0]?.[0]??null;
    const index=next?Math.round(next[0]*10)-1:850;
    const block=(!next||el<=next[0]?bands[index]:0)||bands[Math.round(low*10)-1];
    if(kind==='clearance')return {
      requested_deg:el,effective_deg:effective,allowed:!!next,raised:!!next&&effective>el,
      ranges_deg:ranges,min_deg:low,max_deg:ranges.at(-1)?.[1]??null,
      rail_min_deg:floor<=850?floor/10:null,ball:block?ids[block]:null
    };
    if(kind!=='preview'||!next)return null;
    const count=wasm.trace(n,az,effective,drive,left,up,crown,mass[cue_profile],roll[cloth],cue_profile==='auto');
    if(!count)return null;
    const ticks=Array.from(times.subarray(0,count)),paths={},events=[],pots={},off_table=[];
    for(let j=0;j<n;j++){
      const id=ids[j],stamp=exits[j];
      if(stamp){
        events.push({ball:id,ms:Math.abs(stamp),kind:stamp>0?'pot':'out'});
        if(stamp>0){
          const k=(count-1)*66+j*3,x=points[k],y=points[k+1];
          pots[id]=(x<table.width/2?'L':'R')+(y<table.length/4?'B':y>table.length*.75?'T':'M');
        }
        else off_table.push(id);
      }
      const start=j*3,track=[];
      let moved=!j;
      for(let k=start+66;!moved&&k<count*66;k+=66)
        moved=points[k]!==points[start]||points[k+1]!==points[start+1];
      if(!moved)continue;
      for(let i=0;i<count;i++){
        const k=i*66+start;
        track.push([points[k],points[k+1],points[k+2]]);
      }
      if(track.length)paths[id]=track;
    }
    return {ticks,paths,first:ids[meta[0]]??null,firstMs:meta[1],truncated:!!meta[2],
      rails:meta[3],events,pots,off_table};
  };
}
