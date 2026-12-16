"""D-area placement and colour re-spotting after a shot."""
import math
from deepsnooker.common.geometry import COLORS
from deepsnooker.physics.boundary import supported_center
from deepsnooker.physics.multiball import SKIN
from deepsnooker.rules.state import D, CX, CY, BAULK, ARC, SPOTS


def hand_positions(balls):
    """Search the arc and diameter first, then the interior, excluding touching lies."""
    others = [q for k,q in balls.items() if k!='cue']
    def candidates():
        yield [CX, BAULK-.12]
        for i in range(181):
            a = math.pi*i/180
            yield [CX+ARC*math.cos(a), BAULK-ARC*math.sin(a)]
            yield [CX+ARC*(i/90-1), BAULK]
        for j in range(1,30):
            for i in range(-29,30):
                if i*i+j*j<900:
                    yield [CX+i*ARC/30, BAULK-j*ARC/30]
    for p in candidates():
        if all(math.dist(p,q)>D+SKIN for q in others):
            yield p


def place(balls,k):
    """Spot in descending order. On a blocked line, jump to the next gap."""
    if k=='cue':
        p = next(hand_positions(balls),None)
        if p is not None:
            balls[k] = p
            return
    else:
        for spot in (k,*reversed(COLORS)):
            p = SPOTS[spot]
            if all(math.dist(p,q)>D+SKIN for q in balls.values()):
                balls[k] = list(p)
                return
        x,y = SPOTS[k]
        for direction in ((1,-1) if k in ('pink','black') else (1,)):
            z = y
            for a,b in sorted(balls.values(),key=lambda q:direction*q[1]):
                if math.hypot(a-x,b-z) <= D+SKIN:
                    z = b+direction*math.sqrt((D+1.e-6)**2-(a-x)**2)
            if supported_center(x-CX,z-CY):
                balls[k] = [x,z]
                return
    raise ValueError('复位区域被占满，请先调整球形。')
