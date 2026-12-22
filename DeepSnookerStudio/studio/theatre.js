// A single-table TV set. Positive X faces the entrance between commentary booths.
import * as T from './vendor/three.js';
const pi=Math.PI,steel=0x687481,black=0x131824,navy=0x0d192b;
const lighting=`
  float edge=max(abs(p.z)-3.1,abs(p.x)-4.6);
  float spill=(1.-smoothstep(-.3,3.34,edge))*(1.-smoothstep(.38,2.65,p.y));
  float spot=1.-smoothstep(0.,1.44,abs(abs(p.z)-2.41));
  float key=exp(-.52*pow(abs(p.x-4.6),2.))*spot;
  float led=pow(.5+.5*cos(.93*p.x+1.42*p.z),4.);
  float trough=.12+.88*smoothstep(-.86,-.38,p.y);
  float blue=smoothstep(.22,1.2,edge)*(.27+.73*led);
  vec3 wash=vec3(.073,.076,.106)+vec3(.45,.456,.51)*spill+vec3(.07,.055,.25)*blue;
  wash+=vec3(.94,.82,.72)*key+vec3(.38,.43,.51)*up*spill;
  float portal=exp(-2.9*abs(abs(p.z)-.82)-abs(p.x-5.6));
  wash+=vec3(1.18,.076,.035)*portal;
  outgoingLight*=wash*trough;
  outgoingLight+=vec3(.014,.031,.064)*rim*(.19+.7*spill);
  outgoingLight+=vec3(.012,.012,.067)*blue*(.18+.74*up);
  outgoingLight+=vec3(.088,.004,.002)*portal;
`;

function graphics(texture){
  const board=texture(1536,256,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,'#510e25');g.addColorStop(.22,'#ab1534');g.addColorStop(.72,'#8b0a2a');g.addColorStop(1,'#59081c');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let i=0;i<19;i++){
      c.strokeStyle='#ffc4b22d';c.lineWidth=2;c.beginPath();
      c.ellipse(1660,215,465+i*13,160+i*10,-.46,0,pi*2);c.stroke()
    }
    c.textAlign='center';c.fillStyle='#fffaf4';c.font='bold 108px Georgia, serif';
    c.fillText('DeepSnooker',w/2,138);
    c.font='bold 29px Arial';c.fillStyle='#ffd6ba';c.fillText('S H E F F I E L D     /     E N G L A N D',w/2,200);
    c.fillStyle='#2605173d';
    for(let y=0;y<h;y+=4)c.fillRect(0,y,w,1)
  });
  const badge=texture(1024,160,(c,w,h)=>{
    c.fillStyle='#111c37';c.fillRect(0,0,w,h);
    c.fillStyle='#e5c895';c.textAlign='center';c.font='bold 66px Georgia,serif';
    c.fillText('S H E F F I E L D',w/2,89);
    c.font='23px Arial';c.fillStyle='#dfebf4';c.fillText('S N O O K E R     •     S T U D I O',w/2,134);
    for(const x of [120,904]){c.beginPath();c.arc(x,73,14,0,pi*2);c.fillStyle='#dc2145';c.fill()}
  });
  // The hanging scoreboard and the corresponding floor monitor share a texture.
  const display=texture(1024,432,()=>{});
  let last='';
  function scoreboard(scores=[0,0],turn=0){
    const key=[...scores,turn].join('/');
    if(last===key)return;
    last=key;
    const c=display.image.getContext('2d');
    c.fillStyle='#050e20';c.fillRect(0,0,1024,432);
    c.fillStyle='#b21940';c.fillRect(0,0,1024,66);
    c.textAlign='left';c.fillStyle='#ffffff';c.font='bold 33px Arial';
    c.fillText('S H E F F I E L D',43,46);
    c.textAlign='right';c.fillText('DEEP SNOOKER',979,46);
    for(let k=0;k<2;k++){
      const y=78+174*k;
      const g=c.createLinearGradient(0,y,0,y+162);
      g.addColorStop(0,'#284578');g.addColorStop(1,'#102a54');
      c.fillStyle=g;c.fillRect(10,y,1004,162);
      if(turn===k){c.fillStyle='#ffc965';c.fillRect(10,y,15,162)}
      c.fillStyle='#d9e9ff';c.textAlign='left';c.font='bold 78px Arial';c.fillText('PLAYER  '+(k+1),64,y+108);
      c.fillStyle='#faf7ed';c.textAlign='right';c.font='bold 124px Arial';c.fillText(String(scores[k]),956,y+124)
    }
    display.needsUpdate=true
  }
  // The side of the lighting raft shows a plan of the current lie. Draw
  // from the displayed pose so seeking, slow motion and export agree.
  const plan=texture(512,224,()=>{});
  let drawn='';
  function relay(balls,color){
    const key=Object.entries(balls).map(([id,p])=>id+Math.round(p[0]*100)+','+Math.round(p[1]*100)).join('|');
    if(key===drawn)return;
    drawn=key;
    const c=plan.image.getContext('2d');
    c.fillStyle='#091221';c.fillRect(0,0,512,224);
    c.fillStyle='#8e2536';c.fillRect(40,0,432,224);
    c.fillStyle='#291c18';c.fillRect(55,7,402,210);
    c.fillStyle='#20805a';c.fillRect(66,17,380,190);
    c.strokeStyle='#ebebdcac';c.beginPath();c.moveTo(145,17);c.lineTo(145,207);
    c.moveTo(145,80);c.arc(145,112,32,-pi/2,-1.5*pi,true);c.stroke();
    for(const x of [66,256,446])for(const y of [17,207]){
      c.fillStyle='#0b0f10';c.beginPath();c.arc(x,y,7,0,2*pi);c.fill()
    }
    for(const [id,[z,x]] of Object.entries(balls)){
      c.fillStyle=color(id);c.beginPath();c.arc(66+x*106.47,17+z*106.86,3.3,0,2*pi);c.fill()
    }
    plan.needsUpdate=true
  }
  scoreboard();
  return {board,badge,display,plan,scoreboard,relay}
}

