"""Unprivileged HTTPS upstream. Only signed requests reach the write queue."""
from http import HTTPStatus
from threading import Lock
import os
import time
from core import ROOT, HOME, HOST, ROUTE, MAX, Path, Problem, current, change, pack, verify, insist

QUEUE=Path('/run/ds-notice-api')
ALLOWED=ROOT/'allowed'
lock=Lock()
last=[]

def submit(body,req):
    tmp=QUEUE/'inbound'
    pending=QUEUE/'pending'
    insist(not pending.exists(),'已有发布正在处理，请稍后刷新。',409)
    tmp.write_bytes(body)
    os.replace(tmp,pending)
    for _ in range(80):
        state=current(HOME.read_bytes())
        if state['revision']==req['id']:
            return state
        if not pending.exists():
            state=current(HOME.read_bytes())
            insist(state['revision']==req['id'],'内容已变化或写入未完成，请刷新线上状态。',409)
            return state
        time.sleep(.1)
    raise Problem('未收到写入确认，请先刷新线上状态。',503)

def handle(env):
    insist(env.get('PATH_INFO')==ROUTE and env.get('HTTP_HOST')==HOST,'Not found',404)
    insist(env.get('REQUEST_METHOD')=='POST','POST only',405)
    insist(env.get('CONTENT_TYPE')=='application/json','Unsupported media type',415)
    n=env.get('CONTENT_LENGTH','')
    insist(n.isdigit() and 0<int(n)<=MAX,'Bad size',413)
    data=env['wsgi.input'].read(int(n))
    insist(len(data)==int(n))
    if not lock.acquire(blocking=False):
        raise Problem('发布服务正忙，请稍后刷新。',429)
    try:
        now=time.monotonic()
        last[:]=[x for x in last if now-x<10]
        insist(len(last)<35,'请求频繁，请稍后重试。',429)
        last.append(now)
        req=verify(data,ALLOWED)
        page=HOME.read_bytes()
        if req['action']=='status':
            result=current(page)
        else:
            candidate=change(page,req)
            if req['action']=='check':
                result=current(candidate)
                result['previewOnly']=True
            else:
                result=submit(data,req)
        return result
    finally:
        lock.release()

def application(env,start):
    try:
        result=handle(env)
        body=pack(result)
        code=200
    except Problem as exc:
        code=exc.code
        body=pack(dict(error=str(exc)))
    except Exception:
        code=503
        body=pack(dict(error='公告服务暂时不可用。'))
    start(str(code)+' '+HTTPStatus(code).phrase,[('Content-Type','application/json; charset=utf-8'),
          ('Cache-Control','no-store'),('X-Content-Type-Options','nosniff')])
    return [body]

if __name__=='__main__':
    from waitress import serve
    serve(application,host='127.0.0.1',port=8857,threads=3,connection_limit=18,
          channel_timeout=15,max_request_header_size=12288,max_request_body_size=MAX,
          clear_untrusted_proxy_headers=True,expose_tracebacks=False)

