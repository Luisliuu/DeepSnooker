"""Add a second table pool to an existing private monitor without taking over login."""
import argparse
import http.client
from http.cookies import SimpleCookie
import ipaddress
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from monitor import App, assets, history, read_feed


class Combined:
    # Reuse response headers, content encoding and error handling. The primary
    # owns all sessions. No verifier, login form submissions or game requests here.
    __call__ = App.__call__

    def __init__(self, host, upstream, cookie, feed):
        self.host = host
        self.upstream = upstream
        self.cookie = cookie
        self.feed = feed
        self.port = int(re.fullmatch(r'tables-([0-9]{4,5})\.js', feed.name)[1])
        self.assets = assets()

    def primary(self, path, ip, value):
        con = http.client.HTTPConnection('127.0.0.1', self.upstream, timeout=3)
        try:
            con.request('GET',path,headers={'Host':self.host, 'X-Real-IP':ip,
                        'Cookie':self.cookie+'='+value, 'Sec-Fetch-Site':'same-origin'})
            reply = con.getresponse()
            if reply.status != 200:
                return (reply.status if reply.status in (401,403,429) else 503), {}
            raw = reply.read(2097153)
            if len(raw)>2097152 or not reply.getheader('Content-Type','').startswith('application/json'):
                return 503, {}
            doc = json.loads(raw)
            if not isinstance(doc,dict) or ('days' if path.endswith('/history') else 'tables') not in doc:
                return 503, {}
            return 200, doc
        finally:
            con.close()

    def route(self, env):
        method, path = env['REQUEST_METHOD'], env['PATH_INFO']
        if env.get('REMOTE_ADDR')!='127.0.0.1' or env.get('HTTP_HOST','').lower()!=self.host:
            return 403, {}
        if env.get('HTTP_ORIGIN','https://'+self.host)!='https://'+self.host:
            return 403, {}
        if path in self.assets and method in ('GET','HEAD'):
            return 200, self.assets[path]
        if env.get('HTTP_SEC_FETCH_SITE','none') not in ('none','same-origin'):
            return 403, {}
        if path not in ('/monitor/data','/monitor/history'):
            return 404, {}
        if method!='GET':
            return 405, {}
        ip = str(ipaddress.ip_address(env.get('HTTP_X_REAL_IP','')))
        auth = SimpleCookie(env.get('HTTP_COOKIE','')).get(self.cookie)
        if not auth or not re.fullmatch(r'[\w-]{43}', auth.value, re.ASCII):
            return 401, {}
        try:
            code, result = self.primary(path, ip, auth.value)
        except (OSError,http.client.HTTPException,ValueError,RecursionError):
            return 503, {}
        if code!=200:
            return code, {}
        try:
            if path.endswith('/history'):
                side = history(self.feed.with_name(f'usage-{self.port}.json'))
            else:
                side = read_feed(self.feed,self.port)
                if not all(t['mode']=='friend' and 'phase' in t for t in side['tables']):
                    raise ValueError('Wrong feed')
            result['friend'] = side
        except (OSError,KeyError,TypeError,ValueError,RecursionError,OverflowError):
            # A lost friend heartbeat must not look like eight empty tables.
            result['friend'] = None
        return 200, result


if __name__=='__main__':
    from waitress import serve
    parser = argparse.ArgumentParser()
    parser.add_argument('--host',required=True)
    parser.add_argument('--upstream',type=int,required=True)
    parser.add_argument('--port',type=int,required=True)
    parser.add_argument('--cookie',default='__Secure-ds-watch')
    parser.add_argument('--feed',type=Path,required=True)
    args=parser.parse_args()
    if (not re.fullmatch(r'[a-z0-9.-]+',args.host) or not re.fullmatch(r'[A-Za-z0-9_-]+',args.cookie)
            or not all(1024<=n<=65535 for n in (args.port,args.upstream)) or args.port==args.upstream):
        parser.error('Invalid local monitor configuration')
    serve(Combined(args.host,args.upstream,args.cookie,args.feed),listen=f'127.0.0.1:{args.port}',
          threads=4,connection_limit=64,max_request_body_size=1024,max_request_header_size=16384,
          channel_timeout=25,expose_tracebacks=False,ident='DeepSnooker')