// A small set of shared forms, fitted in the local coordinates of each seat.
// The audience has its own seed so changing upholstery never moves a spectator.
function spectators({put}){
  let seed=2449;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const pick=a=>a[Math.floor(random()*a.length)];
  // Split by visibly separate seating blocks. A phone looking down the
  // cue towards the entrance can frustum-cull most of the audience.
  const sections=Array.from({length:5},()=>new T.MeshLambertMaterial({name:'Sheffield audience'}));
  // Sections are height, half width, half depth and forward shift. Use the
  // same outline for a whole tier instead of allocating geometry per person.
  function form(rows,n=8){
    const v=[],idx=[];
    for(const [y,x,d,z=0] of rows)for(let j=0;j<n;j++){
      const a=j*2*pi/n,i=v.length/3,next=i+1-(j===n-1?n:0);
      v.push(x*Math.sin(a),y,z+d*Math.cos(a));
      if(i>=n)idx.push(i-n,next-n,i,i,next-n,next)
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(v,3));
    g.setIndex(idx);g.computeVertexNormals();return g
  }
  const coat=form([[0,.126,.088],[.12,.167,.119],[.28,.154,.107],[.414,.196,.109],
    [.477,.166,.082],[.507,.069,.061],[.51,0,0]]);
  const head=form([[0,0,0,.051],[.016,.044,.047,.037],[.077,.073,.081,.009],
    [.116,.076,.088,.001],[.177,.075,.081],[.206,.054,.064],[.222,0,0]],10);
  const hair=form([[0,.079,.064,-.03],[.046,.085,.095],[.086,.069,.084],
    [.106,.046,.06],[.119,0,0]],10);
  const limb=new T.SphereGeometry(.5,7,4),up=new T.Vector3(0,1,0);
  const rotation=(pitch,yaw,roll)=>new T.Quaternion().setFromEuler(new T.Euler(pitch,yaw,roll,'YXZ'));
  const cloth=[0x181b20,0x222332,0x375169,0x2b2a32,0x433c3d,0x172b47,0x312426,0x323444,
    0x703838,0x4b5263,0x151725,0x334744,0x211f21,0x643042,0x212939,0x887d74,0x243856];
  const faces=[0xeac2a5,0xd9a17b,0xc99771,0xe3b096,0xc18b6f,0x9c624a,0x784935,0xd4a392];
  const cuts=[0x48372b,0x1b1415,0x1c191c,0x6e5241,0xa29990,0x2d2527,0x43231b,0xceb288];
  return (y,row,x,z)=>{
    if(random()<(row<2?.024:.082))return;
    const people=sections[x< -4&&Math.abs(z)<3.1?0:(z>0?1:3)+(x>0?1:0)];
    const spot=(.5+.5*Math.sin(1.4*x-.71*z+.37*y))**3;
    const key=(.33+.38*spot)*(.42+.76*random())*Math.exp(-.23*row);
    const dye=(hex,k=1)=>{
      const c=new T.Color(hex).multiplyScalar(k*key);
      c.b+=.008+.017*spot;c.g+=.0026*spot;
      return c
    };
    const jacket=dye(pick(cloth)),skin=dye(pick(faces)),locks=dye(pick(cuts));
    const pants=dye(pick(cloth),.39),shirt=dye(pick([0xe0d8c6,0x86766d,0xc7cbd1,0x545a75,0x7894aa]),.67);
    const lean=random()*.38-.12,side=random()*.12-.06,scale=.89+.22*random();
    const base=y+.524,shift=.022+random()*.056;
    const hx=.51*side,hy=base+.541*scale-.10*Math.abs(lean),hz=shift+.53*lean+.032;
    const turn=(random()-.5)*.72,pitch=.05+.031*row+.17*(random()-.5);
    const q=rotation(pitch,turn,(random()-.5)*.23);
    const limbBetween=(start,end,width,color)=>{
      const v=new T.Vector3(...end).sub(new T.Vector3(...start));
      const len=v.length()+width*.55;
      put(limb,...start.map((p,k)=>(p+end[k])/2),width,len,width,color,people,
        new T.Quaternion().setFromUnitVectors(up,v.normalize()))
    };
    put(coat,0,base,shift,.93+.16*random(),scale,1,jacket,people,rotation(lean,.23*(random()-.5),-side));
    put(limb,hx,hy-.033,hz-.028,.114,.18,.11,skin,people);
    const feature=(g,offset,w,h,d,c)=>{
      const v=new T.Vector3(...offset).applyQuaternion(q);
      put(g,hx+v.x,hy+v.y,hz+v.z,w,h,d,c,people,q)
    };
    feature(head,[0,0,0],.94+.16*random(),1,1,skin);
    if(row<4)feature(limb,[0,.079,.089],.032,.052,.034,skin);
    if(random()<.83){
      feature(hair,[0,.115+.031*random(),-.012],1.02,.9+.25*random(),1.06,locks);
      if(random()<.29)feature(limb,[0,.045,-.066],.19,.298,.122,locks);
    }
    const glasses=random()<.28,fold=random()<.46,open=random()<.56;
    for(const s of [-1,1]){
      if(row<4){
        feature(limb,[.074*s,.085,-.004],.027,.057,.034,skin);
        feature(limb,[.034*s,.102,.082],glasses?.063:.044,glasses?.029:.016,.018,
          glasses?pants:skin.clone().multiplyScalar(.31))
      }
      if(open)limbBetween([hx+s*.061,hy-.056,hz+.032],[hx,hy-.183,hz+.048-lean*.141],.03,shirt);
      const elbow=[s*.189,base+.155,shift+.112+lean*.23];
      const palm=[s*(fold?-.083:.063),base+(fold?.235:.103),shift+(fold?.17+.24*lean:.237)];
      limbBetween([hx+s*.148,hy-.111,shift+.399*lean],elbow,.111,jacket);
      limbBetween(elbow,palm,.094,jacket);
      put(limb,...palm,.088,.056,.074,skin,people);
      // The front row is seen through gaps at the player entrance.
      if(!row){
        const knee=[s*.116,base+.034,.386];
        limbBetween([s*.094,base+.033,.03],knee,.151,pants);
        limbBetween(knee,[s*.099,y+.055,.309],.116,pants)
      }
    }
  }
}

