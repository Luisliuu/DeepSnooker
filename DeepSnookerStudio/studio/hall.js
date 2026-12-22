// A working snooker centre at dusk. The bar faces the long aisle. The south
// gallery gets blue window light, the tables get individual enamel shades.
import * as T from './vendor/three.js';
const pi=Math.PI,iron=0x232427,gold=0xb48b53,wood=0x63301f,walnut=0x351e19;
const spacing=5.98,aisle=4.32;
const lighting=`
  vec2 grid=vec2(${spacing},${aisle});
  vec2 t=mod(p.xz+.5*grid,grid)-.5*grid;
  float radius=length(t*vec2(.52,1.1));
  float task=(1.-smoothstep(.42,1.5,radius))*smoothstep(-.26,.02,p.y)*(1.-smoothstep(.99,1.58,p.y));
  float bulb=min(abs(t.x),abs(abs(t.x)-1.05));
  vec3 lamp=vec3(bulb,p.y-1.235,t.y);
  float lampGlow=.133/(.086+dot(lamp,lamp));
  float wall=max((abs(p.x)-9.45),(abs(p.z)-6.85));
  float side=smoothstep(-1.69,.67,wall);
  float sky=smoothstep(2.,7.55,p.z)*smoothstep(-.71,1.45,p.y);
  float dist=abs(mod(p.x+1.6,3.2)-1.6);
  float sconce=.33/(.126+dist*dist+.65*pow(abs(p.y-.98),2.))*side;
  float bar=smoothstep(7.4,10.35,p.x)*exp(-.17*p.z*p.z);
  vec3 warm=vec3(1.,.765,.494)*(lampGlow+bar*1.27+sconce);
  vec3 skyLight=vec3(.17,.36,.72)*sky;
  vec3 bounce=vec3(.17,.18,.237)+vec3(.19,.182,.134)*up;
  float occlusion=.27+.73*smoothstep(-.87,-.42,p.y);
  outgoingLight*=(warm+skyLight+bounce+vec3(1.,.95,.82)*task*(.36+1.58*up))*occlusion;
  outgoingLight+=vec3(.066,.035,.015)*rim*(.19+lampGlow+.23*side);
  outgoingLight+=vec3(.012,.026,.054)*rim*(sky+.34);
`;

