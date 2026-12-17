// Alternative surroundings share the main table, rig and physical coordinates.
// Each fixture is built in a local frame facing +Z. Batch the repeating pieces
// into coloured instances so seats, fittings and the distant tables stay cheap.
import * as T from './vendor/three.js';
import {RoundedBoxGeometry} from './vendor/rounded.js';
const pi=Math.PI;
function workshop(root,texture){
  const sets=new Map(),frame=new T.Matrix4(),dummy=new T.Object3D();
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(.5,16,10);
  const padded=new RoundedBoxGeometry(1,1,1,2,.14);
  const cylinder=new T.CylinderGeometry(.5,.5,1,16);
  const brass=new T.MeshStandardMaterial({metalness:.52,roughness:.35});
  const matte=new T.MeshStandardMaterial({roughness:.82});
  const light=new T.MeshBasicMaterial();
  function at(x=0,z=0,yaw=0){frame.makeRotationY(yaw).setPosition(x,0,z)}
  function put(g,x,y,z,w,h,d,color,m=matte,tilt=0,turn=0){
    dummy.rotation.set(tilt,0,turn);
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.updateMatrix();
    if(!sets.has(m))sets.set(m,new Map());
    const parts=sets.get(m);
    if(!parts.has(g))parts.set(g,[]);
    parts.get(g).push([new T.Matrix4().multiplyMatrices(frame,dummy.matrix),new T.Color(color)])
  }
  const box=(...args)=>put(cube,...args),round=(...args)=>put(padded,...args);
  const tube=(x,y,z,r,h,color,rot=0)=>put(cylinder,x,y,z,r*2,h,r*2,color,brass,0,rot);
  const ball=(x,y,z,r,color)=>put(sphere,x,y,z,r*2,r*2,r*2,color);
  function print(x,y,z,w,h,map,tint=0xffffff){
    const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,color:tint}));
    m.position.set(x,y,z);m.applyMatrix4(frame);root.add(m)
  }
  function floor(stage){
    // Local light pools and skylight falloff on the distant geometry only.
    // Different room types use different shader keys even with the same materials.
    for(const material of [matte,brass]){
      material.customProgramCacheKey=()=>stage?'house':'poolroom';
      material.onBeforeCompile=s=>{
        s.vertexShader='varying vec3 fixturePoint;\n'+s.vertexShader.replace('#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nfixturePoint=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
        s.fragmentShader='varying vec3 fixturePoint;\n'+s.fragmentShader.replace('#include <opaque_fragment>',(stage?`
          vec3 p=fixturePoint;
          float aisle=sin(1.27*p.x+1.41*p.z);
          float spill=.82-.68*smoothstep(-.36,2.38,p.y);
          vec3 blue=vec3(.035,.084,.32)*(.7+.3*aisle);
          float rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
          float top=max(0.,dot(inverseTransformDirection(normal,viewMatrix),vec3(0.,1.,0.)));
          outgoingLight*=vec3(.62,.56,.66)*spill+blue+.35*top;
          outgoingLight+=vec3(.015,.028,.084)*rim*spill;
        `:`
          vec3 p=fixturePoint;
          vec2 uv=mod(p.xz+vec2(2.75,2.),vec2(5.5,4.))-vec2(2.75,2.);
          float d=length(uv*vec2(.52,1.24));
          float up=max(0.,inverseTransformDirection(normal,viewMatrix).y);
          float pool=(1.-smoothstep(.32,1.21,d))*smoothstep(-.17,.01,p.y)*(1.-smoothstep(1.26,1.5,p.y));
          float bulbs=abs(abs(uv.x)-.98);
          float r=length(vec3(min(bulbs,abs(uv.x)),p.y-1.22,uv.y));
          vec3 warm=vec3(1.,.82,.62)*(pool*(.12+1.19*up)+.084/(.032+r*r));
          vec3 sky=vec3(.24,.33,.44)*smoothstep(.05,1.53,p.y);
          outgoingLight*=vec3(.38)+warm+sky;
        `)+ '\n#include <opaque_fragment>')
      }
    }
    let seed=52;
    const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const map=texture(2048,1536,(c,w,h)=>{
      c.scale(w/26,h/19.5);c.translate(13,9.75);
      c.fillStyle=stage?'#100d19':'#191718';c.fillRect(-13,-10,26,20);
      function pool(x,z,a,b,colors){
        c.save();c.translate(x,z);c.scale(a,b);
        const g=c.createRadialGradient(0,0,.05,0,0,1);
        for(const [t,color] of colors)g.addColorStop(t,color);
        c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
      }
      if(stage){
        c.fillStyle='#54202c';c.fillRect(-6,-4.5,12,9);
        pool(0,0,6.8,5.2,[[0,'#971d2d'],[.58,'#a82735'],[1,'#681023']]);
      }else{
        for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++){
          pool(x*5.5,z*4,3.88,2.81,[[0,'#604335'],[.38,'#715044'],[1,'#241d1b00']]);
          if(x||z)pool(x*5.5,z*4,2.39,1.38,[[0,'#0b0605ef'],[.61,'#0b0908b0'],[1,'#0a080500']])
        }
        for(let i=-18;i<18;i++)for(let j=-14;j<14;j++){
          c.strokeStyle='#09060683';c.lineWidth=.009;c.strokeRect(i*.74,j*.74,.74,.74)
        }
      }
      pool(0,0,2.93,1.94,[[0,'#0e0811ec'],[.54,'#130709ce'],[1,'#160a0900']]);
      for(const x of [-1.64,-.55,.55,1.64])for(const z of [-.8,.8])
        pool(x,z,.36,.29,[[0,'#070405'],[.36,'#080407c0'],[1,'#0a040600']]);
      const img=c.getImageData(0,0,w,h),d=img.data;
      for(let i=0;i<d.length;i+=4){
        const v=(rng()+rng()-1)*13;
        d[i]+=v;d[i+1]+=v;d[i+2]+=v
      }
      c.putImageData(img,0,0)
    });
    const deck=new T.Mesh(new T.PlaneGeometry(26,19.5),new T.MeshBasicMaterial({map}));
    deck.rotation.x=-pi/2;deck.position.y=-.841;root.add(deck)
  }
  function done(){
    for(const [mat,parts] of sets)for(const [geometry,members] of parts){
      const output=new T.InstancedMesh(geometry,mat,members.length);
      members.forEach(([matrix,color],i)=>{output.setMatrixAt(i,matrix);output.setColorAt(i,color)});
      root.add(output)
    }
  }
  return {root,at,box,round,tube,ball,light,brass,print,floor,done,texture}
}

