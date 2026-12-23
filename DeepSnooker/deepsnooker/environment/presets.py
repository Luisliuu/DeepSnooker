"""Room layouts and demonstration strokes."""
from copy import deepcopy
import math
from deepsnooker.common.geometry import L
from deepsnooker.rules.state import D, CX, CY, SPOTS
from deepsnooker.common.stroke import Stroke


# Studio and the player have different catalogues, sharing free practice.
PRESETS = {'practice':'自由练习', 'line':'红球排阵', 'rack':'标准球局','freeball':'自由球练习','pack':'炸球练习',
           'cut':'中袋练习', 'draw':'低杆练习', 'spin':'加塞练习', 'masse':'扎杆练习',
           'jump':'跳球练习', 'rail':'贴库练习', 'bridge':'越球架杆', 'solo':'只留母球'}
TRAINING = {'practice':PRESETS['practice'], 'longpot':'长台直线', 'lineup':'十五红蛇彩',
            'pink_t':'粉球 T 阵', 'around_black':'五红围黑', 'cushions':'六红贴库'}
PRACTICE_SHOTS = {
    'bridge': Stroke(1.45,90.,up_mm=-4.),
    'rail': Stroke(1.22,0.,up_mm=-5.),
    'masse': Stroke(5.,90.,left_mm=6.,up_mm=-11.,elevation_deg=80.),
    'jump': Stroke(4.,90.,elevation_deg=50.),
}


def preset(name):
    if name not in PRESETS and name not in TRAINING:
        raise ValueError('未知球形。')
    balls = {'cue':[CX-.18, .58], **deepcopy(SPOTS)}
    if name == 'practice':
        balls['cue'] = [.615, 1.09]
        positions = [(1.17,1.795), (.55,2.10), (1.26,2.33), (.72,2.52), (1.01,2.78),
                     (.65,2.92), (1.21,3.06), (.37,2.74), (1.48,2.64), (.44,1.56)]
    elif name == 'longpot':
        # Cue, red and the right black-end pocket lie on one straight line.
        balls = {'cue':[2*CX-1.39,L-2.78]}
        positions = [(2*CX-.47,L-.94)]
    elif name == 'lineup':
        # Five reds in each gap. Number from the black end for the opening aim.
        balls['cue'] = [CX+.32, SPOTS['black'][1]-.28]
        marks = [SPOTS[k][1] for k in ('black','pink','blue','brown')]
        positions = [(CX,a+(b-a)*i/6) for a,b in zip(marks,marks[1:]) for i in range(1,6)]
    elif name == 'pink_t':
        y = SPOTS['pink'][1]
        balls['cue'] = [CX+.39,y-.49]
        positions = [(CX+i*.13,y) for i in (5,4,3,2,1,-1,-2,-3,-4,-5)]
        positions += [(CX,y-i*(y-CY)/6) for i in range(1,6)]
    elif name == 'around_black':
        # Leave both corner routes clear for the black.
        y = SPOTS['black'][1]
        balls['cue'] = [CX+.125,y-.17]
        positions = [(CX+.39*math.cos(a),y-.39*math.sin(a))
                     for a in map(math.radians,(24,57,90,123,156))]
    elif name == 'cushions':
        balls['cue'] = [2*CX-.15,CY+.27]
        positions = [(x,y) for x in (2*CX-D/2,D/2) for y in (L-.82,CY-.45,.55)]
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