function audience(kit){
  const {at,box,round,rod,tube,texture,rng,light,brass}=kit;
  const person=spectators(kit);
  const seat=new T.MeshStandardMaterial({roughness:.85,map:texture(128,152,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,'#f9f9ff');g.addColorStop(.27,'#daddff');g.addColorStop(.7,'#c2c3ed');g.addColorStop(1,'#4d4558');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    c.strokeStyle='#2d202777';c.lineWidth=2;
    c.beginPath();c.roundRect(7,7,w-14,h-14,17);c.stroke();
    for(let j=0;j<3500;j++){c.fillStyle='#ffebcc18';c.fillRect(rng()*w,rng()*h,1,1)}
  })});
  // Fixed side blocks and raked quarter-circle rows around the camera end.
  const rise=.348,tread=.77;
  for(let row=0;row<8;row++){
    const y=-.657+row*rise,r=2.72+tread*row;
    function chair(x,z,yaw,width,aisle){
      at(x,z,yaw);
      box(0,y-.272,0,width+.025,.54,.812,0x101428);
      if(aisle){
        box(0,y+.082,-.20,width,.173,.397,0x24283b);
        for(let j=0;j<2;j++){
          box(0,y+j*.174,.393-.406*j,width,.021,.053,0x8c938e,brass);
          box(0,y+j*.174-.008,.418-.406*j,width*.38,.015,.012,0xe8b15d,light)
        }
        return
      }
      person(y,row,x,z);
      const tint=new T.Color(0xc06136).multiplyScalar((.79+.26*rng())*Math.exp(-.24*row));
      box(0,y+.195,0,.18,.39,.23,black);
      box(0,y+.476,.035,.474,.112,.419,tint);
      round(0,y+.735,-.187,.483,.612,.144,0x2d1d2c,undefined,-.132);
      round(0,y+.734,-.128,.453,.584,.11,tint,seat,-.132);
      box(0,y+.959,-.094,.066,.019,.013,0xaf945e,brass);
      for(const s of [-1,1]){
        box(s*.24,y+.475,-.02,.038,.308,.072,0x11101c);
        box(s*.24,y+.644,.022,.055,.049,.399,0x322430)
      }
    }
    for(const s of [-1,1]){
      for(let j=0;j<14;j++)chair(-2.96+(j+.5)*.52,s*(1.49+r),s<0?0:pi,.52,j===10||j===11);
      const n=Math.round((r+.12)*pi/1.07);
      for(let j=0;j<n;j++){
        const a=pi*(j+.5)/(2*n);
        chair(-2.96-Math.sin(a)*r,s*(1.49+Math.cos(a)*r),s<0?a:pi-a,(r+.43)*pi/(2*n),j<2)
      }
    }
    for(let j=-3;j<3;j++)chair(-2.96-r,(j+.5)*.5,pi/2,.5,false)
  }
  // Rails slope along the stepped aisles. Post centres align to actual treads.
  for(const side of [-1,1]){
    at(0,side*4.21,side>0?pi:0);
    for(const centre of [-3.48,2.76])for(const edge of [-.49,.49]){
      const x=-side*(centre+edge);
      for(let j=0;j<8;j++)tube(x,-.23+rise*j,-tread*j,.022,.86,steel);
      for(const h of [.2,-.145])rod([x,h,0],[x,h+7*rise,-7*tread],.025,steel)
    }
  }
}