function surfaces({texture,rng}){
  const brick=texture(1024,512,(c,w,h)=>{
    c.fillStyle='#382b24';c.fillRect(0,0,w,h);
    for(let i=0;i<18;i++)for(let j=-1;j<9;j++){
      const x=(j+i%2*.5)*114,y=i*28.44;
      c.fillStyle=['#704538','#875443','#614138','#643d35','#7e5042'][Math.floor(rng()*5)];
      c.fillRect(x,y,111,25);
      c.fillStyle='#dac3ae44';c.fillRect(x,y,111,1.4);
      c.fillStyle='#140d0c79';c.fillRect(x,y+23,111,3)
    }
    for(let j=0;j<160000;j++){c.fillStyle=rng()>.5?'#ffcea72b':'#2b160f46';c.fillRect(rng()*w,rng()*h,rng()*4,1.5)}
    const g=c.createLinearGradient(0,0,0,h);
    for(const [t,color] of [[0,'#08070bdc'],[.44,'#070a1614'],[.76,'#08070b28'],[1,'#08070bbf']])g.addColorStop(t,color);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(const x of [0,w]){
      c.save();c.translate(x,h*.716);c.scale(1,.86);
      const halo=c.createRadialGradient(0,0,0,0,0,392);
      for(const [t,col] of [[0,'#ffb260aa'],[.26,'#ffb45648'],[1,'#d7904500']])halo.addColorStop(t,col);
      c.fillStyle=halo;c.fillRect(-400,-410,800,820);c.restore()
    }
  });
  function city(seed){
    return texture(480,512,(c,w,h)=>{
      const g=c.createLinearGradient(0,0,0,h);
      for(const [t,color] of [[0,'#18263d'],[.46,'#576e8f'],[.68,'#986859'],[1,'#19141b']])g.addColorStop(t,color);
      c.fillStyle=g;c.fillRect(0,0,w,h);
      for(let i=0;i<24;i++){
        const x=i*22,y=242+74*Math.sin(i*.826+seed)+rng()*101;
        c.fillStyle=i%2?'#132039b8':'#283041bd';c.fillRect(x,y,52,h);
        for(let j=0;j<8;j++)for(let k=0;k<3;k++){
          c.fillStyle=rng()>.68?'#ffca86ce':'#0f1d2e7e';c.fillRect(x+k*14,y+13+j*24,6,11)
        }
      }
      c.filter='blur(2.8px)';c.drawImage(c.canvas,0,0);c.filter='none';
      for(let j=0;j<4;j++){c.fillStyle='#fff8c424';c.beginPath();c.ellipse(56+j*122,118,.045*w,9,0,0,pi*2);c.fill()}
      for(let j=0;j<400;j+=11){c.fillStyle='#12162271';c.fillRect(0,j,w,3)}
      const v=c.createRadialGradient(w/2,h/2,125,w/2,h/2,320);
      v.addColorStop(0,'#0c102000');v.addColorStop(1,'#080c13db');c.fillStyle=v;c.fillRect(0,0,w,h)
    })
  }
  const joinery=texture(768,192,(c,w,h)=>{
    c.fillStyle='#997959';c.fillRect(0,0,w,h);
    for(let j=0;j<1600;j++){
      c.strokeStyle=rng()>.5?'#3a1b1324':'#f8dca225';c.beginPath();
      const y=h*rng();c.moveTo(0,y);c.bezierCurveTo(234,y+12,516,y-9,w,y);c.stroke()
    }
  });
  const woodgrain=new T.MeshStandardMaterial({map:joinery,roughness:.44});
  const upholstery=new T.MeshStandardMaterial({roughness:.49,map:texture(128,182,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,0);
    for(const [t,v] of [[0,'#42373a'],[.17,'#d5bdb2'],[.4,'#ffefe0'],[.77,'#e1c7b9'],[1,'#584a41']])g.addColorStop(t,v);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    c.strokeStyle='#dcb4979f';c.strokeRect(7,6,114,170)
  })});
  const score=texture(768,336,(c,w,h)=>{
    c.fillStyle='#261311';c.fillRect(0,0,w,h);
    c.strokeStyle='#af8654';c.lineWidth=3;c.strokeRect(8,8,w-16,h-16);
    c.fillStyle='#ffe1a6';c.textAlign='center';c.font='bold 26px Georgia';c.fillText('D E E P   S N O O K E R',w/2,45);
    for(let i=0;i<4;i++){
      const y=92+i*65;
      c.fillStyle=i%2?'#957452':'#dbb57f';c.fillRect(38,y,690,14);
      for(let j=0;j<=50;j++){
        c.fillStyle='#181421';c.fillRect(53+j*13,y,2,j%5?6:12);
        if(j%5===0){c.font='bold 18px Arial';c.fillStyle='#f5ebc7';c.fillText(String(j),53+j*13,y-6)}
      }
      c.fillStyle=i<2?'#ffe5bf':'#ba2523';c.fillRect(87+i*71,y-13,11,38)
    }
  });
  const posters=['THE BREAK','BLACK BALL','SNOOKER'].map((label,i)=>texture(288,396,(c,w,h)=>{
    c.fillStyle=['#e4bf92','#193f3d','#b65b41'][i];c.fillRect(0,0,w,h);
    c.fillStyle=i===2?'#ffd598':'#112523';c.fillRect(12,12,w-24,h-24);
    c.fillStyle=['#b84e36','#467267','#b95635'][i];c.fillRect(19,19,w-38,260);
    c.save();c.translate(150,150);c.rotate(i*.43+.48);
    for(const [x,y,r,col] of [[0,0,68,i===1?'#151625':'#8a171b'],[72,72,33,'#ffe6bf'],[-53,-63,16,'#ffc558']]){
      c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,pi*2);c.fill()
    }
    c.fillStyle='#f1d699';c.fillRect(-5,-153,7,202);c.restore();
    c.fillStyle=i===2?'#402226':'#fddda1';c.textAlign='center';c.font='bold 33px Georgia';c.fillText(label,w/2,333);
    c.font='15px Arial';c.fillText('F R I D A Y    •    1 9   3 0',w/2,359)
  }));
  return {score,brick,posters,woodgrain,upholstery,windows:[city(0),city(2.5),city(4.3)]}
}

