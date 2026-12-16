"""Skill budgets and bounded cue execution under sampled input errors."""
from dataclasses import replace
import math
from deepsnooker.physics.cue import MAX_DRIVE, MAX_ELEVATION, ROOM_TIP_MM
from deepsnooker.common.stroke import Player


# Execution spread (multiples of Player), paired trials, geometry search budget.
LEVELS = {'club': (2.6, 4, 12), 'standard': (1.25, 6, 18), 'expert': (.55, 9, 26),
          'master': (.55, 9, 26), 'century': (.55, 11, 48),
          'precise': (.25, 11, 48)}
POSITION_LEVELS = ('century','precise')


def execution(stroke,delta):
    """Model physical control limits identically in planning and execution."""
    shot = Player().draw(stroke,delta)
    scale = min(1.,(ROOM_TIP_MM-1.e-9)/max(1.,math.hypot(shot.left_mm,shot.up_mm)))
    return replace(shot,drive=max(.05,min(MAX_DRIVE,shot.drive)),
                   elevation_deg=max(0.,min(MAX_ELEVATION,shot.elevation_deg)),
                   left_mm=shot.left_mm*scale,up_mm=shot.up_mm*scale)
