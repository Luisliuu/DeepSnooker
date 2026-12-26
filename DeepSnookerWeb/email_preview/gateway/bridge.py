"""Small HTML adapter; physics and polling stay on the existing version router."""
import http.client
import ipaddress
import json
import re
from pathlib import Path
from threading import BoundedSemaphore, Timer
from urllib.parse import parse_qs
from cloud import cookie, label, FRIEND, PERSONAL, WATCH
from accounts import AccountError
from table_chat import TableChat

ROOT = Path(__file__).resolve().parent
GAME = re.compile(r'/(?:en/)?(?:practice|match|game|flat|studio|duel)')
CLIENT = r'/(?:en/(?:lang-[0-9a-f]{12}/|ui/)?)?(?:static/[0-9a-f]{24}/)?client\.js'
SCRIPT = re.compile(r'(<script\b[^>]*?\bsrc=")('+CLIENT+')(")')
JS = 'text/javascript; charset=utf-8'
DAY_COOKIE = '__Host-DSDay'
DAY_VALUE = re.compile(r'[0-9]{1,8}\.[a-f0-9]{32}')


def table_cookies(raw, name, seat):
    """Only the selected seat and a daily marker may reach game servers."""
    assert name in (PERSONAL,FRIEND)
    parts = [name+'='+seat] if seat else []
    markers = [p.strip().partition('=')[2] for p in raw.split(';')
               if p.strip().startswith(DAY_COOKIE+'=')]
    if len(markers)==1 and DAY_VALUE.fullmatch(markers[0]):
        # The upstream collector checks the day and rotates expired markers.
        parts.append(DAY_COOKIE+'='+markers[0])
    return '; '.join(parts)


def table_response(fields, name):
    """Parse Set-Cookie separately. A response can issue both a seat and a marker."""
    seat = day = ''
    for key,value in fields:
        if key.lower()!='set-cookie':
            continue
        field,_,attrs=value.partition(';')
        k,_,v=field.partition('=')
        if k==name and re.fullmatch('[A-Za-z0-9_-]{43}',v):
            seat=v
        if k==DAY_COOKIE and DAY_VALUE.fullmatch(v):
            ttl=re.search(r'(?:^|;)\s*Max-Age=([0-9]{1,5})\s*(?:;|$)',attrs,re.I)
            if ttl and 0<int(ttl[1])<=86400:
                day=field+'; Path=/; Max-Age='+ttl[1]+'; Secure; HttpOnly; SameSite=Lax'
    return seat,day


