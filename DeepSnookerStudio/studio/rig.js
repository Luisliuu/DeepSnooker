// Millimetres. +x points towards the ball, +y is up, +z is across the cue.
// Landmarks on the unmodified Open Palm mesh. The import mirror makes this a
// left bridge hand. The three finger bones retain their measured bind lengths.
const rad=Math.PI/180, {sin,cos,hypot,abs,max,min}=Math;
const clamp=(x,a,b)=>max(a,min(b,x));
// Measured in mm from the leather apex. The render mesh and bridge pads
// share a 9.5 mm tip and a progressive taper, inside the solver envelope.
export const tipRadius=4.75;
export function shaftRadius(t){
  const d=clamp(t-15.8,0,1024.2);
  return min(14.65,tipRadius+d*(.0061+.00000165*d)+.00478*max(0,t-1040))
}
export const bind=([x,y,z])=>[(y-21)*1.2,(-z-10)*1.2,(x-19)*1.2];
export const rest=[
  [[9,21,-10],[9,53,-6],[9,74,7],[8,88,17]],
  [[-7,21,-10],[-7,54,-6],[-8,75,8],[-7,88,19]],
  [[-21,18,-9],[-22,50,-2],[-21,62,17],[-19,69,34]],
  [[-34,11,-6],[-36,32,5],[-36,36,21],[-34,36,35]],
  [[18,-21,-12],[31,4,2],[35,22,12],[37,39,21]]
].map(row=>row.map(bind));
const length=rest.map(row=>row.slice(1).map(([x,y,z],j)=>hypot(x-row[j][0],y-row[j][1],z-row[j][2])));
const pad=[8.2,8.3,8,7.6,9.3];
export function palm([x,y,z]){
  return [x,y-9+min(x,0)*.27,z+min(x,0)*.22]
}
export function frame(height,yaw,roll,pitch){
  const c=cos(yaw),s=sin(yaw),C=cos(roll),S=sin(roll),u=cos(pitch),v=sin(pitch);
  return ([x,y,z])=>{
    const a=y*C-z*S,b=y*S+z*C,w=x*u-a*v;
    return [w*c-b*s,height+x*v+a*u,w*s+b*c]
  }
}
function segmentClear(a,b,balls,r){
  let penalty=0;
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],l=x*x+y*y+z*z||1;
  for(const [u,v,w] of balls){
    const i=u-a[0],j=v-a[1],k=w-a[2];
    const t=clamp((x*i+y*j+z*k)/l,0,1);
    const d=(i-x*t)**2+(j-y*t)**2+(k-z*t)**2;
    if(d<(27+r)**2)penalty+=(27+r-Math.sqrt(d))**2
  }
  return penalty
}
// Resolve a single finger for a trial support plane. The bend of the distal
// interphalangeal joint follows the middle joint. Solve MCP flexion analytically.
function finger(i,start,yaw,drop,pitch,bend,spread){
  const [a,b,c]=length[i],pip=clamp(bend,3,58)*rad,dip=.62*pip;
  const x=a+b*cos(pip)+c*cos(pip+dip),y=b*sin(pip)+c*sin(pip+dip);
  const mcp=clamp(Math.asin(clamp(drop/hypot(x,y),-.95,1))-Math.atan2(y,x)+pitch,-22*rad,88*rad);
  const flex=mcp-pitch,heading=yaw+spread*rad;
  const row=[start];
  for(const [j,phi] of [flex,flex+pip,flex+pip+dip].entries()){
    const [u,v,w]=row[j],l=length[i][j],r=cos(phi)*l;
    row.push([u+r*cos(heading),v-l*sin(phi),w+r*sin(heading)])
  }
  return {row,angles:[mcp/rad,pip/rad,dip/rad,spread]}
}
// The ferrule reference, positive lateral offset and vertical tangent are
// shared with the rendered cue. Axial distance stays finite at steep angles.
export function apexDepth(shot){
  const crown=shot.tip_crown_mm||0;
  return Math.sqrt(max(0,(26.19375+crown)**2-shot.left_mm**2-shot.up_mm**2))-crown
}
export function axis(cue,shot){
  const a=shot.azimuth_deg*rad,e=shot.elevation_deg*rad,s=sin(a),c=cos(a),S=sin(e),C=cos(e);
  const side=shot.left_mm,up=shot.up_mm,R=26.19375;
  const heel=apexDepth(shot);
  const X=cue[1]*1000-1784.5+side*c,Z=cue[0]*1000-889-side*s;
  return {a,s,c,S,C,side,at(q){
    const d=(q+heel)*C-up*S,h=R+(q+heel)*S+up*C;
    return {d,h,q,x:X-d*s,z:Z-d*c}
  }}
}
export function solveBridge(balls,shot,pockets=[],bridgeSpan){
  const line=axis(balls.cue,shot),{s,c,S,C,a,side}=line;
  const obstacles=Object.values(balls).map(p=>[p[1]*1000-1784.5,26.19375+(p[2]||0)*1000,p[0]*1000-889]);
  const holes=pockets.map(([u,v,r])=>[1000*v,1000*u,max(66,r*1000)]);
  // Always keep a visual bridge, even if the least obstructed pose needs
  // auxiliary support. The hand never changes the physics or shot legality.
  let best=null;
  const ideal=clamp((75-26-shot.up_mm*C)/max(.02,S)-20,52,193);
  const spans=[ideal,193,178,211,232,251,275,300,160,145,130,115,100,85,72,63,55,47,39,32];
  // The UI specifies a table-plane span. The rig uses axial millimetres
  // from the tip, including the effect of elevation and high/low contact.
  const requested=(bridgeSpan-line.at(0).d)/C;
  if(requested>=32&&requested<=300&&line.at(requested).h<=153)spans.unshift(requested);
  for(const q of new Set(spans)){
    const {x,z,h,d}=line.at(q);
    if(h>153&&best)continue;
    const edge=(u,w)=>max(abs(x+s*u-c*w)-1784.5,abs(z+c*u+s*w)-889);
    const rim=edge(0,0);
    if(rim>230&&best)continue;
    const nearHoles=holes.filter(([X,Z])=>hypot(X-x,Z-z)<270);
    function ground(u,w){
      const t=edge(u,w);
      if(t>155)return -500;
      for(const [X,Z,r] of nearHoles)if((x+s*u-c*w-X)**2+(z+c*u+s*w-Z)**2<r*r)return -500;
      return t<0?0:t<46?32+t*.4:52.4
    }
    // Mesh edges span several millimetres. Cover the discontinuity at
    // the cushion nose and the lip of a pocket before projecting skin.
    function skinFloor(u,w){
      const t=edge(u,w);
      if(t>161)return -500;
      for(const [X,Z,r] of nearHoles)if((x+s*u-c*w-X)**2+(z+c*u+s*w-Z)**2<(r-4)**2)return -500;
      if(t< -5)return 0;
      if(t<0)return 39*(1+t/5);
      return min(52.4,39+t*.32)
    }
    const deck=rim>=0,base=deck?52.4:0,rise=h-base;
    if(rise<8&&best)continue;
    const nearby=[];
    for(const [X,Y,Z] of obstacles){
      const u=(X-x)*s+(Z-z)*c,w=(Z-z)*s-(X-x)*c;
      if(u>-275&&u<163&&abs(w)<223)nearby.push([u,Y,w])
    }
    const high=clamp((rise-44)/48,0,1),steep=clamp((S-.47)/.52,0,1);
    const roll=-(3+high*13+steep*6)*rad;
    const pitch=clamp((rise-38)*.010,-.36,.39);
    for(const turn of [0,-17,16,-34,31]){
      const yaw=(turn-3-steep*22)*rad;
      const body=frame(h,yaw,roll,pitch);
      const wrist=body([-90,-18,-46]),heel=body([-51,-19,-42]),palmEnd=body([-8,-11,-41]);
      let impact=segmentClear(heel,palmEnd,nearby,26)+segmentClear(heel,wrist,nearby,20);
      let floorLoss=0;
      for(const [pt,r] of [[wrist,19],[heel,15],[palmEnd,12],[body([-38,-19,-14]),12],[body([-36,-18,-64]),12]]){
        const [u,y,w]=pt;
        floorLoss+=max(0,ground(u,w)+r-y)**2
      }
      let score=((q-ideal)/32)**2+(turn/13)**2+max(0,22-rise)**2*.7+max(0,rise-86)**2*.05+
        max(0,rim-137)**2*.03+.13*floorLoss+impact*4;
      if(best&&score>best.score)continue;
      // Oppose the thumb to the radial side of the index. Keep its pad at
      // the guide, extending the saddle and IP joints as the butt is raised.
      const thumb=[body(palm(rest[4][0]))];
      const delta=[6+high*4,h+5+side*.045,15.1].map((v,j)=>v-thumb[0][j]);
      const n=hypot(...delta),axisT=delta.map(v=>v/n);
      // Rotate the thumb in its opposition plane. Bound excursion of the
      // saddle, MCP and IP, then solve the angle of the entire three-link arc.
      const pole=[-.3*steep,-.74,1],dot=pole.reduce((a,v,j)=>a+v*axisT[j],0);
      const normal=pole.map((v,j)=>v-dot*axisT[j]),k=hypot(...normal);
      const [A,B,D]=length[4];
      const reach=t=>hypot(A+B*cos(t)+D*cos(1.83*t),B*sin(t)+D*sin(1.83*t));
      let low=8*rad,upper=62*rad;
      for(let j=0;j<9;j++){
        const t=(low+upper)/2;
        if(reach(t)>n)low=t;else upper=t
      }
      const oppose=Math.atan2(B*sin(low)+D*sin(1.83*low),A+B*cos(low)+D*cos(1.83*low));
      for(const [j,t] of [oppose,oppose-low,oppose-1.83*low].entries()){
        thumb.push(thumb[j].map((v,i)=>v+length[4][j]*(cos(t)*axisT[i]+sin(t)*normal[i]/k)))
      }
      for(let j=1;j<4;j++){
        const loss=segmentClear(thumb[j-1],thumb[j],nearby,11);
        impact+=loss;score+=loss*4
      }
      const fingers=[],contacts=[];
      let support=0;
      for(let i=0;i<4;i++){
        const start=body(palm(rest[i][0])),r=pad[i];
        let choice=null;
        const natural=[7,-1,-15,-29][i]+side*.08;
        for(const delta of [0,-9,9]){
          const spread=clamp(natural+delta,-37,18);
          // Fingers may cross the rubber and land on a different plane from the wrist.
          let floor=base,trial,tip;
          for(let k=0;k<2;k++){
            const drop=start[1]-floor-r;
            const bend=clamp(10+(i===3?6:0)+high*14+steep*18-max(0,drop-48)*.6,5,52);
            trial=finger(i,start,yaw,drop,pitch,bend,spread);
            tip=trial.row[3];
            const level=ground(tip[0],tip[2]);
            if(level===floor||level<0)break;
            floor=level
          }
          const surface=ground(tip[0],tip[2]);
          const gap=tip[1]-r-surface,touch=abs(gap)<2.6;
          let collision=0,penetration=0;
          for(let j=1;j<4;j++){
            const A=trial.row[j-1],B=trial.row[j];
            collision+=segmentClear(A,B,nearby,r+2);
            for(const t of [.5,1]){
              const u=A[0]+(B[0]-A[0])*t,v=A[1]+(B[1]-A[1])*t,w=A[2]+(B[2]-A[2])*t;
              penetration+=max(0,ground(u,w)+r-v)**2;
              const axial=q-u*C+(v-h)*S;
              if(axial>0)penetration+=max(0,shaftRadius(axial)+.28+r-hypot(w,(v-h)*C+u*S))**2
            }
          }
          const other=fingers[i-1]?.row[3];
          const clash=other?max(0,17-hypot(...tip.map((v,j)=>v-other[j])))**2:0;
          const cost=collision*4+penetration*.42+clash*2+delta**2*.018+(touch?0:12+min(42,abs(gap))*.7);
          if(!choice||cost<choice.cost)choice={...trial,cost,tip,surface,touch,collision};
          if(cost<.001)break
        }
        score+=choice.cost;impact+=choice.collision;
        fingers.push(choice);
        if(choice.touch){contacts.push([choice.tip[0],choice.surface,choice.tip[2]]);support++}
      }
      if(support<2)score+=65;
      if(!best||score<best.score)best={x,z,h,d,q,a,S,C,body,ground,skinFloor,wrist,deck,nearby,score,contacts,support,
        pitch,yaw,roll,impact,rows:[...fingers.map(f=>f.row),thumb],angles:[...fingers.map(f=>f.angles),[oppose/rad,low/rad,.83*low/rad]]};
    }
    if(q===requested&&best?.support>=2&&best.impact<=1)break;
    if(best?.score<.05)break
  }
  return best
}
