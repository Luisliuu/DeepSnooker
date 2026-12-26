"""Signed bulletin protocol and narrowly scoped HTML transformation. No user HTML."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time

HOST = 'direct.deepsnookerstudio.com'
ROUTE = '/notices/editor-v1'
NS = 'bulletin@direct.deepsnookerstudio.com'
IDENTITY = 'publisher'
HOME = Path('/opt/deepsnooker-board/public/index.html')
ROOT = Path(__file__).resolve().parent
MAX = 24576
IMPORTANT, REGULAR = '<!-- current notice -->', '<!-- regular notice -->'
BEG, END = '<!--DS-author-v1-->', '<!--/DS-author-v1-->'
MARK = '<script type="application/json" id="ds-bulletin">'
STATE = '<script type="application/json" id="ds-author-data">'
FIELDS = dict(title=60, text=1200, titleEn=100, textEn=2000, line=90, lineEn=160)

class Problem(Exception):
    def __init__(self, msg, code=400):
        self.code = code
        super().__init__(msg)

def insist(ok, msg='公告格式错误，请重新打开编辑器。', code=400):
    if not ok:
        raise Problem(msg,code)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def pack(value):
    return json.dumps(value, ensure_ascii=False, separators=(',',':'),allow_nan=False).encode()

def validate(obj, fresh=True):
    insist(type(obj) is dict and obj.keys() == FIELDS.keys() | {'important','ticker','until'})
    for k,n in FIELDS.items():
        v=obj[k]
        insist(isinstance(v,str) and len(v)<=n and v==v.strip() and not re.search(r'[\x00-\x09\x0b-\x1f\x7f\ud800-\udfff\u202a-\u202e\u2066-\u2069]',v))
        if k not in ('text','textEn'):
            insist('\n' not in v,'标题与滚动提醒请写成一行。')
    insist(obj['title'] and obj['text'],'请填写中文标题和正文。')
    insist(bool(obj['titleEn'])==bool(obj['textEn']),'英文标题和正文需一起填写，或同时留空。')
    insist(type(obj['important']) is bool and type(obj['ticker']) is bool)
    end=obj['until']
    insist(type(end) is int and 0<=end<=4102444800000)
    if fresh and end:
        insist(end>int(time.time()*1000)+15000,'截止时间至少要晚于当前时间 15 秒。')
    if obj['ticker']:
        insist(end,'启用对战提醒时需要指定截止时间。')
    else:
        insist(not obj['line'] and not obj['lineEn'])
    return obj

def block(s,tag):
    insist(s.count(tag)==1,'首页结构已变化，暂停写入。',409)
    left=s.index(tag)
    right=s.find('</script>',left)
    insist(right>left,'公告标记不完整。',409)
    return s[left:right+9],s[left+len(tag):right]

def current(data):
    s=data.decode('utf-8')
    insist(s.count(IMPORTANT)==s.count(REGULAR)==1,'首页的公告区域已变更。',409)
    raw,value=block(s,MARK)
    ticker=json.loads(value)
    insist(isinstance(ticker,dict) and type(ticker.get('until')) is int)
    item=None
    rev=''
    if BEG in s or END in s or STATE in s:
        insist(s.count(BEG)==s.count(END)==1 and s.index(BEG)<s.index(END),'公告区域有冲突。',409)
        state=json.loads(base64.b64decode(json.loads(block(s,STATE)[1]),validate=True))
        rev=state['revision']
        if state['notice'] is not None:
            item=validate(state['notice'],False)
    live=bool(ticker.get('until',0)>time.time()*1000)
    blocked='id="ds-maint"' in s or (live and ticker.get('id')!=rev)
    return dict(version=digest(data), revision=rev, notice=item, blocked=blocked)

# A base64-encoded UTF-8 JSON string survives the existing English page translator.
# All text goes into textContent, never a browser HTML parser.
DISPLAY = """<div class="maintenance" hidden id="ds-author" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere"><strong style="color:var(--gold);display:block"></strong><span></span></div><script>
(()=>{
 const el=document.getElementById('ds-author');
 const bytes=Uint8Array.from(atob(JSON.parse(document.getElementById('ds-author-data').textContent)),x=>x.charCodeAt(0));
 const v=JSON.parse(new TextDecoder().decode(bytes)).notice;
 const en=document.documentElement.lang.startsWith('en')&&v.textEn;
 el.firstChild.textContent=en?v.titleEn:v.title;
 el.lastChild.textContent=en?v.textEn:v.text;
 const sync=()=>{el.hidden=!!v.until&&Date.now()>=v.until};
 sync();
 if(v.until&&!el.hidden){const timer=setInterval(()=>{sync();if(el.hidden)clearInterval(timer)},10000);window.addEventListener('pageshow',sync)}
})();
</script>"""

def change(data,req):
    status=current(data)
    insist(status['version']==req['version'],'官网已被其他操作更新，请刷新线上状态后重新确认。',409)
    insist(not status['blocked'],'当前有其他维护公告或对战提醒，暂时不能覆盖。',409)
    item=req['notice']
    rev=req['id']
    insist(isinstance(rev,str) and re.fullmatch('[0-9a-f]{32}',rev))
    if item is None:
        insist(status['notice'] is not None,'当前没有可撤下的公告。',409)
    else:
        validate(item)
    s=data.decode()
    if BEG in s:
        start=s.index(BEG)
        stop=s.index(END,start)+len(END)
        insist(s[:start].endswith((IMPORTANT,REGULAR)) and STATE in s[start:stop] and stop-start<36000,'公告标记与网站版本不匹配。',409)
        s=s[:start]+s[stop:]
    where=IMPORTANT if item and item['important'] else REGULAR
    blob=base64.b64encode(pack(dict(revision=rev,notice=item))).decode()
    segment=BEG+STATE+'"'+blob+'"</script>'+(DISPLAY if item else '')+END
    s=s.replace(where,where+segment,1)
    old=block(s,MARK)[0]
    ticker=dict(id=rev,zh='',en='',until=0)
    if item and item['ticker']:
        ticker.update(zh=item['line'] or item['title'], en=item['lineEn'] or item['titleEn'] or
                      'New announcement on the home page.', until=item['until'])
    value=json.dumps(ticker,ensure_ascii=True,separators=(',',':')).replace('<',r'\u003c')
    tag=MARK+value+'</script>'
    s=s.replace(old,tag,1)
    insist(len(s[:s.index(tag)+len(tag)].encode())<=2048,'滚动提醒超出首页读取上限，请缩短中英文短句。')
    out=s.encode()
    insist(current(out)['revision']==rev)
    return out

def keytool():
    return str(Path(os.environ['SystemRoot'])/'System32/OpenSSH/ssh-keygen.exe') if os.name=='nt' else '/usr/bin/ssh-keygen'

def sign(key,action,version='',notice=None):
    rid=secrets.token_hex(16)
    raw=pack(dict(action=action,version=version,notice=notice,id=rid,at=int(time.time())))
    result=subprocess.run([keytool(),'-Y','sign','-f',str(key),'-n',NS],input=raw,
                          capture_output=True,timeout=10,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    insist(result.returncode==0,'本机签名失败，请检查发布设备的授权和 OpenSSH。',503)
    return pack(dict(payload=base64.b64encode(raw).decode(),sig=result.stdout.decode('ascii').replace('\r\n','\n'))),rid

def verify(body,allowed):
    insist(0<len(body)<=MAX,'请求过大。',413)
    try:
        doc=json.loads(body)
        raw=base64.b64decode(doc['payload'],validate=True)
        sig=doc['sig'].encode('ascii')
        req=json.loads(raw)
        if (len(sig)>1200 or not sig.startswith(b'-----BEGIN SSH SIGNATURE-----') or
            type(req) is not dict or set(req)!={'action','version','notice','id','at'} or
            type(req['at']) is not int or abs(time.time()-req['at'])>100 or
            not isinstance(req['id'],str) or not re.fullmatch('[0-9a-f]{32}',req['id'])):
            raise ValueError()
    except (KeyError,ValueError,TypeError,RecursionError,AttributeError):
        raise Problem('签名无效或已过期，请校准电脑时钟。',403) from None
    with tempfile.TemporaryDirectory() as folder:
        proof=Path(folder)/'sig'
        proof.write_bytes(sig)
        run=subprocess.run([keytool(),'-Y','verify','-f',str(allowed),'-I',IDENTITY,'-n',NS,'-s',str(proof)],
                           input=raw,capture_output=True,timeout=5,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    insist(run.returncode==0,'签名未通过，当前设备未获授权。',403)
    insist(req['action'] in ('status','update','check'))
    return req

