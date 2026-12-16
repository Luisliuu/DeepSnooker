"""Direct pot policy trained in the local simulator. NumPy only at inference."""
from functools import lru_cache
from deepsnooker.ai.models import WEIGHTS_DIR
import math

import numpy as np

from deepsnooker.rules.state import D
from deepsnooker.common.stroke import Stroke

WEIGHTS = WEIGHTS_DIR/'pot_v1.npz'
GRID = (-4.5,-3.,-2.25,-1.5,-1.,-.5,0.,.5,1.,1.5,2.25,3.,4.5)
PACES = ((1.,0.),(1.18,-4.),(.92,3.),(1.28,0.),(1.1,4.),(1.08,-7.))
VERSION = 1


def features(balls,route,pockets,q,azimuth,up):
    """Reflect left and right cuts into the same coordinate system."""
    obj = balls[route['target']]
    label = route['pocket']
    pocket = pockets[label]
    dx,dy = pocket[0]-obj[0],pocket[1]-obj[1]
    travel = math.hypot(dx,dy)
    dx,dy = dx/travel,dy/travel
    ghost = [obj[0]-D*dx,obj[1]-D*dy]
    cue = balls['cue']
    distance = max(.04,math.dist(cue,ghost))
    a = math.radians(azimuth)
    sine = math.sin(a)*dx-math.cos(a)*dy
    cos = math.cos(a)*dx+math.sin(a)*dy
    sign = 1 if sine>=0 else -1
    nx = 1. if label[0]=='R' else -1.
    ny = {'B':-1.,'T':1.,'M':0.}[label[1]]
    skew = sign*(nx*dy-ny*dx)/math.hypot(nx,ny)
    middle = float(ny==0)
    # Approximate travel, throw and pocket geometry. No post-stroke information.
    vector = [distance,math.sqrt(distance),travel,math.sqrt(travel),abs(sine),cos,
              abs(sine)*cos,middle,skew,abs(skew),skew*middle,abs(skew)*middle,
              q,up/5.,q*cos,q*q*cos*cos/(.2+travel),travel*distance,
              abs(sine)/max(.20,q),min(5.,travel/(distance+.05))]
    return vector,sign*math.degrees(math.atan(.001/distance))


def stroke(q,a,up,scale,index):
    return Stroke(q,(a+GRID[index]*scale)%360,up_mm=up)


def sigmoid(x):
    return 1./(1.+np.exp(-np.clip(x,-30.,30.)))


def predict(x,params):
    z = (np.asarray(x)-params['mean'])/params['std']
    for j in (0,1):
        z = np.maximum(0.,z@params['w'+str(j)]+params['b'+str(j)])
    return sigmoid(z@params['w2']+params['b2'])


@lru_cache(maxsize=1)
def network():
    with np.load(WEIGHTS,allow_pickle=False) as z:
        if int(z['version'])!=VERSION or not np.array_equal(z['grid'],GRID):
            raise ValueError('进球网络版本与瞄准参数不匹配。')
        return {k:z[k] for k in ('mean','std','w0','b0','w1','b1','w2','b2')}
