"""Only active messages reach the renderer. No database or browser access."""
import base64
import json
import os
import re
import secrets
import stat
from pathlib import Path
import core as c
from catalog import clock,ticker,LIMIT
from writer import replace_page

QUEUE=Path('/run/ds-news')
STATE=Path('/var/lib/ds-news-write')
START='<!--ds-news-start-->'
END='<!--ds-news-stop-->'
SCRIPT="""<script>
(()=>{
 const data=document.currentScript.previousElementSibling;
 const list=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(data.textContent)),x=>x.charCodeAt(0))));
 const en=document.documentElement.lang.startsWith('en');
 const node=(tag,css,text='')=>{
  const el=document.createElement(tag);el.style.cssText=css;el.textContent=text;return el;
 };
 const display=(heading,message)=>{
  const dialog=node('dialog','width:min(610px,92vw);max-height:86vh;max-height:86dvh;padding:0;overflow:hidden;border-radius:14px');
  dialog.setAttribute('aria-label',heading);
  const panel=node('div','display:flex;flex-direction:column;max-height:84vh;max-height:84dvh;text-align:left');
  const head=node('div','display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #ffffff26;padding:7px 16px;color:#eaca8d');
  const close=node('button','flex:none;min-height:40px;padding:5px 12px;font-size:14px',en?'Close':'收起');
  close.type='button';close.autofocus=true;close.onclick=()=>dialog.close();
  head.append(node('span','font-size:14px',en?'Announcement':'网站公告'),close);
  const scroll=node('div','overflow:auto;overscroll-behavior:contain;min-height:0;overflow-wrap:anywhere;padding:20px 22px 26px;font-size:15px;line-height:1.85');
  scroll.tabIndex=0;
  scroll.append(node('strong','display:block;line-height:1.4;font-size:19px;color:#f3e6c9;margin-bottom:12px',heading),
                node('div','white-space:pre-wrap',message));
  panel.append(head,scroll);dialog.append(panel);document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  dialog.showModal();
 };
 const clamp='overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-height:1.55;max-height:3.1em;overflow-wrap:anywhere;';
 for(const r of list){
  if(r.until&&Date.now()>=r.until)continue;
  const el=document.createElement('div'),title=document.createElement('strong'),body=document.createElement('span');
  el.className='maintenance';el.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;padding:6px 0';
  title.style.cssText='color:var(--gold,#edce94);display:block';
  const useEn=en&&r.titleEn;
  title.textContent=(r.pinned?(en?'Pinned · ':'置顶 · '):'')+(useEn?r.titleEn:r.title);
  const full=useEn?r.textEn:r.text;
  const brief=full.replace(/\\s+/g,' ').trim();
  title.style.cssText=clamp+'color:var(--gold,#edce94)';
  body.style.cssText=clamp;
  body.textContent=brief.length>110?Array.from(brief).slice(0,106).join('')+'…':brief;
  const more=node('button','display:inline-flex;min-height:32px;font-size:13px;line-height:1.35;border:0;padding:0;background:transparent;color:var(--gold,#edce94)',en?'Read more ›':'展开全文 ›');
  more.type='button';more.setAttribute('aria-haspopup','dialog');
  more.onclick=()=>display(title.textContent,full);
  el.append(title,body,more);data.before(el);
  const measure=()=>{more.hidden=!(brief.length>110||full!==brief||body.scrollHeight>body.clientHeight+1||title.scrollHeight>title.clientHeight+1)};
  measure();
  const observer=new ResizeObserver(measure);observer.observe(body);observer.observe(title);

  if(r.until){const hide=()=>{if(Date.now()>=r.until){observer.disconnect();el.remove();clearInterval(timer)}};
   const timer=setInterval(hide,5000);window.addEventListener('pageshow',hide)}
 }
})();
</script>"""

def project(rows):
    return [dict(content=x['content'],item=x['item'],pinned=bool(x['pin'])) for x in rows]

def marked(text,tag):
    if tag+START not in text:return text
    i=text.index(tag)+len(tag)
    j=text.find(END,i)
    c.insist(j>i and j-i<650000 and START not in text[i+len(START):j])
    return text[:i]+text[j+len(END):]

def render(old,rows,now=None):
    now=clock() if now is None else now
    c.insist(type(rows) is list and len(rows)<=LIMIT)
    s=old.decode()
    meta=c.current(old)
    prev,raw=c.block(s,c.MARK)
    existing=json.loads(raw)
    ours=bool(re.fullmatch(r'news-[a-f0-9]{32}',str(existing.get('id'))))
    maintenance='id="ds-maint"' in s
    c.insist(not maintenance,'维护公告正在展示，稍后自动同步。',409)
    external=meta['blocked'] and not ours
    if c.BEG in s:
        i=s.index(c.BEG)
        j=s.index(c.END,i)
        c.insist(s[:i].endswith((c.IMPORTANT,c.REGULAR)) and j-i<36000 and c.STATE in s[i:j])
        s=s[:i]+s[j+len(c.END):]
    sections={c.IMPORTANT:[],c.REGULAR:[]}
    reminder=None
    for row in rows:
        c.insist(type(row) is dict and type(row['pinned']) is bool and re.fullmatch('[a-f0-9]{32}',row['content']))
        x=c.validate(row['item'],False)
        if x['until'] and x['until']<=now:continue
        if x['ticker'] and not reminder:reminder=dict(id='news-'+row['content'],**ticker(x))
        v={k:x[k] for k in ['title','text','titleEn','textEn','until']}
        top=row['pinned'] or x['important']
        sections[c.IMPORTANT if top else c.REGULAR].append(dict(v,pinned=row['pinned']))
    for place,items in sections.items():
        s=marked(s,place)
        if items:
            blob=base64.b64encode(c.pack(items)).decode()
            html=START+'<script type="application/json" class="ds-news">"'+blob+'"</script>'+SCRIPT+END
            s=s.replace(place,place+html,1)
    c.insist(s.count(START)==s.count(END)==sum(bool(x) for x in sections.values()),'首页公告标记已移动。',409)
    if not external and (reminder or ours or meta['revision']):
        value=json.dumps(reminder or dict(id='news-'+'0'*32,zh='',en='',until=0),ensure_ascii=True,separators=(',',':')).replace('<',r'\u003c')
        new=c.MARK+value+'</script>'
        s=s.replace(prev,new,1)
        c.insist(len(s[:s.index(new)+len(new)].encode())<=2048)
    return s.encode()

def queue(rows,home=c.HOME,folder=QUEUE):
    old=home.read_bytes()
    desired=project(rows)
    if render(old,desired)==old:return True
    path=folder/'pending'
    if not path.exists():
        tmp=folder/'next'
        tmp.write_bytes(c.pack(dict(version=c.digest(old),items=desired)))
        os.replace(tmp,path)
    return False

def apply(folder=QUEUE,home=c.HOME,state=STATE):
    job=folder/'pending'
    try:
        flags=os.O_RDONLY | (os.O_BINARY if os.name=='nt' else os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(os.open(job,flags),'rb') as f:
            info=os.fstat(f.fileno())
            c.insist(stat.S_ISREG(info.st_mode) and 0<info.st_size<=700000)
            request=json.loads(f.read(700001))
        old=home.read_bytes()
        c.insist(request['version']==c.digest(old),'首页已更新。',409)
        new=render(old,request['items'])
        if old!=new:replace_page(home,state/'history',old,new,secrets.token_hex(16))
    finally:
        job.unlink(missing_ok=True)

if __name__=='__main__':
    os.umask(0o077)
    try:apply()
    except Exception as exc:print('Projection deferred:',type(exc).__name__)

