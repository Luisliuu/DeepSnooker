"""Add the account menu to the end of the official header, replacing the inline login."""
import re


def guest_note(raw):
    anchor = b'<!-- current notice -->'
    note = '''<style>
#guest-access{margin:0 0 10px;color:#dfc89e;font-size:14px;line-height:1.55}
#guest-access [lang=en],html:lang(en) #guest-access [lang=zh]{display:none}
html:lang(en) #guest-access [lang=en]{display:inline}
</style><div id="guest-access"><span lang="zh">新手跟练和练习无需登录，进度仅保存在当前浏览器。好友约战需双方登录。首次设密或忘记密码需要邮箱验证码，以后可用密码登录。</span><span lang="en">Guests can take lessons and practise. Progress stays in this browser. Both players must sign in for a friend match. Verify your email to set or reset a password, then sign in with it.</span></div>'''
    if b'id="guest-access"' in raw:
        content = note.split('</style>',1)[1].encode()
        return re.sub(rb'<div id="guest-access">.*?</div>',lambda _:content,raw,count=1,flags=re.S)
    return raw.replace(anchor,anchor+note.encode(),1)


def build(raw):
    raw = guest_note(raw)
    if b'id="ds-login" data-cloud' in raw:
        return raw
    raw = re.sub(rb'<div id="ds-login">.*?</script>', b'', raw, count=1, flags=re.S)
    entry = '''<div id="ds-login" data-cloud><a href="/account"><span aria-hidden="true"></span><b>邮箱登录</b></a></div>
<link rel="stylesheet" href="/account/balls.css">
<style>
#ds-login span:not(:empty){display:inline-flex;font-size:17px}
#ds-login{order:100;flex-shrink:0}
#ds-login a{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:6px 12px;border-radius:24px;border:1px solid #ebcc9177;color:var(--gold);background:#0b211cc9;white-space:nowrap;line-height:1.3}
#ds-login b{font-weight:550}
#ds-login a:hover{background:#203b31}
#ds-login span:empty{width:15px;height:17px;display:inline-block;background:radial-gradient(circle at 50% 26%,currentColor 3px,transparent 3.5px),radial-gradient(ellipse at 50% 100%,currentColor 6px,transparent 6.5px)}
@media(max-width:760px){[data-page=home] header nav{gap:clamp(6px,2vw,13px);flex-wrap:wrap;justify-content:end}#ds-login a{padding:5px 8px;gap:4px}}
@media(max-width:590px){header nav .guide{display:none}.get-game summary span{display:none!important}.get-game summary{justify-content:center;width:28px}}
@media(max-width:440px){header nav .learnLink{display:none}#ds-login a{min-height:34px}}
@media(max-width:350px){#ds-login span{display:none!important}}
</style>
<script>
(()=>{
 const box=document.getElementById('ds-login'),link=box.querySelector('a'),en=document.documentElement.lang.startsWith('en');
 if(en)link.href='/account?lang=en';
 function show(p){
   const icon=link.querySelector('span');
   icon.replaceChildren();
   if(p){
     const ball=document.createElement('i');
     ball.className='ds-ball';ball.dataset.ball=String(p.avatar);icon.append(ball);
   }
   link.querySelector('b').textContent=p?(en?'Account':'个人中心'):(en?'Sign in':'邮箱登录');
   link.title=p?p.nickname:link.textContent;
 }
 async function update(){
   try{
     const r=await fetch('/account/state',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store'});
     if(r.ok)show((await r.json()).player);
   }catch{}
 }
 show(null);
 addEventListener('pageshow',update);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()});
})();
</script>
'''
    start=raw.index(b'<header>')
    pos=raw.index(b'</nav>',start)
    assert b'id="ds-login"' not in raw
    return raw[:pos]+entry.encode()+raw[pos:]
