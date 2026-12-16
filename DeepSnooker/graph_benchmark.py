"""GraspSnooker-inspired structure test. No match footage or author weights.
Run in this folder. Requires NumPy. All supervision comes from an explicit rule.
"""
import os
for k in ['OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS']:
    os.environ[k]='1'
import json, random, hashlib
from pathlib import Path
import numpy as np
from geometry import candidates, COLORS, POCKETS, W, L, D, m

N=12
ids=['red'+str(i) for i in range(1,7)]+list(COLORS)
pids=list(POCKETS)
def layouts(n, seed):
    rng=random.Random(seed)
    data=[]
    attempts=0
    while len(data)<n:
        attempts+=1
        b={}
        for k in ['cue',*ids]:
            while True:
                pt=(rng.uniform(.07,W-.07),rng.uniform(.07,L-.07))
                if all(m.dist(pt,q)>D+.002 for q in b.values()): break
            b[k]=pt
        s={'on':rng.choice(['red','color']),'balls':b}
        a=candidates(s)
        if len(set(x['target'] for x in a))<2: continue
        data.append(s)
    return data,attempts

def encode(scenes):
    xy=np.array([[s['balls'][i] for i in ids] for s in scenes])
    cue=np.array([s['balls']['cue'] for s in scenes])[:,None]
    b=len(scenes)
    norm=lambda x:np.linalg.norm(x,axis=-1)
    vec=xy-cue
    dist=norm(vec)
    edge=norm(xy[:,:,None]-xy[:,None,:])
    align=vec@vec.transpose(0,2,1)/(dist[:,:,None]*dist[:,None,:])
    neighbors=np.argsort(edge,axis=-1)[:,:,1:9]
    weight=np.exp(-edge/1.3+.5*align)
    adj=np.zeros_like(weight)
    np.put_along_axis(adj,neighbors,np.take_along_axis(weight,neighbors,axis=-1),axis=-1)
    adj/=adj.sum(-1,keepdims=True)
    legal=np.array([[i.startswith('red')==(s['on']=='red') for i in ids] for s in scenes])
    to_p=np.array(list(POCKETS.values()))[None,None]-xy[:,:,None,:]
    length=norm(to_p)
    u=to_p/length[...,None]
    ray=vec[:,:,None,:]-D*u
    travel=norm(ray)
    cosine=(ray*u).sum(-1)/travel
    feasible=np.zeros((b,N,6))
    truth=np.empty((b,2),dtype=int)
    for i,s in enumerate(scenes):
        shots=candidates(s)
        for j,a in enumerate(shots):
            t,p=ids.index(a['target']),pids.index(a['pocket'])
            feasible[i,t,p]=1
            if j==0: truth[i]=[t,p]
    # 7 category indicators, xy, cue distance and 6 x (length, cosine, feasible).
    color=np.broadcast_to(np.eye(7)[[0]*6+list(range(1,7))],(b,N,7))
    X=np.concatenate((color,xy/[W,L],dist[:,:,None]/L,length/L,cosine,feasible),-1)
    assert X.shape==(b,N,28)
    return X,adj,legal,truth,travel,length,cosine,feasible.astype(bool)

def softmax(z):
    z=np.exp(z-z.max(-1,keepdims=True))
    return z/z.sum(-1,keepdims=True)

def init(seed,h=32):
    r=np.random.default_rng(seed)
    return {k:r.normal(size=(i,j))/np.sqrt(i) for k,i,j in
            [('W',28,h),('U',28,h),('V',h,h),('T',h,h),('B',h,1),('P',h,6)]}

def forward(params,data,grad=False):
    x,A,legal,y=data[:4]
    n=len(x)
    W,U,V,T,B,P=params.values()
    ax=A@x
    h=np.tanh(x@W+ax@U)
    ah=A@h
    z=np.tanh(h@V+ah@T)
    q=softmax(np.where(legal,(z@B)[...,0],-1e9))
    pooled=(q[...,None]*z).sum(1)
    p=softmax(pooled@P)
    i=np.arange(n)
    loss=-np.log(q[i,y[:,0]]).mean()-np.log(p[i,y[:,1]]).mean()
    if not grad: return q,p,float(loss)
    dp=p.copy()
    dp[i,y[:,1]]-=1
    dp/=n
    dv=dp@P.T
    dq=(z*dv[:,None]).sum(-1)
    db=q.copy()
    db[i,y[:,0]]-=1
    db=db/n+q*(dq-(q*dq).sum(-1,keepdims=True))
    dz=(db[...,None]@B.T+q[...,None]*dv[:,None])*(1-z*z)
    dh=(dz@V.T+A.transpose(0,2,1)@(dz@T.T))*(1-h*h)
    def cross(a,b):
        return a.reshape(-1,a.shape[-1]).T@b.reshape(-1,b.shape[-1])
    return float(loss),{'W':cross(x,dh),'U':cross(ax,dh),'V':cross(h,dz),
        'T':cross(ah,dz),'B':cross(z,db[...,None]),'P':pooled.T@dp}

