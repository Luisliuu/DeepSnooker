"""Frame fields, table coordinates, valid balls and remaining points."""
import math
from deepsnooker.common.geometry import W, L, COLORS
from deepsnooker.physics.boundary import supported_center
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.multiball import SKIN


D = 2*RADIUS
CX, CY = W/2, L/2
BAULK, ARC = .737, .2964
SPOTS = dict(yellow=[CX+ARC, BAULK], green=[CX-ARC, BAULK], brown=[CX, BAULK],
             blue=[CX, CY], pink=[CX, .75*L], black=[CX, L-.324])
IDS = ['cue']+[f'red{i}' for i in range(1, 16)]+list(COLORS)
VALUES = {k: i+2 for i, k in enumerate(COLORS)}


def check_balls(balls):
    if not isinstance(balls, dict) or 'cue' not in balls or len(balls)>22:
        raise ValueError('球局须有一颗母球，至多 22 颗球。')
    out = {}
    for key, p in balls.items():
        if key not in IDS or not isinstance(p,(tuple,list)) or len(p)!=2 or any(
                type(v) not in (float,int) or not math.isfinite(v) for v in p):
            raise ValueError('球号或坐标无效。')
        x,y = p
        if not supported_center(x-CX,y-CY):
            raise ValueError('球心太靠近库边或超出台面。')
        if any(math.dist(q,p)<D-SKIN for q in out.values()):
            raise ValueError('球位重叠，请移动至相切或分开。')
        out[key] = list(p)
    return {k:out[k] for k in IDS if k in out}


def next_on(balls):
    if any(k.startswith('red') for k in balls):
        return 'red'
    return next((k for k in COLORS if k in balls),'red')


def legal(k,on):
    return bool(k and (k==on or (on=='red' and k.startswith('red')) or
                        (on=='color' and k in COLORS)))


def in_d(p):
    return p[1] <= BAULK+1.e-12 and math.dist(p,SPOTS['brown']) <= ARC+1.e-12


def remaining(s, *, include_turn=True):
    reds = sum(k.startswith('red') for k in s['balls'])
    colors = [VALUES[k] for k in s['balls'] if k in COLORS]
    high = max(colors,default=0)
    left = sum(colors)+reds*(1+high)
    if include_turn:
        if s['on']=='color':
            left += high
        if s.get('free_ball'):
            left += 1+high if s['on']=='red' else VALUES.get(s['on'],0)
    return left


def chase_points(s):
    """A tie is enough. Only the striker can use this visit's extra colour/free ball."""
    turn = s['turn']
    lead = s['scores'][turn]-s['scores'][1-turn]
    return abs(lead),remaining(s,include_turn=lead<0)


def initial(in_hand=False):
    return dict(in_hand=in_hand,free_ball=False,nomination=None,pending=None,
                miss_count=0,winner=None,ending='',tie_choice=False,can_claim=False)