function broadcastCamera({at,box,round,rod,ball,tube,light,brass,flare},x,z,angle){
  at(x,z,angle);
  const dark=0x292f39,metal=0x68727e;
  for(let j=0;j<3;j++){
    const dx=.308*Math.sin(j*2*pi/3),dz=.308*Math.cos(j*2*pi/3);
    rod([0,-.694,0],[dx,-.775,dz],.031,metal);
    ball(dx,-.782,dz,.057,black)
  }
  for(const [y,r,h,col] of [[-.583,.111,.293,dark],[-.25,.068,.398,steel],[-.052,.149,.042,black],[.024,.082,.132,metal]])
    tube(0,y,0,r,h,col);
  round(0,.209,-.028,.265,.245,.55,dark);
  for(const s of [-1,1]){
    box(.184*s,.247,.201,.056,.092,.152,steel,brass);
    rod([s*.169,.249,.22],[s*.224,.249,.22],.036,black)
  }
  box(0,.308,.143,.419,.027,.066,metal,brass);
  box(0,.247,.203,.324,.309,.226,black);
  box(0,.249,.327,.338,.33,.038,metal,brass);
  box(0,.249,.35,.31,.303,.015,0x080a0f);
  for(const [front,r,col] of [[.368,.139,black],[.386,.113,steel],[.399,.1,0x07131d],[.406,.073,0x203852]]){
    rod([0,.249,front-.021],[0,.249,front],r,col)
  }
  // Matte box, concentric focus rings, coated front element and side EVF.
  for(const s of [-1,1]){
    box(.158*s,.249,.394,.012,.31,.083,black);
    box(0,.249+.15*s,.393,.33,.01,.088,black);
    for(const y of [.117,.372])ball(.135*s,y,.36,.006,metal,brass);
    rod([s*.129,.389,.135],[s*.075,.464,-.023],.008,steel)
  }
  for(const [r,z,col] of [[.065,.41,0x111b26],[.048,.415,0x263943],[.042,.417,0x05111d]])
    rod([0,.249,z-.007],[0,.249,z],r,col,brass);
  ball(-.037,.288,.417,.009,0x7996b9,light);
  ball(.022,.214,.417,.005,0x619990,light);
  box(.157,.272,-.148,.054,.101,.138,dark);
  for(let j=0;j<4;j++)ball(.181,.249+.017*j,-.112,.006,j===1?0xe9b548:metal);
  round(0,.42,-.168,.318,.219,.078,dark,undefined,.22);
  box(0,.535,-.138,.065,.026,.034,0xef4437,light);
  flare(0,.552,-.1,.2,.14,0xff220a);
  for(const s of [-1,1]){
    rod([s*.14,.153,-.16],[s*.25,-.088,-.53],.014,metal);
    for(let i=0;i<6;i++)box(.136*s,.176+.018*i,-.108,.006,.008,.177,0x090b0e)
  }
  for(let j=0;j<10;j++){
    const path=t=>[.098+.124*Math.sin(pi*t),.155-.98*t,-.26-.22*t];
    rod(path(j/10),path((j+1)/10),.008,black)
  }
}
function stageEnd({at,box,round,tube,print,texture,brass,light,flare,rod,ball},art){
  // A recessed entrance with two glazed commentary booths and return monitors.
  at(5.96,0,-pi/2);
  const pane=side=>texture(768,256,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,h);
    for(const [t,col] of [[0,'#0c1322'],[.24,'#29344a'],[.28,'#394254'],[.34,'#192438'],[.72,'#13172a'],[1,'#363541']])g.addColorStop(t,col);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let j=0;j<23;j++){
      const x=(side>0?54:673)+j%4*14,y=91+17*Math.floor(j/4);
      c.fillStyle=j%7?'#849eaf70':'#ff7845aa';c.fillRect(x,y,7,3)
    }
    for(const x of side>0?[255,527]:[135,458]){
      c.save();c.translate(x,158+x%13);c.rotate(.16*Math.sin(x));
      c.fillStyle='#0b0e18';c.beginPath();c.ellipse(3,46,72,52,0,0,pi*2);c.fill();
      const skin=c.createLinearGradient(-25,10,25,-58);
      skin.addColorStop(0,'#817365');skin.addColorStop(.49,'#493c39');skin.addColorStop(1,'#191d23');
      c.fillStyle=skin;c.beginPath();c.ellipse(0,-28,27,36,-.12,0,pi*2);c.fill();
      c.fillStyle='#141621';c.beginPath();c.ellipse(-5,-53,28,19,-.25,0,pi*2);c.fill();
      c.strokeStyle='#090d1a';c.lineWidth=7;c.beginPath();c.arc(0,-35,32,pi,2*pi);c.stroke();
      c.fillRect(-34,-38,12,27);c.fillRect(22,-38,12,27);
      c.fillRect(-20,-28,36,4);c.fillRect(-13,-7,20,3);
      c.strokeStyle='#777888';c.lineWidth=2;c.beginPath();c.moveTo(-30,-16);c.lineTo(-7,1);c.stroke();
      c.restore()
    }
    for(const u of side>0?[137,246,447,565]:[28,134,325,455,537]){
      c.fillStyle='#080e16';c.fillRect(u,180,101,68);
      c.fillStyle=u%2?'#2b444e':'#253249';c.fillRect(u+6,185,89,55);
      for(let j=0;j<5;j++){c.fillStyle='#84abe666';c.fillRect(u+18,194+j*8,47+j*3,3)}
      c.fillStyle='#f9844b';c.fillRect(u+12,182,4,2)
    }
    c.save();c.transform(1,0,-.43,1,0,0);
    for(let x=0;x<w+120;x+=145){c.fillStyle='#dbe9fa09';c.fillRect(x,0,80,h)}
    c.restore();
    for(let i=0;i<14;i++){c.fillStyle='#dfebff49';c.fillRect(18+55*i,19,47,6)}
    c.fillStyle='#090b12';c.fillRect(0,h-24,w,24)
  });
  box(0,1.84,-1.19,23,6,.21,0x060813);
  box(0,2.94,0,11,2.4,.36,navy);
  for(const s of [-1,1]){
    box(s*2.96,.46,0,4.62,2.61,.33,0x111928);
    for(let j=0;j<4;j++)box(s*(.68+.055*j),.615,.192+j*.04,.045,2.49,.076,0x313e56,brass);
    box(s*.662,.55,.19,.024,2.34,.033,0xff4d37,light);
    box(s*.935,.352,.353,.012,.856,.028,0xff4339,light);
    for(let j=0;j<10;j++)flare(s*.661,-.42+j*.224,.244,.35,.63,0xa81909);
    box(s*1.985,1.22,.195,2.37,.853,.122,0x090d18);
    print(s*1.985,1.22,.259,2.265,.742,pane(s),0xbec7e2);
    box(s*1.99,1.22,.281,.032,.81,.033,black);
    box(s*1.99,.8,.27,2.39,.034,.16,steel,brass);
    for(const j of [-1,1])box(s*1.99+.514*j,.775,.206,.524,.011,.046,0x71899c,light);
    // Cantilevered monitors, illuminated rails and fluted black surrounds.
    box(s*1.999,.362,.243,2.08,.807,.119,0x17161e);
    for(let j=0;j<28;j++)box(s*(1.002+j*.074),.362,.31,.032,.802,.034,0x28202c,brass);
    box(s*1.998,.727,.349,2.072,.022,.042,0xff5842,light);
    box(s*1.998,.747,.358,2.07,.005,.042,0xffd0a0,light);
    for(let j=0;j<9;j++)flare(s*(1.045+j*.236),.718,.382,.64,.27,0xb7290d);
    box(s*1.718,.365,.381,1.444,.657,.117,0x080910);
    box(s*1.718,.365,.443,1.391,.606,.012,steel,brass);
    print(s*1.718,.365,.452,1.369,.583,s>0?art.plan:art.display,0xfdfafa);
    ball(s*1.718+.656,.057,.452,.005,0x6ac2ff,light);
    // Scalloped drapery and blue foot lights in the wings.
    for(let j=0;j<27;j++)tube(s*(3.26+j*.113),1.32,.241+.052*Math.sin(j*1.46),.089,4.31,0x243469,0);
    for(let j=0;j<3;j++){
      box(s*(3.31+j*.94),.835,.396,.016,3.25,.029,0x315cc9,light);
      flare(s*(3.31+j*.94),-.34,.49,1.24,3.46,0x174ce7)
    }
    // Leather player chair with piping, side table, water and cue rest.
    const x=s*2.534;
    round(x,-.412,1.35,.738,.154,.663,0x222738);
    round(x,.031,1.066,.719,1.023,.151,0x141927,undefined,-.135);
    round(x,.054,1.152,.64,.783,.123,0x372f35,undefined,-.135);
    round(x,.434,1.097,.536,.17,.148,0x2e242c);
    for(let j=-2;j<=2;j++)round(x+j*.11,.033,1.183,.109,.685,.092,0x302832,undefined,-.135);
    for(const side of [-1,1]){
      round(x+.293*side,.044,1.182,.103,.727,.158,0x241f2b,undefined,-.135);
      rod([x+.26*side,-.318,1.302],[x+.26*side,.392,1.204],.004,0x846b61)
    }
    for(const j of [-1,1]){
      round(x+j*.362,-.224,1.344,.093,.41,.728,0x212637);
      round(x+j*.364,-.018,1.356,.102,.046,.729,0x343849);
      for(const k of [-1,1])tube(x+j*.302,-.673,1.35+k*.256,.022,.339,steel)
    }
    const tableX=x-.682*s;
    box(tableX,-.576,1.361,.496,.53,.54,navy);
    box(tableX,-.294,1.361,.532,.04,.568,steel,brass);
    for(const [y,r,h,col] of [[-.166,.038,.216,0x69889c],[-.035,.018,.056,0x96c1dd],[-.005,.022,.021,0x216aa2],[-.152,.039,.054,0xeeeeeb]])
      tube(tableX,y,1.275,r,h,col);
    for(let k=0;k<6;k++)tube(tableX,-.217+.014*k,1.275,.039,.004,0x476c83);
    tube(tableX+.092,-.211,1.459,.037,.125,0x94a8b2);
    tube(tableX+.092,-.147,1.459,.038,.005,0xbbc3c6);
    tube(tableX+.092,-.145,1.459,.035,.003,0x36404b);
    box(tableX,-.268,1.523,.104,.013,.061,0x883633);
    box(tableX-.065*s,-.272,1.426,.026,.029,.026,0x487db1);
    rod([x+s*.512,-.82,1.62],[x+s*.442,.63,1.28],.009,0xc99856)
  }
  for(let i=0;i<4;i++){
    const j=i*.252;
    box(0,-.771+.146*i,1.19-j,1.272,.151,.26,0x262c40);
    box(0,-.701+.146*i,1.315-j,1.24,.016,.018,0xc3d4e7,light)
  }
  // Stagger the curtains and reveal a short, warm backstage passage.
  box(0,.704,-1.02,1.4,2.12,.039,0x181622);
  for(const s of [-1,1]){
    for(let i=0;i<9;i++)
      tube(s*(.242+i*.055),.692,-.19+.06*Math.sin(i*1.35),.042,1.93,0x251e31);
    box(s*.27,.692,-.628,.1,1.93,.67,black);
    box(s*.213,.692,-.713,.016,1.93,.025,0x9c684b,light);
  }
  for(let i=0;i<3;i++)box(0,.136*i-.224,-.264*i-.242,.535,.018,.028,0x625251,light);
  box(0,1.61,-.651,.447,.043,.073,0xffdeb4,light);
  flare(0,1.54,-.65,1.12,1.48,0xc58f56);
  box(0,1.969,.125,3.32,.605,.29,black);
  print(0,1.969,.28,3.21,.499,art.badge);
  for(const s of [-1,1])for(let j=0;j<3;j++){
    box(s*(2.98+.162*j),1.94,.245,.132,.092,.076,0xfff6e5,light);
    flare(s*(2.98+.162*j),1.94,.31,1.64,1.3,0xffeddb)
  }
}

