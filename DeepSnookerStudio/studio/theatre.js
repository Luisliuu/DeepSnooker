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
  vec3 wash=vec3(.074,.089,.155)+vec3(.43,.45,.55)*spill+vec3(.05,.095,.39)*blue;
  wash+=vec3(.72,.66,.56)*key+vec3(.36,.41,.55)*up*spill;
  outgoingLight*=wash*trough;
  outgoingLight+=vec3(.014,.044,.112)*rim*(.27+.7*spill);
  outgoingLight+=vec3(.009,.022,.09)*blue*(.18+.74*up);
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
    c.textAlign='center';c.fillStyle='#fffaf4';c.font='italic bold 135px Georgia, serif';
    c.fillText('DeepSnooker',w/2,171)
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

function audience({at,box,round,rod,tube,print,texture,rng,light,brass}){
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
          box(0,y+j*.174-.008,.418-.406*j,width*.69,.013,.012,0xe2c18a,light)
        }
        return
      }
      const tint=new T.Color(0x89273f).multiplyScalar((.83+.32*rng())*Math.exp(-.24*row));
      box(0,y+.195,0,.18,.39,.23,black);
      round(0,y+.476,.035,.474,.112,.419,tint);
      round(0,y+.735,-.187,.483,.612,.144,0x2d1d2c,undefined,-.132);
      round(0,y+.734,-.128,.453,.584,.11,tint,seat,-.132);
      box(0,y+.959,-.094,.066,.019,.013,0xaf945e,brass);
      for(const s of [-1,1]){
        box(s*.24,y+.475,-.02,.038,.308,.072,0x11101c);
        round(s*.24,y+.644,.022,.055,.049,.399,0x322430)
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
  ball(-.024,.293,.408,.016,0x7996b9,light);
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
function stageEnd({at,box,round,tube,print,texture,brass,light,flare,rod},art){
  // A recessed entrance with two glazed commentary booths and return monitors.
  at(5.96,0,-pi/2);
  const pane=texture(768,256,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,h);
    for(const [t,col] of [[0,'#0c1322'],[.24,'#29344a'],[.28,'#394254'],[.34,'#192438'],[.72,'#13172a'],[1,'#363541']])g.addColorStop(t,col);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(const u of [105,220,527]){
      c.fillStyle='#080e16';c.fillRect(u,158,102,68);
      c.fillStyle='#28436a';c.fillRect(u+6,163,90,55);
      for(let j=0;j<5;j++){c.fillStyle='#84abe691';c.fillRect(u+18,172+j*8,51+j*3,4)}
    }
    for(let i=0;i<14;i++){c.fillStyle='#dfebff23';c.fillRect(18+55*i,19,47,6)}
    c.fillStyle='#090b12';c.fillRect(0,h-24,w,24)
  });
  box(0,1.84,-1.19,23,6,.21,0x060813);
  box(0,2.94,0,11,2.4,.36,navy);
  for(const s of [-1,1]){
    box(s*2.96,.46,0,4.62,2.61,.33,0x111928);
    for(let j=0;j<4;j++)box(s*(.68+.055*j),.615,.192+j*.04,.045,2.49,.076,0x313e56,brass);
    box(s*.662,.55,.19,.018,2.34,.033,0x95b7fc,light);
    flare(s*.69,1.68,.31,.34,.51,0x4383ff);
    box(s*1.985,1.22,.195,2.37,.853,.122,0x090d18);
    print(s*1.985,1.22,.259,2.265,.742,pane);
    box(s*1.99,1.22,.281,.032,.81,.033,black);
    box(s*1.99,.8,.27,2.39,.034,.16,steel,brass);
    for(const j of [-1,1])box(s*1.99+.514*j,.775,.206,.524,.011,.046,0x71899c,light);
    box(s*1.812,.39,.243,1.16,.553,.119,black);
    print(s*1.812,.39,.304,1.101,.467,s>0?art.plan:art.display,0xd9e4ff);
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
    round(x,.054,1.152,.64,.783,.123,0x282e42,undefined,-.135);
    round(x,.434,1.097,.536,.17,.148,0x181c2a);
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
    tube(tableX+.092,-.211,1.459,.037,.125,0x94a8b2);
    rod([x+s*.512,-.82,1.62],[x+s*.442,.63,1.28],.009,0xc99856)
  }
  for(let i=0;i<4;i++){
    const j=i*.252;
    box(0,-.771+.146*i,1.19-j,1.272,.151,.26,0x262c40);
    box(0,-.701+.146*i,1.315-j,1.24,.016,.018,0xc3d4e7,light)
  }
  for(const s of [-1,1])for(let i=0;i<13;i++)
    tube(s*(.038+i*.052),.692,-.115+.026*Math.sin(i),.043,1.93,0x12192f);
  box(0,.731,-.036,.015,1.89,.017,0xc2e4ff,light);
  flare(0,.741,.062,.23,2.19,0x6683b6);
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
    for(const [t,v] of [[0,'#b4b4b3'],[.46,'#85878d'],[.67,'#646982'],[.89,'#202945'],[1,'#0e121d']])g.addColorStop(t,v);
    c.fillStyle=g;c.fillRect(-5,-5,10,10);c.restore();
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
    box(0,.005,.012,w,.052,.22,0x252d3d,brass);
    box(0,-.043,.09,w,.015,.019,0x83a2da,light);
    box(0,-.668,.088,w,.044,.078,steel,brass);
    box(0,-.777,.089,w,.023,.019,0x2351b5,light);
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