function saloon({at,box,round,rod,tube,flare,ball,print,texture,rng,light,brass},m){
  at(10.53,0,-pi/2);
  const label=texture(1280,194,(c,w,h)=>{
    c.fillStyle='#122222';c.fillRect(0,0,w,h);c.lineWidth=3;c.strokeStyle='#ca9252';
    c.strokeRect(9,9,w-18,h-18);
    c.fillStyle='#ffdda1';c.font='bold 94px Georgia';c.textAlign='center';c.fillText('T H E   B R E A K   R O O M',w/2,129)
  });
  box(0,1.911,.182,4.77,.806,.19,walnut);
  print(0,1.918,.283,4.65,.706,label);
  box(0,.755,.232,4.65,1.477,.203,0x230e0a);
  const mirror=texture(1320,126,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    for(const [y,col] of [[0,'#edaa64'],[.07,'#a97346'],[.47,'#503023'],[1,'#271a16']])g.addColorStop(y,col);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let i=0;i<68;i++){
      const x=i*20,h1=28+42*rng();
      c.fillStyle=['#331616ad','#12241dbc','#713310bc','#24171cb4'][i%4];
      c.fillRect(x,h-h1,15,h1);c.fillRect(x+4,h-h1-18,6,19);
      c.fillStyle='#eece9834';c.fillRect(x+3,h-h1,2,h1-12)
    }
    c.transform(1,0,-.32,1,0,0);
    for(let j=0;j<10;j++){c.fillStyle='#edd5c40e';c.fillRect(j*139,0,47,126)}
  });
  const colors=[0x425740,0x935126,0x395540,0x4f2d20,0x844020,0xb38756];
  for(let j=0;j<3;j++){
    const base=.126+j*.458;
    print(0,base+.19,.359,4.47,.43,mirror);
    box(0,base,.433,4.683,.051,.31,wood);
    box(0,base+.011,.59,4.681,.006,.008,gold,brass);
    box(0,base+.405,.504,4.48,.022,.026,0xffcf83,light);
    flare(0,base+.37,.567,5.51,.602,0xff9e57);
    for(let i=-19;i<=19;i++){
      if(rng()<.11)continue;
      const x=i*.111,h=.142+.102*rng(),r=.029+rng()*.016,col=colors[Math.floor(rng()*colors.length)];
      tube(x,base+.025+h*.5,.471,r,h,col,0,brass);
      ball(x,base+.022+h,.471,r*.94,col,brass);
      box(x-.54*r,base+.025+h*.66,.471+.82*r,.003,.58*h,.002,0xa37d50,light);
      tube(x,base+h+.064,.471,r*.41,.081,col);
      tube(x,base+h+.102,.471,r*.49,.021,gold);
      tube(x,base+.025+h*.47,.471,r+.001,h*.44,rng()<.4?0x3e2820:0xe4bf8d);
      tube(x,base+.025+h*.38,.471,r+.0014,.011,0x753b22);
      tube(x,base+.025+h*.65,.471,r+.0014,.005,gold,0,brass)
    }
  }
  for(let j=-2;j<=2;j++)box(j*1.14,.769,.493,.059,1.456,.178,walnut);
  box(0,-.363,1.196,5.8,.938,.586,0x572e23);
  box(0,.118,1.203,5.98,.107,.832,0xdba26c,m.woodgrain);
  box(0,.038,1.508,5.79,.024,.021,0xf5ac5b,light);
  for(let j=-23;j<=23;j++)box(j*.122,-.409,1.484,.026,.781,.033,wood);
  tube(0,-.684,1.703,.029,5.8,gold,pi/2);
  for(const s of [-1,1]){
    const x=s*.8;
    tube(x,.396,1.306,.045,.45,gold);
    tube(x,.598,1.31,.047,.531,gold,pi/2);
    for(const k of [-1,0,1]){
      rod([x+k*.177,.59,1.309],[x+k*.177,.5,1.434],.025,iron);
      const tap=x+k*.177;
      rod([tap,.612,1.369],[tap,.612,1.403],.065,gold);
      rod([tap,.612,1.403],[tap,.612,1.409],.055,[0xae5341,0xe8cca0,0x2a544f][k+1]);
      rod([tap,.612,1.41],[tap,.612,1.416],.027,gold);
      rod([tap,.504,1.428],[tap,.439,1.442],.012,gold);
      rod([tap,.6,1.318],[tap,.743,1.267],.012,iron);
      ball(tap,.746,1.264,.021,wood)
    }
    for(const d of [.68,1.43,2.18]){
      tube(s*d,-.482,1.972,.041,.714,iron);
      tube(s*d,-.805,1.972,.209,.053,iron);
      tube(s*d,-.607,1.972,.137,.021,gold);
      tube(s*d,-.13,1.972,.219,.117,0x853023,0);
      tube(s*d,-.178,1.972,.218,.018,gold)
    }
    // Glass-fronted drinks cooler and framed menu.
    box(s*3.585,.185,.392,1.006,2.033,.616,iron);
    box(s*3.585,.24,.705,.845,1.546,.02,0x446673,light);
    for(let j=0;j<5;j++){
      const y=-.505+.3*j;
      box(s*3.585,y,.746,.87,.032,.06,0xd9e8ec);
      for(let k=-3;k<=3;k++)tube(s*3.585+k*.104,y+.116,.752,.039,.196,[0x4e8e99,0xda4635,0xbbbeb2,0x8f7752,0x617f54][j])
    }
    for(let j=-1;j<=1;j++)box(s*3.585+.42*j,.248,.807,.04,1.591,.024,iron);
    for(const k of [-1,1]){
      const x=s*3.585+.048*k;
      box(x,.268,.824,.013,.403,.042,gold,brass);
      box(s*3.585+.397*k,.253,.794,.008,1.505,.013,0xa1bec0,light)
    }
    flare(s*3.585,.419,.84,1.51,2.51,0x398fb0)
  }
  round(2.24,.338,1.237,.479,.346,.067,iron,undefined,-.14);
  tube(2.24,.255,1.237,.025,.157,iron);
  for(let i=-2;i<=2;i++){
    tube(i*1.14,2.083,1.388,.009,1.781,iron);
    tube(i*1.14,1.24,1.388,.107,.182,gold);
    ball(i*1.14,1.126,1.388,.079,0xffdda6,light);
    flare(i*1.14,1.12,1.393,1.43,1.57,0xffb646)
  }
}