function overhead({at,tube,box,rod,print,flare,light,shade},art){
  // The screen rig shares the main diffuser's visibility at high angles.
  for(const s of [-1,1]){
    for(const y of [1.49,1.698])tube(0,y,s*.649,.025,3.61,steel,pi/2);
    for(let j=0;j<18;j++)rod([j*.2-1.8,1.49+.208*(j%2),s*.649],[(j+1)*.2-1.8,1.698-.208*(j%2),s*.649],.011,steel);
    for(const x of [-1.53,-.59,.59,1.53]){
      tube(x,1.422,s*.756,.087,.201,0x292f38);
      tube(x,1.319,s*.756,.072,.007,0xfff4df,0,light);
      flare(x,1.31,s*.756,.83,.486,0xffddb1)
    }
    for(const y of [1.49,1.698])rod([s*1.779,y,-.649],[s*1.779,y,.649],.022,steel);
    for(const z of [-.45,.45])tube(s*1.55,2.89,z,.012,2.74,black)
  }
  for(let i=0;i<4;i++){
    const a=i*pi/2,d=i%2?1.797:.707;
    at(Math.sin(a)*d,Math.cos(a)*d,a);
    box(0,1.88,0,1.37,.632,.111,black);
    print(0,1.88,.057,1.295,.548,i%2?art.display:art.plan,0xf2f5ff)
  }
  shade(lighting)
}

