"""Synthetic, private WSGI trial against a verified single release. No socket required."""
import argparse
import io
import json
import math
import os
import sys
import subprocess
import tempfile
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

clock = time.monotonic
origin = 'https://release.example.com'


def run(root, levels, cycles, spacing, *, varied=False):
    root = Path(root).resolve()
    sys.path.insert(0,str(root/'releases'/'trial'/'app'))
    import rollout as r
    config = dict(origin=origin, port=18791, jobs=2, tables=max(n for n,_ in levels),
                  db=str(root/'tables.sqlite3'), key=str(root/'private'/'resume.key'), stats=True, grace=120)
    assert not (root/'active.json').exists()
    r.atomic(root/'active.json', dict(active='trial',previous=None))
    g = r.Gateway(root,config)
    seats, versions = {}, {}
    def request(i, cmd, data=None):
        body = json.dumps(data).encode() if data is not None else b''
        e = dict(HTTP_HOST='release.example.com',HTTP_ORIGIN=origin,REMOTE_ADDR='127.0.0.1',
                 HTTP_X_REAL_IP='127.0.0.'+str(i+10),PATH_INFO='/api/'+cmd.partition('?')[0],QUERY_STRING=cmd.partition('?')[2],
                 REQUEST_METHOD='POST' if body else 'GET',CONTENT_TYPE='application/json',
                 CONTENT_LENGTH=str(len(body)),HTTP_X_DEEPSNOOKER_SAVE='1')
        if i in seats:
            e['HTTP_COOKIE'], e['HTTP_X_DEEPSNOOKER_ROOM'] = seats[i]
        e['wsgi.input']=io.BytesIO(body)
        reply=[]
        start=clock()
        raw=b''.join(g(e,lambda s,h:reply.append((int(s[:3]),dict(h)))))
        code, hdr=reply[0]
        val=json.loads(raw) if raw else {}
        if code==200 and cmd=='enter':
            seats[i]=(hdr['Set-Cookie'].split(';')[0],val['nonce'])
            versions[i]=1
        if code==200 and cmd in ('reset','cpu','step'):
            assert val['state']['version']==versions[i]+1
            versions[i]+=1
        return code,clock()-start,val

    def stats(times):
        if not times:return [0]
        times.sort()
        return [len(times),*[round(1000*times[math.ceil(q*len(times))-1]) for q in (.5,.95,1)]]

    try:
        with ThreadPoolExecutor(config['tables']) as pool:
            for n,legacy in levels:
                for i in range(len(seats),n):
                    assert request(i,'enter',{})[0]==200
                    time.sleep(.36)
                g.gate.stats.clear()
                base=clock()+.15
                def player(i):
                    ai = i%5<3
                    results=[]
                    def call(cmd,**args):
                        code,dt,value=request(i,cmd,dict(version=versions[i],**args))
                        results.append((cmd,code,dt))
                        if cmd not in ('clearance','preview') and code!=200:
                            raise RuntimeError((i,cmd,code))
                        return value
                    def until(t):
                        while clock()+2.6<t:
                            time.sleep(2.6)
                            code,dt,v=request(i,'state?since='+str(versions[i]))
                            results.append(('poll',code,dt))
                        time.sleep(max(0,t-clock()))
                    for k in range(cycles):
                        t=base+spacing*(2*k+i/n)
                        until(t)
                        if ai:call('reset',mode='match',cpu=1,preset='rack',level='standard')
                        else:call('reset',mode='practice',preset='practice')
                        def human(j):
                            a=dict(azimuth_deg=88.4 if ai else 47+.2*(i%11),drive=round(2.6+.13*((i+j)%8),2),elevation_deg=1.5)
                            if varied:
                                # Distinct commands across seats and cycles, including
                                # rematches. Keep the same drive mix and AI budget.
                                # The nominal cut on seat 30 in cycle two
                                # fouls, so mirror the angle for both builds.
                                direction = -1 if (n,i,j)==(40,30,1) else 1
                                a['azimuth_deg'] = round(a['azimuth_deg'] + (i-n/2)*.002*direction + .0003*j, 5)
                            if legacy:
                                for z in range(4):
                                    pose=dict(a,azimuth_deg=a['azimuth_deg']+.1*(3-z))
                                    call('clearance',action=pose)
                                    if i%4==0 and z in (1,3):call('preview',action=pose)
                                    time.sleep(.065)
                            return call('step',action=a)['state']
                        s=human(k)
                        until(t+spacing)
                        if ai:
                            assert s['turn']==1 and not s['pending']
                            call('cpu')
                        else:
                            call('reset',mode='practice',preset='practice')
                            human(k+1)
                    assert request(i,'state')[2]['state']['version']==versions[i]
                    return results
                results=sum(pool.map(player,range(n)),[])
                elapsed=round(clock()-base,2)
                snap=g.sweep()
                assert not snap['degraded'] and snap['used']==n
                print('DSRESULT',n,'server' if legacy else ('varied' if varied else 'wasm'),elapsed,'peakQ',g.gate.stats['peak_waiting'],
                      'errors',dict(Counter(c+str(s) for c,s,d in results if s not in (200,204))),
                      {kind:stats([d for c,s,d in results if c==kind and s in (200,204)])
                       for kind in ('step','cpu','preview','clearance','poll')}, flush=True)
    finally:
        g.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app',type=Path,help='Standalone web release app folder, including rollout.py')
    parser.add_argument('--varied',action='store_true',help='Use a distinct line of aim per table and cycle')
    parser.add_argument('--staged',action='store_true',help=argparse.SUPPRESS)
    group=parser.add_mutually_exclusive_group()
    group.add_argument('--full',action='store_true',help='Run all five levels on a local test host')
    group.add_argument('--forty',choices=('control','repeat','distinct'),
                       help='40 seats, 11 s between actions. Use separate original and candidate app copies.')
    args=parser.parse_args()
    os.environ['OPENBLAS_NUM_THREADS']='1'
    src=args.app.resolve()
    if args.staged:
        if args.forty:
            run(src,[(40,False)],4 if args.forty=='distinct' else 2,11,varied=args.forty!='repeat')
        elif args.full:
            # "wasm" means previews/clearance stay off the server. No
            # browser runs inside this isolated WSGI workload.
            run(src,[(24,False),(32,False),(40,True),(40,False),(48,False)],2,11,varied=args.varied)
        else:
            run(src,[(8,False),(8,True)],1,2.8,varied=args.varied)
    else:
        sys.path.insert(0,str(src))
        import rollout
        with tempfile.TemporaryDirectory() as d:
            rollout.stage(Path(d),'trial',src)
            # End the child interpreter before cleaning loaded Windows DLLs.
            flags = [flag for flag in ('--varied','--full') if flag in sys.argv]
            if args.forty:
                flags += ['--forty',args.forty]
            subprocess.run([sys.executable,'-IB',__file__,d,'--staged',*flags],check=True)
