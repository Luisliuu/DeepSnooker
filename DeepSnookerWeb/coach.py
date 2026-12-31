"""Small, non-predictive coaching features from committed replay events."""
from collections import Counter
from math import acos, degrees, dist, hypot, isfinite

from deepsnooker.common.geometry import segment_dist


KINDS = ('rail', 'long', 'cut', 'standard')
COLORS = ('yellow','green','brown','blue','pink','black')


def pockets(w, length):
    return dict(zip(('LB','RB','LM','RM','LT','RT'),
                    ((0,0),(w,0),(0,length/2),(w,length/2),(0,length),(w,length))))


def angle(a,b):
    mag=hypot(*a)*hypot(*b)
    if mag < 1e-8:
        return 180
    return degrees(acos(max(-1,min(1,(a[0]*b[0]+a[1]*b[1])/mag))))


def vec(a,b):
    return b[0]-a[0], b[1]-a[1]


def route(balls, key, pocket, dims):
    """Test two clear segments via the ghost ball. No prediction of jaw contacts."""
    w,length,d=dims
    t,c=balls[key],balls['cue']
    delta=vec(t,pocket)
    size=hypot(*delta)
    if size<1e-5:
        return None
    g=(t[0]-d*delta[0]/size,t[1]-d*delta[1]/size)
    if not (d/2<=g[0]<=w-d/2 and d/2<=g[1]<=length-d/2):
        return None
    cut=angle(vec(c,g),delta)
    if cut>75:
        return None
    for k,p in balls.items():
        if k not in (key,'cue') and (segment_dist(p,c,g)<d or segment_dist(p,t,pocket)<d):
            return None
    return cut


def legal(s,seat):
    balls=s['balls']
    if s.get('eight'):
        side=(s.get('groups') or [None,None])[seat]
        ids=[k for k in balls if k not in ('cue','8') and (side is None or int(int(k)>8)==side)]
        return ids or (['8'] if '8' in balls else [])
    on=s.get('nomination') or s.get('on')
    return [k for k in balls if (k==on or on=='red' and k.startswith('red') or on=='color' and k in COLORS)]


def direct_attempt(r,first,hit,dims):
    """Require observed initial object motion towards an unobstructed pocket."""
    before=r['before']
    if (before.get('opening') or r.get('free_ball_used') or before.get('free_ball')
        or len(r.get('first_contacts') or [first])!=1 or first not in legal(before,r['player'])):
        return None
    if any(e['kind']=='rail' and e.get('ball')=='cue' and e['ms']<=hit['ms'] for e in r['events']):
        return None
    start=r['start']
    t,c=start[first],start['cue']
    paths=r['paths'].get(first,())
    w,length,d=dims
    stop=min((e['ms'] for e in r['events'] if e['ms']>hit['ms'] and (
        e.get('ball')==first or first in e.get('balls',()))),default=1e9)
    p=next((p[:2] for ms,p in zip(r['ticks'],paths)
            if hit['ms']<ms<=stop and dist(t,p[:2])>=.008),None)
    if not p:
        return None
    direction=vec(t,p)
    options=[]
    for name,pos in pockets(w,length).items():
        error=angle(direction,vec(t,pos))
        if error>5:
            continue
        cut=route(start,first,pos,dims)
        if cut is not None:
            options.append((error,name,cut))
    if not options:
        return None
    _,name,cut=min(options)
    near=min(t[0],w-t[0],t[1],length-t[1])<=2*d
    kind='rail' if near else 'long' if dist(c,t)>=length/2 else 'cut' if cut>=35 else 'standard'
    ok=not r['foul'] and not r['penalty'] and r['pots'].get(first)==name
    return dict(kind=kind,ok=ok,pocket=name,cut=round(cut),distance=round(dist(c,t),2))


def measure(r):
    s,before=r['state'],r.get('before') or {}
    first=r.get('first')
    start=r.get('start') or {}
    if not (first and first in start and 'cue' in start and r.get('paths') and r.get('ticks') and
            before.get('mode')=='match' and before.get('balls') and not before.get('opening')):
        return {}
    hit=next((e for e in r.get('events',()) if e['kind']=='contact' and 'cue' in e['balls']
              and first in e['balls']),None)
    if not hit:
        return {}
    dims=(1.270,2.540,.05715) if before['preset']=='heyball' else (1.778,3.569,.0525)
    w,length,d=dims
    seat=r['player']
    out={}
    attempt=direct_attempt(r,first,hit,dims)
    if attempt:
        out.update(attempt)
    if (not r.get('foul') and not r.get('scratch') and not r['penalty'] and r['points']>0
        and not s['done'] and s['turn']==seat and not s.get('pending') and not s.get('in_hand')
        and not s.get('tie_choice') and s.get('balls',{}).get('cue') and legal(s,seat)):
        after=s['balls']
        line=any(route(after,key,pos,dims) is not None for key in legal(s,seat)
                 for pos in pockets(w,length).values())
        path=[p[:2] for ms,p in zip(r['ticks'],r['paths'].get('cue',())) if ms>=hit['ms']]
        leave=dict(line=line)
        if len(path)>1 and dist(path[-1],after['cue'])<.002:
            travel=sum(dist(a,b) for a,b in zip(path,path[1:]))
            if isfinite(travel):
                leave['mm']=round(travel*1000)
        out['leave']=leave
    # Keep a small editable drill, never the replay trajectory or a private link.
    if attempt and (not attempt['ok'] or out.get('leave',{}).get('line') is False):
        balls={'cue':start['cue'],first:start[first]}
        if attempt['ok']:
            choices=[k for k in legal(s,seat) if k in start and k!=first]
            if not choices:
                return out
            other=min(choices,key=lambda k:dist(s['balls']['cue'],s['balls'][k]))
            balls[other]=start[other]
        out['drill']=dict(balls=balls,target=first,pocket=out['pocket'],cut=out['cut'],
                          distance=out['distance'],cloth=before.get('cloth','standard'),
                          follow=other if attempt['ok'] else None)
    return out


def collect(events,seat):
    counts=Counter()
    examples={}
    n=0
    prev=False
    for e in events:
        if not e['shot']:
            if e['turn']!=seat:
                prev=False
            continue
        n+=1
        if e['player']!=seat:
            prev=False
            continue
        if prev:
            counts['next']+=1
            counts['continued']+=int(not e['foul'] and not e['penalty'] and
                (e['points']>0 or '8' in e['pots'] and e['done'] and e['winner']==seat))
        mark=e.get('markers',{}).get('coach',{})
        prev='leave' in mark
        if prev:
            info=mark['leave']
            counts['leaves']+=1
            counts['open']+=int(info['line'])
            if 'mm' in info:
                counts['mm']+=info['mm']
                counts['measured']+=1
        if 'kind' in mark:
            kind=mark['kind']
            counts[kind]+=1
            counts[kind+'OK']+=int(mark['ok'])
            if 'drill' in mark:
                examples['leave' if mark['ok'] else kind]=dict(mark['drill'],shot=n)
    return dict(counts=dict(counts),examples=examples)


def merge(bucket,row,entry):
    info=row.get('coach') or {}
    bucket['counts'].update(info.get('counts',{}))
    if len(bucket['trend'])<30:
        bucket['trend'].append(dict(at=entry['stamp'],won=row['won'],shots=row['shots'],
                                    pots=row['productive'],high=row['high']))
    for kind,example in info.get('examples',{}).items():
        if kind not in bucket['examples']:
            bucket['examples'][kind]=dict(example,at=entry['stamp'],id=entry['id'])