export function theatre(kit,rig){
  const {at,box,rod,print,light,brass,floor,texture,shade,shadow,root,flare}=kit;
  const art=graphics(texture);
  root.userData.scoreboard=art.scoreboard;root.userData.relay=art.relay;
  floor(c=>{
    c.fillStyle='#0a1124';c.fillRect(-13,-10,26,20);
    c.save();c.scale(1.46,1);
    const g=c.createRadialGradient(0,0,0,0,0,4.48);
    for(const [t,v] of [[0,'#aaa095'],[.46,'#817975'],[.67,'#605965'],[.89,'#2b293d'],[1,'#100f1d']])g.addColorStop(t,v);
    c.fillStyle=g;c.fillRect(-5,-5,10,10);c.restore();
    for(const side of [-1,1]){
      const glow=c.createLinearGradient(0,side*3.51,0,side*2.25);
      glow.addColorStop(0,'#b426207d');glow.addColorStop(.38,'#9d312630');glow.addColorStop(1,'#8f152200');
      c.fillStyle=glow;c.fillRect(-2.95,side*3.51,6.52,-1.26*side)
    }
    // Narrow penumbras at the floor junctions and casters. Rotate each
    // gradient to follow its length rather than darkening the whole edge.
    for(const s of [-1,1]){
      shadow(c,4.58,2.47*s,.91,.84,.98);shadow(c,4.58,1.852*s,.52,.49,.93);
      for(const dx of [-.26,.26])for(const dz of [-.302,.302])
        shadow(c,4.61+dx,2.534*s+dz,.112,.094,.95);
      shadow(c,.21,3.495*s,5.94,.353,.9);
      shadow(c,4.953,2.12*s,.412,2.41,.86);
      c.save();c.translate(-3.965,2.505*s);c.rotate(s*pi/4);
      shadow(c,0,0,2.12,.311,.94);c.restore();
      for(const [x,z,yaw] of [[4.08,s*3.43,-pi/2-s*.629],[-3.98,s*2.37,pi/2+s*.51]]){
        shadow(c,x,z,.77,.632,.98);
        for(let j=0;j<3;j++){
          const a=yaw+j*2*pi/3;
          shadow(c,x+.308*Math.sin(a),z+.308*Math.cos(a),.119,.106,.98)
        }
      }
    }
    shadow(c,-4.965,0,.32,2.86,.91);
    shadow(c,4.911,0,.376,1.15,.91)
  });
  const fascia=(x,z,yaw,w,alt=false)=>{
    at(x,z,yaw);
    box(0,-.417,0,w,.847,.168,navy);
    box(0,.005,.012,w,.052,.22,0x352a33,brass);
    box(0,.027,.107,w,.014,.022,0xff7961,light);
    box(0,.037,.106,w,.005,.026,0xffded0,light);
    box(0,-.043,.09,w,.013,.019,0xe5382b,light);
    for(let j=0;j<9;j++)flare(w*((j+.5)/9-.5),.036,.122,.86,.191,0x902311);
    box(0,-.668,.088,w,.044,.078,steel,brass);
    box(0,-.777,.089,w,.016,.019,0xb92333,light);
    for(const s of [-1,1]){
      box(s*(w/2-.01),-.348,.102,.02,.578,.028,0x15131c);
      for(const y of [-.58,-.119])box(s*(w/2-.01),y,.121,.008,.037,.008,steel,brass)
    }
    print(0,-.348,.087,w-.041,.565,alt?art.badge:art.board,0xdde2fb)
  };
  for(const s of [-1,1]){
    fascia(-1.316,s*3.51,s>0?pi:0,3.31);
    fascia(1.994,s*3.51,s>0?pi:0,3.31,true);
    fascia(-3.965,s*2.505,s>0?pi*.75:pi*.25,2.843);
    fascia(4.998,s*2.11,-pi/2,2.836);
    broadcastCamera(kit,4.08,s*3.43,-pi/2-s*.629);
    broadcastCamera(kit,-3.98,s*2.37,pi/2+s*.51)
  }
  fascia(-4.97,0,pi/2,3.012,true);
  audience(kit);
  stageEnd(kit,art);
  overhead(rig,art);
  at();
  box(0,4.28,0,25,.18,20,0x07091b);
  for(const s of [-1,1]){
    box(s*11.96,1.77,0,.14,6,20,0x0a0e19);
    box(0,1.71,s*9.71,25,6,.1,0x090d18);
    for(const h of [2.96,3.22])rod([-7,h,s*3.62],[6,h,s*3.62],.025,steel);
    for(let i=0;i<3;i++){
      const x=-8.1+i*.393;
      box(x,3.37,s*2.4,.25,.237,.292,black);
      box(x+.134,3.344,s*2.4,.037,.17,.169,0xcfc9ff,light);
      flare(x+.172,3.32,s*2.4,1.9,1.6,0x5542ac)
    }
    for(let j=-10;j<=9;j++){
      const x=j*.65;
      rod([x,2.96,s*3.62],[x+.65,3.22,s*3.62],.016,steel);
      if(j%3)continue;
      box(x,2.82,s*3.62,.312,.29,.322,black);
      box(x,2.74,s*3.45,.222,.089,.03,0xa0baf6,light);
      flare(x,2.74,s*3.41,2.48,2.22,0x346199)
    }
  }
  shade(lighting)
}