class Bridge:
    def __init__(self, cloud, host):
        self.cloud, self.host = cloud, host
        self.pool = BoundedSemaphore(4)
        self.chat = TableChat()
        self.chat_slots = BoundedSemaphore(2)
        self.legacy_slots = BoundedSemaphore(4)
        self.observer = (ROOT/'observer.js').read_text('utf8')
        self.monitor = (ROOT/'monitor_link.js').read_bytes()

    def legacy_write(self, env, token, uid, path):
        # Old tabs opened before the update have no observer. Never retry their writes.
        nonce = env.get('HTTP_X_DEEPSNOOKER_ROOM','')
        if (env.get('HTTP_X_DS_METHOD')!='POST' or env.get('HTTP_X_DS_PLAYER') or
                not re.fullmatch(r'/api/(friend/)?(activity|step|reset|restore|cpu|decision|undo|redo)',path)
                or env.get('HTTP_ORIGIN')!='https://'+self.host or
                not re.fullmatch('[A-Za-z0-9_-]{24}',nonce) or not self.legacy_slots.acquire(False)):
            return
        context={k:env[k] for k in ('HTTP_COOKIE','HTTP_X_DS_SOURCE','HTTP_SEC_FETCH_SITE') if k in env}
        data=dict(scope=self.cloud.scope(uid),nonce=nonce,friend='/friend/' in path,active=True)
        def capture():
            try:
                self.sync(context,token,data)
            except (AccountError, OSError, http.client.HTTPException, ValueError):
                pass
            finally:
                self.legacy_slots.release()
        timer=Timer(1.5,capture)
        timer.daemon=True
        timer.start()

    def fetch(self, env, port, path, name=None, nonce=None):
        # Do not send account or unrelated seat cookies to any upstream.
        headers = {'Host': self.host, 'X-Real-IP': str(ipaddress.ip_address(env['HTTP_X_DS_SOURCE'])),
                   'Sec-Fetch-Site': env.get('HTTP_SEC_FETCH_SITE', 'none')}
        if name:
            raw = env.get('HTTP_COOKIE','')
            seat = cookie(raw, name)
            if name in (PERSONAL,FRIEND) and GAME.fullmatch(path):
                allowed = table_cookies(raw,name,seat)
                if allowed:
                    headers['Cookie'] = allowed
            elif seat:
                headers['Cookie'] = name+'='+seat
        if nonce:
            headers.update({'X-DeepSnooker-Room':nonce, 'X-DeepSnooker-Save':'1'})
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=4)
        try:
            conn.request('GET', path, headers=headers)
            res = conn.getresponse()
            data = res.read(3*1024*1024+1)
            if len(data) > 3*1024*1024 or res.getheader('Content-Encoding'):
                raise AccountError('Unexpected response', 502)
            fields=res.getheaders()
            meta={k.lower():v for k,v in fields if k.lower() not in ('set-cookie','_day')}
            if name in (PERSONAL,FRIEND) and GAME.fullmatch(path) and res.status==200:
                assigned,day=table_response(fields,name)
                if assigned:
                    meta['set-cookie']=name+'='+assigned+'; Path=/; Secure; HttpOnly; SameSite=Lax'
                if day:
                    meta['_day']=day
            return res.status,meta,data
        finally:
            conn.close()

    def personal(self, env):
        if cookie(env.get('HTTP_COOKIE',''), PERSONAL):
            code, meta, _ = self.fetch(env, 8803, '/legacy', PERSONAL)
            if code not in (200,204):
                raise AccountError('球桌版本暂不可用。', 503)
            if meta.get('x-ds-old') == '1':
                return 8794
        return 8801

    def page(self, env, headers, uid):
        path = env['PATH_INFO']
        duel = path.endswith('/duel')
        name = FRIEND if duel else PERSONAL
        if path.startswith('/en/') or path in ('/practice','/match'):
            port = 8816
        else:
            port = 8802 if duel else self.personal(env)
        if path.endswith('/practice') and env.get('QUERY_STRING') == 'mode=tutorial':
            path += '?mode=tutorial'
        code, meta, data = self.fetch(env, port, path, name)
        for key in ('set-cookie','location','content-language','x-deepsnooker-build',
                    'content-security-policy','referrer-policy','cross-origin-resource-policy'):
            if key in meta:
                headers[:] = [(k,v) for k,v in headers if k.lower()!=key]
                headers.append((key,meta[key]))
        if meta.get('_day'):
            headers.append(('Set-Cookie',meta['_day']))
        if code == 200 and meta.get('content-type','').startswith('text/html'):
            html = data.decode()
            scope = self.cloud.scope(uid)
            html = html.replace('<html ', '<html data-owner="'+scope+'" ', 1)
            html, count = SCRIPT.subn(r'\1/account/client\2\3', html)
            if not count:
                html = html.replace('</head>', '<script defer src="/account/observer.js"></script></head>',1)
            if duel and 'data-friend="1"' in html:
                html = html.replace('</head>', '<link rel="stylesheet" href="/account/table-chat.css">'
                    '<script defer src="/account/table-chat.js"></script></head>',1)
            data = html.encode()
        return code, meta.get('content-type','text/html'), data

    def client(self, env, path):
        if not re.fullmatch(CLIENT, path):
            raise AccountError('Not found', 404)
        port = 8816 if path.startswith('/en/') else 8801
        if path == '/client.js':
            port = self.personal(env)
        code, meta, data = self.fetch(env, port, path)
        if code == 404 and port == 8801:
            code, meta, data = self.fetch(env, 8802, path)
        if code != 200 or 'javascript' not in meta.get('content-type',''):
            raise AccountError('No client', 404)
        source = data.decode().replace("const key='ds.web.save.v1';",
             "const key='ds.web.save.v1.'+document.documentElement.dataset.owner;")
        source = source.replace("const started=Date.now();",
            "headers['X-DS-Player']=document.documentElement.dataset.owner;const started=Date.now();", 1)
        source = source.replace('remember(result,started);',
            "{remember(result,started);window.dsUpdate?.(path,result.state,nonce)}")
        return 200, JS, (self.observer+'\n'+source).encode()

    def messages(self, env, token, data, *, guest_seat=None):
        seat = guest_seat if guest_seat is not None else cookie(env.get('HTTP_COOKIE',''), FRIEND)
        nonce = data.get('nonce')
        if not seat or not isinstance(nonce,str) or not re.fullmatch('[A-Za-z0-9_-]{24}',nonce):
            raise AccountError('请先进入好友球桌。',403)
        if guest_seat is None:
            self.cloud.who(token, data.get('scope',''), seat)
        else:
            env = dict(env,HTTP_COOKIE=FRIEND+'='+seat)
        if not self.chat_slots.acquire(blocking=False):
            raise AccountError('Busy',503)
        try:
            status, _, raw = self.fetch(env,8802,'/api/friend/status',FRIEND)
            if status != 200:
                raise AccountError('房间暂不可用。',503)
            doc = json.loads(raw)
            if doc.get('nonce')!=nonce or not doc.get('friend'):
                raise AccountError('已离开房间。',410)
            if doc['friend'].get('viewer') is not False:
                raise AccountError('仅对局双方可见。',403)
            uid = self.cloud.who(token,data['scope'],seat,True) if guest_seat is None else None
            return self.chat.exchange(uid,seat,doc['friend'],data)
        finally:
            self.chat_slots.release()

    def sync(self, env, token, data):
        friend = data.get('friend') is True
        seat = cookie(env.get('HTTP_COOKIE',''), FRIEND if friend else PERSONAL)
        nonce = data.get('nonce')
        if not seat or not isinstance(nonce, str) or not re.fullmatch('[A-Za-z0-9_-]{24}',nonce):
            raise AccountError('球桌已变化。', 410)
        uid = self.cloud.who(token, data.get('scope',''), seat)
        if not self.pool.acquire(blocking=False):
            raise AccountError('Busy', 503)
        try:
            if friend:
                status, _, raw = self.fetch(env, 8802, '/api/friend/status', FRIEND)
            else:
                status, _, raw = self.fetch(env, self.personal(env), '/api/state', PERSONAL, nonce)
            if status != 200:
                raise AccountError('球桌状态暂不可用。', 410 if status==410 else 503)
            doc = json.loads(raw)
            if friend and (doc.get('nonce') != nonce or not doc.get('friend')):
                raise AccountError('好友房已变化。', 410)
            self.cloud.who(token, data['scope'], seat, True)
            active = data.get('active') is True
            if friend:
                f = doc['friend']
                mode = 'watch' if f['viewer'] else 'friend'
                desk = 'L-'+self.cloud.tag('friend/'+str(f['watch'] or f['code']))[:8].upper()
                self.cloud.record(uid, desk, mode, None, active and f['phase']=='playing')
                return {'saved':False, 'desk':desk}
            s = doc['state']
            desk = 'P-'+self.cloud.tag('personal/'+seat)[:8].upper()
            saved = self.cloud.save(uid, doc, data.get('reset') is True)
            self.cloud.record(uid, desk, label(s), s['shots'], active and not s['done'] and s['version']>1)
            return {'saved':saved, 'desk':desk, 'version':s['version'], 'finished':bool(s['done'])}
        finally:
            self.pool.release()

    def admin(self, env):
        if env.get('HTTP_SEC_FETCH_SITE','none') not in ('none','same-origin'):
            raise AccountError('Forbidden', 403)
        path = env['PATH_INFO']
        if path == '/monitor/ui.js':
            code, meta, raw = self.fetch(env, 8804, path)
            if code != 200 or 'javascript' not in meta.get('content-type',''):
                raise AccountError('Unavailable',503)
            return 200, JS, raw+b'\n;\n'+self.monitor
        if not cookie(env.get('HTTP_COOKIE',''), WATCH):
            raise AccountError('请先登录监控。', 401)
        code, meta, raw = self.fetch(env, 8804, '/monitor/data', WATCH)
        if code != 200 or 'tables' not in json.loads(raw):
            raise AccountError('请登录监控。', code if code in (401,403,429) else 503)
        if path == '/monitor/players/data':
            day = parse_qs(env.get('QUERY_STRING',''),max_num_fields=2).get('day',[''])[0]
            return 200, 'application/json', json.dumps(self.cloud.report(day)).encode()
        if path == '/monitor/players':
            return 200, 'text/html; charset=utf-8', (ROOT/'players.html').read_bytes()
        raise AccountError('Not found', 404)