def slice_data(d,idx,graph=True):
    a=[v[idx] for v in d]
    if not graph: a[1]=np.zeros_like(a[1])
    return a

def metrics(pair,d):
    y=d[3]
    hit=pair==y
    ok=d[-1][np.arange(len(y)),pair[:,0],pair[:,1]]
    return dict(ball=int(hit[:,0].sum()),pocket=int(hit[:,1].sum()),
                joint=int(hit.all(-1).sum()),infeasible=int((~ok).sum()),n=len(y))

def choose(scores):
    return np.array(np.unravel_index(scores.reshape(len(scores),-1).argmax(1),(N,6))).T

def fit(d,seed,graph=True,epochs=30):
    r=np.random.default_rng(seed)
    params=init(seed)
    mt={k:np.zeros_like(w) for k,w in params.items()}
    vt={k:np.zeros_like(w) for k,w in params.items()}
    valid=slice_data(d,slice(2000,2200),graph)
    bestloss=float('inf')
    step=0
    for epoch in range(epochs):
        order=r.permutation(2000)
        for k in range(0,len(order),64):
            batch=slice_data(d,order[k:k+64],graph)
            step+=1
            loss,g=forward(params,batch,True)
            for name,w in params.items():
                mt[name]=.9*mt[name]+.1*g[name]
                vt[name]=.999*vt[name]+.001*g[name]**2
                w-=.005*(mt[name]/(1-.9**step))/(np.sqrt(vt[name]/(1-.999**step))+1e-8)
        loss=forward(params,valid)[-1]
        if loss<bestloss:
            bestloss=loss
            best={k:v.copy() for k,v in params.items()}
            at=epoch+1
    test=slice_data(d,slice(2200,None),graph)
    q,p,tloss=forward(best,test)
    raw=np.stack((q.argmax(1),p.argmax(1)),axis=-1)
    filtered=choose(np.where(test[-1],q[:,:,None]*p[:,None,:],-1))
    return dict(seed=seed,graph=graph,best_epoch=at,valid_loss=bestloss,test_loss=tloss,
                heads=metrics(raw,test),filtered=metrics(filtered,test))

def checks(d):
    small=slice_data(d,slice(0,4))
    params=init(114)
    loss,g=forward(params,small,True)
    diffs=[]
    for k,w in params.items():
        idx=np.unravel_index(np.argmax(abs(g[k])),w.shape)
        orig=w[idx]
        w[idx]=orig+1.e-5
        a=forward(params,small)[2]
        w[idx]=orig-1.e-5
        b=forward(params,small)[2]
        w[idx]=orig
        diffs.append(abs((a-b)/2.e-5-g[k][idx]))
    assert max(diffs)<1.e-7
    q,p,loss=forward(params,small)
    assert np.all(q[~small[2]]==0)
    assert np.all((small[1]>0).sum(-1)==8)
    order=np.random.default_rng(10).permutation(N)
    x,A,m,y=small[:4]
    qq,pp,ll=forward(params,[x[:,order],A[:,order][:,:,order],m[:,order],
                              np.stack([np.argsort(order)[y[:,0]],y[:,1]],-1)])
    np.testing.assert_allclose(qq,q[:,order],atol=1e-12)
    np.testing.assert_allclose(pp,p,atol=1e-12)
    return float(max(diffs))

def main():
    scenes,tries=layouts(2400,20261214)
    assert len(set(map(str,scenes)))==2400
    d=encode(scenes)
    err=checks(d)
    test=slice_data(d,slice(2200,None))
    a,b,cos,feasible=test[4:]
    near=choose(np.where(feasible,-a-b,-1e9))
    out={'domain':'SYNTHETIC DIRECT SHOTS ONLY. No humans or Pooltool.',
         'unique_layouts':len(scenes),'attempts':tries,
         'split':[2000,200,200],'numpy':np.__version__,'max_gradient_error':err,
         'test_red_on':sum(s['on']=='red' for s in scenes[2200:]),
         'shortest_path':metrics(near,test),'fits':[]}
    path=Path('results')
    path.mkdir(exist_ok=True)
    rows=[{'layout':s,'split':'train' if j<2000 else 'valid' if j<2200 else 'test',
           'target':ids[t],'pocket':pids[p]} for j,(s,(t,p)) in enumerate(zip(scenes,d[3]))]
    out['dataset_digest']=hashlib.sha256(json.dumps(rows,sort_keys=True).encode()).hexdigest()
    (path/'test_cases.json').write_text(json.dumps(rows[2200:]),encoding='utf8')
    for seed in (11,29,47):
        for graph in (False,True):
            info=fit(d,seed,graph)
            out['fits'].append(info)
            print(info,flush=True)
    (path/'benchmark.json').write_text(json.dumps(out,indent=2),encoding='utf8')
if __name__=='__main__': main()
