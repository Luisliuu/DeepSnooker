"""Room layouts and demonstration strokes."""
from copy import deepcopy
import math
from deepsnooker.common.geometry import L
from deepsnooker.rules.state import D, CX, CY, SPOTS
from deepsnooker.common.stroke import Stroke


PRESETS = {'practice':'自由练习', 'line':'红球排阵', 'rack':'标准球局','freeball':'自由球练习','pack':'炸球练习',
           'cut':'中袋练习', 'draw':'低杆练习', 'spin':'加塞练习', 'masse':'扎杆练习',
           'jump':'跳球练习', 'rail':'贴库练习', 'bridge':'越球架杆', 'solo':'只留母球'}
PRACTICE_SHOTS = {
    'bridge': Stroke(1.45,90.,up_mm=-4.),
    'rail': Stroke(1.22,0.,up_mm=-5.),
    'masse': Stroke(5.,90.,left_mm=6.,up_mm=-11.,elevation_deg=80.),
    'jump': Stroke(4.,90.,elevation_deg=50.),
}


def preset(name):
    if name not in PRESETS:
        raise ValueError('未知球形。')
    balls = {'cue':[CX-.18, .58], **deepcopy(SPOTS)}
    if name == 'practice':
        balls['cue'] = [.615, 1.09]
        positions = [(1.17,1.795), (.55,2.10), (1.26,2.33), (.72,2.52), (1.01,2.78),
                     (.65,2.92), (1.21,3.06), (.37,2.74), (1.48,2.64), (.44,1.56)]
    elif name == 'freeball':
        # A weak opening stroke leaves the red hidden behind the blue.
        balls['cue'] = [.44,CY]
        positions = [(1.46,CY+.064)]
    elif name == 'line':
        balls['cue'] = [1.24, 2.96]
        positions = [(CX,CY+.11*i) for i in (-4,-3,-2,-1,1,2,3,4,5,6,7,9,10,11,12)]
    elif name in ('rack','pack'):
        # The practice triangle is tangent. The full rack has a slight loose fit.
        spacing = D + (.0001 if name=='rack' else 0.)
        apex = .75*L+.061
        if name=='pack':
            balls = {'cue':[CX,CY-.35]}
            apex = CY+.2
        positions = [(CX+spacing*(col-row/2),apex+spacing*math.sqrt(.75)*row)
                     for row in range(5) for col in range(row+1)]
    elif name == 'masse':
        return {'cue':[CX+.12,CY-.4], 'blue':[CX-.08,CY-.335], 'red1':[CX-.28,CY-.27]}
    elif name == 'jump':
        return {'cue':[CX,CY-1.12], 'blue':[CX,CY-.72], 'red1':[CX,CY-.26]}
    elif name == 'bridge':
        return {'cue':[CX,CY-.26],'blue':[CX,CY-.376],'red1':[CX,CY+.30]}
    elif name == 'rail':
        return {'cue':[.04,1.34], 'red1':[.525,1.34]}
    elif name == 'spin':
        return {'cue':[CX,CY-.55]}
    elif name == 'draw':
        balls = {'cue':[.58, CY]}
        positions = [(1.03, CY)]
    else:
        balls = {'cue':[.36, CY]}
        positions = [(1.03, CY)] if name=='cut' else []
    balls.update({f'red{i}':list(p) for i,p in enumerate(positions,1)})
    return balls