function galleries({at,box,round,tube,rod,print,texture,flare,brass,light,put},m){
  // Hand-written club board, framed brass cups and a recessed double door
  // give each end its own landmarks when the camera orbits the table.
  const notices=texture(700,448,(c,w,h)=>{
    c.fillStyle='#172722';c.fillRect(0,0,w,h);
    c.textAlign='center';c.fillStyle='#ebd4a6';c.font='italic bold 53px Georgia';c.fillText('Club Nights',350,84);
    c.strokeStyle='#bbab7f';c.lineWidth=2;c.strokeRect(18,18,w-36,h-36);
    c.font='italic 34px Georgia';c.fillStyle='#c6d9cc';
    for(const [i,line] of ['Tuesday    •    League tables','Thursday    •    Coaching','Friday    •    Open doubles'].entries())
      c.fillText(line,350,170+74*i);
    c.fillStyle='#e1c386';c.font='25px Georgia';c.fillText('P L A Y     F R O M     7   P M',350,392)
  });
  const cup=new T.LatheGeometry([[.09,0],[.083,.043],[.026,.086],[.023,.143],
    [.093,.178],[.128,.251],[.133,.333],[.149,.357],[.141,.368]].map(p=>new T.Vector2(...p)),20);
  function trophies(x){
    box(x,1.438,.102,2.31,1.378,.206,walnut);
    for(const y of [.829,1.437]){
      box(x,y,.223,2.183,.045,.387,wood);
      box(x,y+.543,.284,2.146,.017,.071,0xfbddad,light);
      flare(x,y+.431,.284,2.45,.475,0xfec783);
      for(let j=-2;j<=2;j++){
        const u=x+.426*j,k=j===0?1.139:.69+(j%2===0?.22:0);
        box(u,y+.061,.284,.239,.086,.21,iron);
        box(u,y+.066,.396,.127,.037,.012,gold,brass);
        put(cup,u,y+.107,.284,k,k,k,j%2===0?gold:0xb9c5cc,brass);
        for(const s of [-1,1]){
          rod([u+s*.117*k,y+.31*k,.284],[u+s*.172*k,y+.424*k,.284],.012,gold);
          rod([u+s*.172*k,y+.424*k,.284],[u+s*.115*k,y+.394*k,.284],.012,gold)
        }
      }
    }
    for(const s of [-1,1])box(x+s*1.15,1.434,.256,.067,1.355,.317,wood)
  }
  function doors(x){
    box(x,.34,.13,2.062,2.36,.136,walnut);
    for(const s of [-1,1]){
      const u=x+s*.481;
      box(u,.328,.21,.937,2.26,.043,0x3c2421);
      box(u,.581,.244,.547,1.161,.038,iron);
      box(u,.581,.268,.482,1.104,.022,0x294258,light);
      box(u,-.574,.257,.928,.343,.018,0x785836,brass);
      tube(x+s*.117,.23,.302,.023,.57,gold)
    }
    box(x,1.72,.197,.505,.219,.142,0x136551,light);
    const sign=texture(180,72,(c,w,h)=>{
      c.fillStyle='#166644';c.fillRect(0,0,w,h);c.fillStyle='#daf5d7';c.textAlign='center';
      c.font='bold 50px Arial';c.fillText('EXIT',90,54)
    });
    print(x,1.72,.273,.483,.196,sign)
  }
  function sconces(x){
    box(x,1.043,.145,.159,.582,.156,walnut);
    rod([x,.855,.19],[x,.855,.362],.023,gold);
    tube(x,1.105,.329,.071,.392,0xffca7a,0,light);
    for(const y of [.892,1.318])tube(x,y,.329,.092,.047,gold);
    flare(x,1.104,.418,1.36,1.93,0xffad53)
  }
  function sofa(x){
    box(x,-.671,.405,2.503,.329,.613,walnut);
    round(x,-.423,.472,2.548,.192,.751,0x79301f);
    for(let k=-7;k<=7;k++)round(x+k*.166,-.043,.237,.164,.795,.218,0x903525,m.upholstery,undefined,-.096);
    for(const s of [-1,1]){
      round(x+s*1.25,-.336,.468,.145,.381,.764,0x66281e);
      tube(x+s*.965,-.529,.991,.032,.632,gold);
      tube(x+s*.965,-.21,.991,.215,.041,wood);
      tube(x+s*.965,-.101,.998,.038,.171,0x9e9b85)
    }
  }
  function cueStand(x){
    print(x,1.565,.156,1.75,.766,m.score,0xda995d);
    box(x,1.566,.103,1.803,.818,.085,gold,brass);
    for(let j=-5;j<=5;j++){
      const u=x+j*.127;
      rod([u,-.667,.24],[u,.847,.192],.011,0xdcb372);
      rod([u,-.67,.24],[u,-.159,.223],.017,j%3?0x211712:0x74452a);
      tube(u,-.15,.222,.017,.02,gold)
    }
    for(const y of [-.67,.572]){
      box(x,y,.219,1.594,.065,.262,wood);
      box(x,y+.015,.36,1.52,.009,.018,gold,brass)
    }
  }
  for(let i=0;i<4;i++){
    const side=i%2===1,yaw=pi*i/2,d=side?10.59:7.765;
    at(-Math.sin(yaw)*d,-Math.cos(yaw)*d,yaw);
    const span=side?16:22.1;
    box(0,1.05,-.108,span,4.091,.197,0x391f1e);
    box(0,-.278,.051,span,1.131,.111,walnut);
    for(const y of [-.742,.263,.348])box(0,y,.129,span,.069,.073,y===.263?gold:wood);
    for(let j=-Math.floor(span/.94);j<=Math.floor(span/.94);j++)box(j*.47,-.22,.116,.026,.919,.034,wood);
    for(let j=side?-2:-3;j<=(side?2:3);j++){
      const x=3.2*j;
      print(x,1.66,0,3.2,2.668,m.brick,0x978679);
      if(i===3&&Math.abs(j)<2)continue;
      box(x-1.6,1.122,.076,.191,3.911,.232,walnut);
      sconces(x-1.6);
      if(i===2){
        print(x,1.477,.074,2.595,2.133,m.windows[(j+3)%3]);
        for(let k=-2;k<=2;k++){
          box(x+k*.647,1.477,.112,.043,2.212,.087,iron);
          box(x,1.477+.536*k,.117,2.648,.043,.099,iron)
        }
        box(x,.391,.196,2.799,.076,.39,wood);
        box(x,2.613,.212,2.813,.142,.374,walnut);
        if(Math.abs(j)!==3)sofa(x)
      }else if((i===0&&j===-2)||(i===1&&j===1)){
        doors(x)
      }else if(i===3&&Math.abs(j)===2){
        box(x,1.44,.112,2.034,1.371,.18,wood);
        print(x,1.44,.208,1.939,1.241,notices,0xd3af87)
      }else if((i===0&&j===2)||(i===1&&j===-1)){
        trophies(x);sofa(x)
      }else if(Math.abs(j)>=(side?2:3)){
        continue
      }else if(i===1&&j===0){
        cueStand(x)
      }else if(i===0&&Math.abs(j)===1){
        cueStand(x)
      }else if(i===0&&j===0){
        // Illuminated mechanical clock, set at a fixed teaching-session time.
        const dial=texture(384,384,(c,w,h)=>{
          c.translate(w/2,h/2);c.fillStyle='#201916';c.fillRect(-192,-192,w,h);
          for(const [r,col] of [[190,'#b58645'],[174,'#181613'],[164,'#f4ddb1']]){
            c.fillStyle=col;c.beginPath();c.arc(0,0,r,0,pi*2);c.fill()
          }
          c.fillStyle='#211b16';
          for(let k=0;k<60;k++){c.fillRect(-3,-153,6,k%5?9:25);c.rotate(pi/30)}
          c.rotate(-1.01);c.fillRect(-6,-99,12,118);c.rotate(2.07);c.fillRect(-4,-132,8,154)
        });
        print(0,1.655,.132,.906,.906,dial,0xe2bb8c);
        print(0,.831,.174,1.42,.622,m.score,0xe6ae7b);
        sofa(0)
      }else{
        for(const k of [-1,0,1]){
          const u=x+.812*k;
          box(u,1.48,.062,.761,1.026,.089,0x141519);
          print(u,1.48,.11,.685,.951,m.posters[(j+4+k)%3],0xd7bc9e)
        }
        if(Math.abs(j)<3)sofa(x)
      }
    }
  }
}