function theatre({root,at,box,round,tube,light,brass,print,floor,texture}){
  floor(true);
  const navy=0x101828,trim=0x7b858d;
  const board=texture(1536,256,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,h);
    g.addColorStop(0,'#0d1838');g.addColorStop(.44,'#203e73');g.addColorStop(1,'#0e1b3d');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let i=0;i<34;i++){
      c.strokeStyle='#658adb30';c.lineWidth=2;c.beginPath();
      c.moveTo(42*i,-10);c.bezierCurveTo(w*.6,70,42*i,150,w*.3+40*i,270);c.stroke()
    }
    c.fillStyle='#f3e0b1';c.textAlign='center';c.font='bold 94px Georgia,serif';
    c.fillText('DeepSnooker',w/2,122);
    c.fillStyle='#b9cee9';c.font='36px Arial';c.fillText('S H E F F I E L D     •     S T U D I O',w/2,191)
  });
  function barrier(x,z,yaw,width){
    at(x,z,yaw);
    box(0,-.431,0,width,.817,.16,navy);
    box(0,-.058,.012,width,.026,.19,trim,brass);
    box(0,-.112,.084,width,.017,.013,0x82abda,light);
    box(0,-.731,.084,width,.015,.013,0x4374bc,light);
    print(0,-.421,.081,width-.083,.565,board,0xa5afc3)
  }
  for(const x of [-1.63,1.63])barrier(x,-3.45,0,3.25);
  for(const s of [-1,1]){
    barrier(s*4.15,-2.63,-s*pi/4,2.55);
    barrier(s*5.06,.187,-s*pi/2,3.93)
  }
  // The side blocks curve round the corners on a raked horseshoe.
  for(let row=0;row<8;row++){
    const y=-.62+row*.355,r=2.62+.794*row;
    const red=new T.Color(0x702633).multiplyScalar(1.03-row*.112);
    const seat=(x,z,yaw,width,aisle=false)=>{
      at(x,z,yaw);
      box(0,y-.322,0,width+.035,.64,.83,0x141525);
      if(aisle){
        box(0,y+.071,-.20,width,.14,.4,navy);
        for(const j of [0,1])box(0,y-.015+.14*j,.414-.41*j,width*.79,.019,.019,0xdab680,light);
        return
      }
      box(0,y+.26,0,.28,.52,.28,0x10111b);
      round(0,y+.51,.079,.465,.117,.425,red);
      round(0,y+.783,-.213,.473,.638,.18,red,undefined,-.13);
      round(0,y+.834,-.153,.432,.506,.086,red.clone().multiplyScalar(.77),undefined,-.13);
      round(0,y+.834,-.131,.414,.486,.079,red.clone().multiplyScalar(1.2),undefined,-.13);
      box(0,y+1.055,-.115,.052,.024,.016,0xb69a68,brass);
      for(const s of [-1,1]){
        box(s*.235,y+.523,-.043,.038,.35,.076,0x1b1920);
        round(s*.235,y+.697,.036,.058,.055,.392,0x402831)
      }
    };
    for(let i=-6;i<6;i++)seat((i+.5)*.52,-1.8-r,0,.52);
    for(const s of [-1,1]){
      const n=Math.round(r*pi/1.04);
      for(let i=0;i<n;i++){
        const a=pi/2*(i+.5)/n;
        seat(s*(3.12+Math.sin(a)*r),-1.8-Math.cos(a)*r,-s*a,(r+.45)*pi/2/n,i===0||i===1)
      }
      for(let i=0;i<10;i++)seat(s*(3.12+r),-1.8+(i+.5)*.52,-s*pi/2,.52,i===7||i===8)
    }
  }
  for(const s of [-1,1]){
    at(s*3.08,-4.42);
    for(const edge of [0,1.05]){
      for(let j=0;j<=7;j++)tube(edge*s,-.21+j*.355,-j*.794,.024,.86,trim);
      for(const j of [0,1]){
        const tubeGeo=new T.CylinderGeometry(.028,.028,6.11,12);
        tubeGeo.rotateX(-1.151);
        const rail=new T.Mesh(tubeGeo,new T.MeshStandardMaterial({color:0x565d68,roughness:.33}));
        rail.position.set(s*(3.08+edge),.20+3.5*.355-.32*j,-4.42-3.5*.794);
        // The handrails are fixed in world space.
        root.add(rail)
      }
    }
  }
  // Downstage drapes, private players' seats, low equipment tables.
  at(0,4.18,pi);
  box(0,1.75,-.163,25,5.2,.26,0x090c17);
  for(let i=-65;i<=65;i++){
    tube(i*.176,1.75,0,.122,5.2,i%3?0x1b2848:0x101932);
    if(i%11===0)box(i*.176,1.48,.14,.017,4.28,.018,0x5174ba,light)
  }
  print(0,1.12,.153,4.6,.79,board);
  for(const s of [-1,1]){
    const x=s*2.23;
    round(x,-.42,.81,.76,.21,.74,0x191923);
    round(x,.01,.52,.72,1.06,.22,0x1e2030,undefined,-.09);
    round(x,.25,.631,.60,.48,.1,0x2a2933,undefined,-.09);
    for(const j of [-1,1]){
      round(x+j*.363,-.36,.81,.097,.43,.74,0x171923);
      for(const k of [-1,1])tube(x+j*.30,-.655,.81+k*.26,.028,.37,trim)
    }
    box(x-s*.77,-.57,.74,.51,.54,.59,navy);
    box(x-s*.77,-.29,.74,.54,.036,.62,trim,brass);
    tube(x-s*.77,-.181,.74,.039,.185,0xaccbdd);
    tube(x-s*.77,-.072,.74,.02,.039,0x396c99)
  }
  at();
  box(0,4.4,0,25,.2,20,0x090c15);
  for(const s of [-1,1]){
    box(12*s,1.8,0,.12,6,20,0x0a1020);
    for(const k of [-1,1])tube(0,2.94+k*.13,s*3.8,.029,16,trim,pi/2);
    for(let i=-10;i<=10;i++){
      tube(i*.66,2.94,s*3.8,.017,.708,trim,(i%2?1:-1)*1.18);
      if(i%3)continue;
      tube(i*.66,2.65,s*3.8,.124,.27,navy);
      box(i*.66,2.533,s*3.8,.184,.021,.18,0xffefda,light)
    }
  }
  box(0,1.7,-9.41,25,6,.1,0x0b0d19)
}

