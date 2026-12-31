'use strict';
const $ = id => document.getElementById(id);
const args = new URLSearchParams(location.search);
const requested = args.get('next') || '';
const target = /^\/(?:en\/)?(?:game|duel|match|practice|studio|flat|play|tutorial)\/?(?:\?[^#\\\s]*)?$/.test(requested)
  ? requested + location.hash : '';
const en = args.get('lang') ? args.get('lang') === 'en' : target.startsWith('/en/');
const text = (zh, eng) => en ? eng : zh;
const home = en ? '/en' : '/';
document.documentElement.lang = en ? 'en' : 'zh-CN';
$('home').href = $('back').href = home;
$('guide').href = (en ? '/en' : '') + '/docs#guide';
$('resume').href = target || home;
args.set('lang', en ? 'zh' : 'en');
$('lang').href = '/account?' + args.toString() + location.hash;
if (en) {
  for (const [id, word] of Object.entries({
    title:'Sign in',intro:'Used a code to sign in before? Choose “Register or set a password” once. Future sign-ins use your password.',lang:'中文',
    guestPractice:'Guest practice',guestLesson:'Guided lessons',
    address:'Email address',get:'Sign in',codeLabel:'6-digit code',go:'Verify email',
    register:'Register or set a password',forgot:'Forgot password?',setupExisting:'Set your first password',
    pwLabel:'Password',newLabel:'New password',confirmLabel:'Confirm new password',
    ruleTitle:'What are the requirements for a new password?',
    rules:'Use 8–128 characters with at least 4 distinct characters. Uppercase and lowercase count as one. Spaces and Chinese characters are allowed. No mix of letters, numbers or symbols is required. Avoid common passwords, repeated patterns, your email address and the part before @.',
    rememberLabel:'Stay signed in for 30 days on this device',edit:'Cancel and go back',again:'Resend code',
    resume:'Return home',logout:'Sign out',back:'Back to home',guide:'Player guide',
    privacy:'Brevo sends your code. Personal games sync to your account with a browser backup. Admins see your ID, name, masked email, tables, and play and viewing time.',
    savesTitle:'Cloud saves',policy:'Your latest 12 saves. Restoring creates a separate game. Live friend matches stay in their room.',
    settings:'Edit profile',avatarLabel:'Choose an avatar',nickLabel:'Display name',bioLabel:'Bio · optional, up to 100 characters',
    update:'Save profile',usage:'Admins see your ID, name, masked email and tables. Foreground activity estimates play time. Spectating is counted separately. Sign out on shared devices.'
  })) $(id).textContent = word;
  document.title = 'Sign in · DeepSnooker';
  $('guestPractice').href='/en/practice';
  $('guestLesson').href='/en/practice?mode=tutorial';
}
if (target && /^\/(?:en\/)?match\/?(?:\?|$)/.test(requested)) {
  const invite = /^#room=[1-9]\d{5}$/.test(location.hash);
  $('intro').textContent = invite
    ? text('好友对战需要登录。登录后会自动返回邀请页面。','Sign in to play a friend. You’ll return to your invitation after signing in.')
    : text('请先登录，再进入联机大厅、人机对战、同屏双人或观战。','Sign in to play a friend, play the AI, share a screen or spectate.');
}
if (target && location.hash==='#friends')
  $('intro').textContent=text('登录后进入联机大厅，选择好友对战或大厅匹配。','Sign in to play a friend or find a match in the online lobby.');
const welcome = $('intro').textContent, title = $('title').textContent;
$('earlyRules').textContent=$('rules').textContent;
const passwordMessages={
  length:'Use 8–128 characters.',
  control:'Remove control characters from the password.',
  blank:'Use more than just whitespace.',
  distinct:'Use at least 4 distinct characters. Uppercase and lowercase count as one.',
  email:'Your password cannot match your email address or the part before @.',
  repeat:'Avoid repeating the same short sequence throughout your password.',
  common:'This password is too common or predictable. Try a unique phrase.',
  mismatch:'Passwords do not match.'
};
function passwordHint(hint){
  $('pwHint').textContent=hint;
  $('newPassword').setAttribute('aria-invalid',hint?'true':'false');
}
// Count normalized Unicode code points just like the gateway. Nothing is sent while typing.
function measurePassword(){
  const value=$('newPassword').value.normalize('NFC');
  const count=Array.from(value).length;
  $('pwCount').textContent=count+' / 128';
  let hint='';
  if(count && count<8)hint=text('还差 '+(8-count)+' 个字符。','Add '+(8-count)+' more '+(count===7?'character.':'characters.'));
  else if(count>128)hint=text('超出 '+(count-128)+' 个字符。','Remove '+(count-128)+' '+(count===129?'character.':'characters.'));
  passwordHint(hint);
  return !hint;
}
$('newPassword').addEventListener('input',()=>{measurePassword();$('error').textContent='';});
$('confirm').addEventListener('input',()=>{$('error').textContent='';});
let busy = false, until = 0, recipient = '', expires = 0;
const lifetime=document.createElement('p');
lifetime.className='small';
$('verify').insertBefore(lifetime,$('codeLabel'));
function countdown() {
  if(!$('verify').hidden){
    const left=Math.max(0,Math.ceil((expires-Date.now())/1000));
    lifetime.textContent=left?text('验证码剩余有效时间 ','Code expires in ')+Math.floor(left/60)+'∶'+String(left%60).padStart(2,'0'):
      text('验证码已过期，请重新发送。','Code expired. Request a new one.');
    $('go').disabled=busy||!left;
  }
  const wait = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  $('again').disabled = busy || wait > 0;
  $('again').textContent = wait ? text(wait+' 秒后重发','Resend in '+wait+'s') : text('重新发送','Resend code');
}
function render(res, auto) {
  const {player,pending,approved,mode,resetComplete}=res;
  const normal=!pending&&!approved&&!player&&!mode;
  $('send').hidden=!normal&&!mode;
  $('loginFields').hidden=$('choices').hidden=!normal;
  $('password').disabled=!normal;
  $('privacy').hidden=!mode;
  $('passwordHelp').open=!!mode;
  $('email').readOnly=mode==='existing';
  $('get').textContent=normal?text('登录','Sign in'):text('获取验证码','Send code');
  $('edit').hidden=!!player||normal;
  $('guestLinks').hidden=!normal;
  $('verify').hidden=!pending;
  $('setup').hidden=!approved;
  $('player').hidden=!player;
  $('done').hidden=!resetComplete;
  $('error').textContent='';
  $('password').value=$('code').value=$('confirm').value=$('newPassword').value='';
  measurePassword();
  document.body.classList.toggle('signed',!!player);
  current=player;
  document.title=text('邮箱登录','Sign in')+' · DeepSnooker';
  if (player) {
    present(player);
    $('setupExisting').hidden=!!res.hasPassword;
    if (auto&&target) location.replace(target);
    else {
      if (target) $('resume').textContent=text('返回球桌','Back to the table');
      refresh();
    }
    return;
  }
  $('list').replaceChildren();
  $('local').replaceChildren();
  $('live').hidden=true;
  $('profile').reset();
  $('details').open=false;
  $('updated').textContent=$('message').textContent='';
  if (mode) {
    $('title').textContent=mode==='forgot'?text('找回密码','Recover password'):
      mode==='existing'?text('首次设置密码','Set a password'):text('注册或首次设密','Register or set a password');
    $('intro').textContent=text('先验证邮箱，再设置密码。使用原邮箱会保留已有账号和云存档。','Verify your email, then choose a password. Use your original email to keep your account and saves.');
    if(mode!=='existing') $('email').focus();
    return;
  }
  if (pending) {
    recipient=pending.email;
    $('title').textContent=text('查收验证码','Check your inbox');
    $('intro').textContent=text('请查收 '+recipient+' 的邮件，也请检查垃圾箱。重发后仅最新验证码有效。',
      'Check '+recipient+' and your spam folder. After resending, only the latest code works.');
    expires=Date.now()+pending.remaining*1000;
    until=Date.now()+pending.resend*1000;
    countdown(); $('code').focus();
    return;
  }
  if (approved) {
    recipient=$('identity').value=approved.email;
    $('title').textContent=approved.reset?text('重置密码','Reset password'):text('设置密码','Set a password');
    $('intro').textContent=recipient+' · '+(approved.reset?
      text('重置后所有设备都需重新登录。','All devices will be signed out.'):
      text('邮箱已验证，请在 5 分钟内设置密码。','Verified. Choose a password within 5 minutes.'));
    $('savePassword').textContent=approved.reset?text('重置密码并退出所有设备','Reset and sign out everywhere'):text('设置密码并继续','Set password and continue');
    $('newPassword').focus();
    return;
  }
  $('title').textContent=title;
  $('intro').textContent=welcome;
  if (resetComplete) {
    $('email').value=res.email;
    $('done').textContent=text('密码已重置，请用新密码登录。','Password reset. Sign in with your new password.');
    $('password').focus();
  }
}
async function call(action,data={}) {
  if (busy) return;
  busy=true;
  $('error').textContent='';
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try {
    const r=await fetch('/account/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const res=await r.json();
    if (!r.ok) {
      if(action==='set-password'&&r.status===400&&Object.hasOwn(passwordMessages,res.passwordIssue)){
        const reason=text(res.error,passwordMessages[res.passwordIssue]);
        if(res.passwordIssue==='mismatch'){
          $('error').textContent=reason;
          $('confirm').focus();
        }else{
          passwordHint(reason);
          $('newPassword').focus();
        }
        return;
      }
      if (r.status===410 || r.status===409) render({},false);
      const message=r.status===429?'Too many requests or mail quota reached. Try later.':
        r.status===410?'Code expired. Request another.':r.status===401?'Check your credentials or set your first password.':
        r.status===400?(action==='set-password'?'Choose a stronger password and check both entries.':'Check your email or verification code.'):'Please try again later.';
      let hint=text(res.error,message);
      if(res.retry){
        until=Date.now()+res.retry*1000;
        hint+=text(' 预计可重试时间 ',' Try again around ')+new Date(until).toLocaleString(en?'en':'zh-CN');
      }
      $('error').textContent=hint;
      if(action==='login')$('password').value='';
      return;
    }
    render(res,['set-password','login','state'].includes(action));
  } catch {
    $('error').textContent=text('网络连接失败，请刷新重试。','Connection failed. Refresh to retry.');
  } finally {
    busy=false;
    document.querySelectorAll('button').forEach(b=>b.disabled=false);
    countdown();
  }
}
$('register').onclick=()=>render({mode:'new'});
$('forgot').onclick=()=>render({mode:'forgot'});
$('setupExisting').onclick=()=>{ $('email').value=current.email;render({mode:'existing'}); };
$('send').onsubmit=e=>{
  e.preventDefault();
  const email=$('email').value.trim();
  if($('loginFields').hidden)call('send',{email});
  else call('login',{email,password:$('password').value,remember:$('remember').checked});
};
$('verify').onsubmit=e=>{e.preventDefault();call('verify',{email:recipient,code:$('code').value});};
$('setup').onsubmit=e=>{
  e.preventDefault();
  if(!measurePassword()){$('newPassword').focus();return;}
  const password=$('newPassword').value,confirm=$('confirm').value;
  if(password.normalize('NFC')!==confirm.normalize('NFC')){
    $('error').textContent=text('两次输入的密码不一致。',passwordMessages.mismatch);
    $('confirm').focus();return;
  }
  call('set-password',{email:recipient,password,confirm});
};
$('edit').onclick=()=>call('cancel');
$('again').onclick=()=>call('send',{email:recipient,resend:true});
$('logout').onclick=()=>{ $('email').value=''; $('remember').checked=false;call('logout'); };
setInterval(countdown,1000);
window.addEventListener('pageshow',e=>{if(e.persisted)call('state');});
let current=null;
// Keep the original stored IDs. Brown (6) is displayed between green and blue.
const names = en?['Red','Yellow','Green','Blue','Pink','Black','Brown']:['红球','黄球','绿球','蓝球','粉球','黑球','棕球'];
function avatarBall(i){
  const ball=document.createElement('i');
  ball.className='ds-ball';ball.dataset.ball=String(i);
  ball.setAttribute('aria-hidden','true');
  return ball;
}
[0,1,2,6,3,4,5].forEach(i=>{
  const option=document.createElement('label'),input=document.createElement('input');
  input.type='radio';input.name='avatar';input.value=i;
  input.setAttribute('aria-label',names[i]);
  const ball=document.createElement('span');ball.append(avatarBall(i));option.title=names[i];
  option.append(input,ball);$('avatars').append(option);
});
function present(p){
  current=p;
  document.title=text('个人中心','My account')+' · DeepSnooker';
  $('title').replaceChildren(avatarBall(p.avatar),' '+p.nickname);
  $('intro').textContent='#'+p.id+'  ·  '+p.email;
  $('nickname').value=p.nickname;
  $('bio').value=p.bio;
  $('profile').elements.avatar.value=String(p.avatar);
}
async function post(path,data={},nonce){
  const headers={'Content-Type':'application/json','X-DS-Player':current.scope};
  if(nonce){headers['X-DeepSnooker-Room']=nonce;headers['X-DeepSnooker-Save']='1'}
  const body=JSON.stringify(path.startsWith('/account/')?{...data,scope:current.scope}:data);
  const r=await fetch(path,{method:'POST',headers,body,cache:'no-store'});
  const j=await r.json();
  if(!r.ok)throw Error(text(j.error||'同步失败，请重试。',r.status===401?'Please sign in again.':'Check your session and try again.'));
  return j;
}
async function task(fn,node=$('message')){
  if(busy||!current)return;
  busy=true;node.textContent='';
  $('player').querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await fn()}catch(e){node.textContent=e.message||text('连接失败，请重试。','Please try again.')}
  finally{busy=false;$('player').querySelectorAll('button').forEach(b=>b.disabled=false)}
}
$('profile').onsubmit=e=>{
  e.preventDefault();
  task(async()=>{
    const res=await post('/account/profile',{nickname:$('nickname').value.trim(),avatar:Number($('profile').elements.avatar.value),bio:$('bio').value.trim()});
    present(res.player);
    $('updated').textContent=text('资料已保存。','Profile saved.');
  },$('updated'));
};
function local(key){
  try{
    const v=JSON.parse(localStorage.getItem(key));
    if(v && typeof v.token==='string' && v.token.length>44 && v.token.length<=15800 && Array.isArray(v.scores))return v;
  }catch{}
}
const localKey=()=> 'ds.web.save.v1.'+current.scope;
const game=()=> (en?'/en':'')+'/game';
async function resume(item,source){
  if(source==='legacy'&&!confirm(text('确认这份旧存档属于你，并导入当前账号？','Confirm this unlinked save is yours and import it?')))return;
  const token=source?item.token:(await post('/account/load',{ref:item.ref})).token;
  let {nonce,table}=await post('/api/enter');
  if(table.version>1){
    if(!confirm(table.done?text('这局已经结束，离开球桌并恢复存档？','Leave the finished table to restore?'):text('本机已有球局。先同步当前球局并离开这张桌，再恢复所选进度？其他打开的个人球桌页面需要刷新。','Save and leave this table before restoring? Other table tabs will need reloading.')))return;
    await post('/account/detach',{nonce,version:table.version,ref:item.ref});
    ({nonce,table}=await post('/api/enter'));
  }
  if(table.version!==1)throw Error(text('球桌已变化，请刷新。','Table changed. Reload this page.'));
  const r=await post('/api/restore',{version:1,token},nonce);
  const {version,mode,cpu,scores,shots,preset}=r.state;
  if(r.checkpoint?.token){
    try{
      localStorage.setItem(localKey(),JSON.stringify({...r.checkpoint,version,mode,cpu,scores,shots,preset,at:Date.now()}));
    }catch{}
  }
  try{
    const synced=await post('/account/sync',{nonce,active:true});
    if(synced.saved && source==='legacy'){
      try{
        if(local('ds.web.save.v1')?.token===token)localStorage.removeItem('ds.web.save.v1');
      }catch{}
    }
  }catch{}
  location.assign(game());
}
function card(item,source){
  const row=document.createElement('div'), info=document.createElement('div'),main=document.createElement('strong'),
        sub=document.createElement('small'),b=document.createElement('button');
  row.className='save';
  const mode=item.mode==='match'?(item.cpu==null?'local':'ai'):item.mode;
  const kind={practice:text('个人练习','Practice'),ai:text('人机对战','vs AI'),local:text('同屏双人','Local match')}[mode]||text('个人球局','Personal game');
  main.textContent=kind+'　'+item.scores.join(' – ');
  sub.textContent=(source==='legacy'?text('未绑定 · ','Unlinked · '):source?text('本机 · ','Device · '):'')+
    new Date(item.at*(source?1:1000)).toLocaleString(en?'en-GB':'zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' · '+item.shots+text(' 杆',' shots');
  b.textContent=source==='legacy'?text('确认导入','Import'):text('继续','Resume');
  b.onclick=()=>task(()=>resume(item,source));
  info.append(main,sub);row.append(info,b);return row;
}
async function refresh(){
  const who=current.scope;
  $('list').textContent=text('正在读取…','Loading…');
  try{
    const {saves}=await post('/account/saves');
    if(who!==current?.scope)return;
    $('list').replaceChildren(...saves.map(s=>card(s)));
    if(!saves.length)$('list').textContent=text('还没有云档。开局后会自动同步。','Start playing to create a save.');
    const t=await fetch('/api/session',{cache:'no-store'}).then(r=>r.ok?r.json():null);
    if(who!==current?.scope)return;
    $('live').hidden=!(t?.version>1);
    const link=document.createElement('a');
    link.href=game();link.textContent=text('返回本机球桌 →','Continue on this device →');
    $('live').replaceChildren(link);
  }catch{$('list').textContent=text('云档读取失败，请刷新重试。','Reload to try again.')}
  if(who!==current?.scope)return;
  $('local').replaceChildren();
  const backup=local(localKey()),old=local('ds.web.save.v1');
  if(backup)$('local').append(card(backup,'local'));
  if(old)$('local').append(card(old,'legacy'));
}
call('state');