function neighbours({at,box,round,rod,ball,tube,put,print,light,brass,texture,flare,rng},m){
  const leg=new T.LatheGeometry([[.106,0],[.109,.029],[.081,.063],[.065,.182],[.089,.302],
    [.082,.333],[.066,.355],[.096,.406],[.11,.431],[.109,.589]].map(p=>new T.Vector2(...p)),14);
  const shade=new T.LatheGeometry([[.098,.176],[.142,.13],[.177,.042],[.326,-.113],[.333,-.134],[.325,-.144]].map(p=>new T.Vector2(...p)),32);
  const enamel=new T.MeshStandardMaterial({roughness:.24,metalness:.26,side:T.DoubleSide});
  const resin=new T.MeshStandardMaterial({roughness:.135});
  const ink=texture(768,384,(c,w,h)=>{
    const g=c.createRadialGradient(w/2,h/2,12,w/2,h/2,399);
    g.addColorStop(0,'#42a370');g.addColorStop(.72,'#259058');g.addColorStop(1,'#13543b');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    c.strokeStyle='#fdf5cd99';c.lineWidth=.9;c.beginPath();c.moveTo(158,0);c.lineTo(158,h);
    c.moveTo(158,125);c.arc(158,192,67,-pi/2,-3*pi/2,true);c.stroke();
    c.fillStyle='#ffeacb';for(const x of [158,384,576,699])c.fillRect(x,191,1.9,1.9);
    for(let i=0;i<32;i++){c.strokeStyle='#02081513';c.strokeRect(i*.68,i*.68,w-1.36*i,h-1.36*i)}
  });
  const shadeBlob=texture(80,80,(c,w,h)=>{
    const g=c.createRadialGradient(40,40,7,40,40,40);g.addColorStop(0,'#051719ee');g.addColorStop(1,'#01090400');
    c.fillStyle=g;c.fillRect(0,0,w,h)
  });
  const footprint=new T.MeshBasicMaterial({map:shadeBlob,transparent:true,depthWrite:false});
  const patch=new T.PlaneGeometry();
  function spot(x,z,tint){
    ball(x,.027,z,.0262,tint,resin);
    put(patch,x,.001,z,.106,.095,1,0xffffff,footprint,-pi/2);
    ball(x-.006,.05,z+.005,.0034,0xffede3,light)
  }
  for(let ix=-1;ix<=1;ix++)for(let iz=-1;iz<=1;iz++){
    if(!ix&&!iz)continue;
    const id=(iz+1)*3+ix+2,dx=ix*spacing,dz=iz*aisle;
    at(dx,dz);
    box(0,-.153,0,3.61,.216,1.888,walnut);
    print(0,0,0,3.567,1.778,ink,id%3?0xccc9c0:0x95a7aa,-pi/2);
    const green=id%3?0x176f47:0x1b594f;
    for(const s of [-1,1]){
      for(const j of [-1,1]){
        round(s*.932,0,j*.984,1.706,.104,.111,0xc8855b,m.woodgrain);
        round(s*.906,.018,j*.906,1.669,.056,.079,green);
        box(s*.891,-.16,j*.953,1.672,.131,.062,0xaf724c,m.woodgrain);
        for(const y of [-.227,-.093])box(s*.891,y,j*.982,1.69,.007,.024,gold,brass);
        for(const x of [1.59,.55]){
          put(leg,x*s,-.84,j*.783,1,1,1,wood);
          for(const h of [-.798,-.538,-.415])tube(x*s,h,j*.783,.103,.012,gold)
        }
      }
      round(s*1.882,.002,0,.122,.102,1.782,wood);
      round(s*1.815,.019,0,.076,.054,1.679,green);
      for(const j of [-1,0,1]){
        const cx=1.81*j,cz=(j?.922:.955)*s;
        tube(cx,.007,cz,.068,.028,0x0d1010,0);
        round(cx+j*.048,.004,cz+.058*s,.148,.093,.114,0xd3a77c);
        // Woven drop pockets and rubber-sleeved catch rails at viewing distance.
        const q=cx+.063*j;
        for(let k=0;k<10;k++){
          const a=k*pi/5;
          rod([cx+.065*Math.cos(a),-.041,cz+.064*Math.sin(a)],
            [q+.034*Math.cos(a+.85),-.157,s*1.013+.034*Math.sin(a+.85)],.003,0xdbc9a4)
        }
        tube(q,-.156,s*1.013,.038,.011,gold);
        const end=q-(j||-1)*.367;
        for(const v of [-.02,.02]){
          rod([q,-.158,s*1.013+v],[q,-.224,s*1.013+v],.005,iron);
          rod([q,-.224,s*1.013+v],[end,-.24,s*1.013+v],.005,iron)
        }
        rod([end,-.24,s*1.013],[end,-.057,s*1.033],.006,iron)
      }
      tube(s*1.05,2.214,0,.008,1.383,iron)
    }
    if(id%4!==0){
      for(const [x,z,col] of [[-1.239,.107,0xfff6db],[-1.05,-.296,0xf6b620],[-1.05,.296,0x16844c],[-1.05,0,0x8c3924],[0,0,0x195ecc],[.892,0,0xef86ad],[1.455,0,0x101118]])spot(x,z,col);
      const positions=[];
      for(let i=0;i<5;i++)for(let j=0;j<=i;j++){
        if(id%2===0){spot(.951+.046*i,(j-i*.5)*.053,0xd51b20);continue}
        if(i===4)break;
        let x,z;
        do{x=-.758+2.12*rng();z=(rng()-.5)*1.46}
        while(Math.abs(z)<.068||positions.some(([u,v])=>Math.hypot(u-x,v-z)<.064));
        positions.push([x,z]);spot(x,z,0xc3131b)
      }
    }
    // Turned sockets, brass rolled rims and open, luminous undersides.
    tube(0,1.581,0,.024,2.613,gold,pi/2);
    for(const k of [-1,0,1]){
      const u=1.05*k;
      tube(u,1.545,0,.065,.19,gold);
      put(shade,u,1.377,0,1,1,1,0x1c634c,enamel);
      tube(u,1.244,0,.337,.019,gold);
      tube(u,1.231,0,.313,.011,0xffedbc,0,light);
      tube(u,1.221,0,.235,.013,0xfffff3,0,light);
      flare(u,1.184,0,1.46,.589,0xffd087)
    }
    const number=texture(128,128,(c,w,h)=>{
      c.fillStyle='#211c19';c.fillRect(0,0,w,h);
      c.strokeStyle=c.fillStyle='#f9d9a0';c.lineWidth=4;c.strokeRect(6,6,116,116);
      c.font='bold 82px Georgia';c.textAlign='center';c.fillText(id,64,92)
    });
    box(0,1.003,0,.218,.218,.038,walnut);
    tube(0,1.179,0,.005,.159,gold);
    for(const a of [0,pi]){at(dx,dz,a);print(0,1.003,.021,.211,.211,number)}
  }
}