function hall({root,at,box,round,tube,ball,light,brass,print,floor,texture}){
  floor(false);
  const iron=0x242328,gold=0xba8455,wood=0x542d21;
  const brick=texture(1024,512,(c,w,h)=>{
    c.fillStyle='#281e19';c.fillRect(0,0,w,h);
    for(let i=0;i<16;i++)for(let j=-1;j<10;j++){
      c.fillStyle=['#4d332a','#56352c','#48302a','#3e2c2a','#5a3c30'][Math.abs(i*7+j*3+i*j)%5];
      const x=(j+i%2*.5)*102.4;
      c.fillRect(x,i*32,99,29);
      c.fillStyle='#b98c6821';c.fillRect(x,i*32,99,2)
    }
  });
  const windowPane=texture(384,512,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,'#abbeca');g.addColorStop(.56,'#edc59c');g.addColorStop(1,'#806450');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let i=0;i<29;i++){
      const y=240+68*Math.sin(i*.826)+i*2;
      c.fillStyle=i%2?'#50464075':'#3b373355';c.fillRect(i*14,y,36,h-y);
      for(let j=0;j<8;j++){
        c.fillStyle=j%3?'#fcd2977a':'#14091242';c.fillRect(i*14+4,y+15+j*28,7,13)
      }
    }
  });
  const sign=texture(1024,320,(c,w,h)=>{
    c.fillStyle='#101e1c';c.fillRect(0,0,w,h);c.textAlign='center';
    c.strokeStyle='#af8653';c.lineWidth=5;c.strokeRect(11,11,w-22,h-22);
    c.font='bold 78px Georgia,serif';c.fillStyle='#f8cc8e';c.fillText('THE  BREAK  ROOM',w/2,151);
    c.font='35px Georgia,serif';c.fillText('B I L L I A R D S     &     S N O O K E R',w/2,228)
  });
  for(let i=0;i<4;i++){
    const side=i%2===1,yaw=pi*i/2,d=side?9.35:7.16;
    at(-Math.sin(yaw)*d,-Math.cos(yaw)*d,yaw);
    for(let j=-2;j<=2;j++)print(j*4,1.02,0,4,4,brick,0x988e83);
    box(0,-.33,.036,20,1.02,.086,wood);
    box(0,.18,.096,20,.065,.165,gold,brass);
    for(let j=-3;j<=3;j++){
      const x=2.71*j;
      if(Math.abs(x)>7&&side)continue;
      box(x-1.347,.99,.079,.09,4.08,.169,iron);
      if(j===0||(!side&&Math.abs(j)===3)){
        print(x,1.46,.104,2.34,.73,sign,0xbaaba2);
        for(let k=-3;k<=3;k++){
          tube(x+.137*k,.17,.182,.017,1.53,0xcb985e);
          tube(x+.137*k,-.38,.182,.021,.48,0x241c17)
        }
        for(const y of [-.412,.511])box(x,y,.213,1.19,.056,.108,wood)
      }else{
        print(x,1.36,.034,1.94,2.125,windowPane,0xadb7c2);
        for(let k=-2;k<=2;k++){
          box(x+k*.486,1.36,.073,.043,2.23,.108,iron);
          box(x,1.36+.54*k,.082,1.99,.045,.116,iron)
        }
        box(x,.255,.18,2.1,.09,.36,0x765043);
        round(x,-.30,.32,2.1,.79,.32,0x43201c);
        round(x,-.44,.607,2.1,.15,.63,0x713b2b)
      }
    }
  }
  at();box(0,3.02,0,22,.088,16,0x252122);
  for(let i=-6;i<=6;i++){
    box(i*1.54,2.85,0,.114,.225,15,iron);
    box(i*1.54,2.736,0,.192,.039,15,0x44332a)
  }
  for(let i=-3;i<=3;i++)tube(0,2.619,i*2.07,.086,19,0x625454,pi/2);
  const shade=new T.CylinderGeometry(.11,.335,.222,40);
  const enamel=new T.MeshStandardMaterial({color:0x194439,roughness:.28,metalness:.29});
  const glow=texture(96,96,(c,w,h)=>{
    const g=c.createRadialGradient(48,48,0,48,48,48);
    g.addColorStop(0,'#ffe7ae85');g.addColorStop(.31,'#ffcf892c');g.addColorStop(1,'#fcb25300');
    c.fillStyle=g;c.fillRect(0,0,w,h)
  });
  const halo=new T.SpriteMaterial({map:glow,blending:T.AdditiveBlending,transparent:true,depthWrite:false});
  let index=0;
  for(let ix=-1;ix<=1;ix++)for(let iz=-1;iz<=1;iz++){
    if(!ix&&!iz)continue;
    at(ix*5.5,iz*4);index++;
    const green=index%3===0?0x17494f:0x146044;
    round(0,-.132,0,3.31,.252,1.72,0x331c18);
    box(0,-.008,0,3.22,.017,1.622,green);
    for(const s of [-1,1]){
      for(const j of [-1,1]){
        round(s*.833,.001,j*.85,1.496,.098,.155,wood);
        box(s*.833,.017,j*.77,1.476,.056,.062,green);
        box(s*.825,-.169,j*.862,1.48,.012,.011,gold,brass);
        for(const x of [1.423,.494]){
          tube(x*s,-.529,j*.62,.103,.625,wood);
          tube(x*s,-.814,j*.62,.118,.043,gold)
        }
      }
      round(s*1.648,.001,0,.155,.098,1.516,wood);
      box(s*1.56,.014,0,.044,.058,1.45,green);
      for(const j of [-1,0,1]){
        tube(j*1.61,.021,.819*s,.076,.064,0x110d0d);
        tube(j*1.65,-.065,.879*s,.079,.19,0xa47543)
      }
      tube(s*1.046,2.095,0,.009,1.558,iron)
    }
    for(let j=0;j<12;j++){
      const x=Math.sin(j*17+index)*1.196,z=.57*Math.cos(j*7+index*1.13);
      ball(x,.026,z,.028,[0xece6cd,0x174492,0xe29a22,0x272227][j]||0xb30d16)
    }
    tube(0,1.57,0,.028,2.73,gold,pi/2);
    for(const j of [-1,0,1]){
      const x=j*.98;
      tube(x,1.522,0,.07,.21,gold);
      const pendant=new T.Mesh(shade,enamel);
      pendant.position.set(ix*5.5+x,1.36,iz*4);root.add(pendant);
      const bloom=new T.Sprite(halo);bloom.position.copy(pendant.position);
      bloom.position.y=1.182;bloom.scale.set(1.32,.78,1);root.add(bloom);
      tube(x,1.242,0,.337,.028,gold);
      box(x,1.22,0,.46,.025,.46,0xffe4b8,light)
    }
    const number=texture(128,128,(c,w,h)=>{
      c.fillStyle='#211c19';c.fillRect(0,0,w,h);
      c.strokeStyle=c.fillStyle='#f3da99';c.lineWidth=4;c.strokeRect(6,6,116,116);
      c.font='bold 82px Georgia';c.textAlign='center';c.fillText(index,64,92)
    });
    print(0,.955,0,.243,.243,number);
    tube(0,1.156,0,.004,.16,gold)
  }
}

export function installVenues(root,club,texture){
  const rooms=new Map([['club',club]]);
  return id=>{
    if(!rooms.has(id)){
      const room=new T.Group(),kit=workshop(room,texture);
      (id==='hall'?hall:theatre)(kit);
      kit.done();rooms.set(id,room);root.add(room)
    }
    for(const [key,group] of rooms)group.visible=key===id
  }
}