export function hall(kit){
  const {at,box,tube,rod,floor,shade,shadow,brass}=kit;
  floor(c=>{
    c.fillStyle='#191920';c.fillRect(-13,-10,26,20);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      c.save();c.translate(i*spacing,j*aisle);c.scale(1.46,1);
      const g=c.createRadialGradient(0,0,.55,0,0,2.563);
      for(const [t,col] of [[0,'#6b5245'],[.4,'#665342'],[.72,'#3c3534'],[1,'#1c1c2500']])g.addColorStop(t,col);
      c.fillStyle=g;c.fillRect(-3,-3,6,6);c.restore()
    }
    c.save();c.rotate(pi/4);
    for(let i=-48;i<=48;i++){
      c.strokeStyle='#cd946c29';c.lineWidth=.011;
      c.beginPath();c.moveTo(-14,i*.285);c.lineTo(14,i*.285);c.moveTo(i*.285,-14);c.lineTo(i*.285,14);c.stroke();
      for(let j=-42;j<43;j++){c.fillStyle='#d8a56b35';c.fillRect(i*.285-.017,j*.285-.017,.034,.034)}
    }
    c.restore();
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      if(!i&&!j)continue;
      const x=i*spacing,z=j*aisle;
      shadow(c,x,z,2.72,1.59,.97);
      for(const a of [-1.59,-.55,.55,1.59])for(const b of [-.783,.783])shadow(c,x+a,z+b,.29,.237,.97)
    }
    const strip=c.createLinearGradient(8.1,0,9.53,0);
    strip.addColorStop(0,'#d8955500');strip.addColorStop(1,'#f99a4eaa');c.fillStyle=strip;c.fillRect(8.1,-2.88,1.4,5.76);
    for(const s of [-1,1]){
      for(const d of [.68,1.43,2.18])shadow(c,8.558,s*d,.354,.35,.9);
      for(let j=-2;j<=2;j++){
        shadow(c,j*3.2,s*7.32,1.88,.77,.92);
        shadow(c,s*10.24,j*3.2,.72,1.63,.88)
      }
    }
  });
  const m=surfaces(kit);
  galleries(kit,m);saloon(kit,m);neighbours(kit,m);
  at();box(0,3.055,0,22,.141,16,iron);
  for(let i=-6;i<=6;i++){
    box(i*1.59,2.85,0,.114,.225,15.52,iron);
    box(i*1.59,2.736,0,.192,.039,15.52,0x44332a)
  }
  for(let i=-3;i<=3;i++){
    tube(0,2.583,i*2.16,.107,21.22,0x675c54,pi/2);
    for(let j=-6;j<=6;j++){
      tube(j*1.59,2.583,i*2.16,.119,.041,iron,pi/2);
      rod([j*1.59,2.593,i*2.16],[j*1.59,2.814,i*2.16],.016,iron)
    }
  }
  shade(lighting)
}
