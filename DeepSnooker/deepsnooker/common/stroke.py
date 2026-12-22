"""Stroke parameters in SI units, degrees and millimetres, and execution noise."""
from dataclasses import asdict, dataclass, replace
import math

POCKET = {'X-M':'LM','X+M':'RM','X-Y-':'LB','X+Y-':'RB','X-Y+':'LT','X+Y+':'RT'}


@dataclass(frozen=True)
class Stroke:
    drive: float
    azimuth_deg: float
    left_mm: float = 0.
    up_mm: float = 0.
    elevation_deg: float = 1.5
    deflection_deg: float | None = None


@dataclass(frozen=True, kw_only=True)
class CrownedStroke(Stroke):
    """Opt-in shaft coordinates. Keep the serialized legacy Stroke unchanged."""
    tip_crown_mm: float


@dataclass(frozen=True)
class Player:
    """Illustrative execution standard deviations, not fitted skill levels."""
    aim_deg: float = .10
    relative_drive: float = .03
    left_mm: float = .5
    up_mm: float = .5
    elevation_deg: float = .25

    def __post_init__(self):
        if not all(math.isfinite(v) and v >= 0 for v in asdict(self).values()):
            raise ValueError('出杆标准差须为有限非负数。')

    def draw(self,shot,z):
        return replace(shot,drive=shot.drive*(1+self.relative_drive*z[1]),
                       azimuth_deg=(shot.azimuth_deg+self.aim_deg*z[0])%360,
                       left_mm=shot.left_mm+self.left_mm*z[2],up_mm=shot.up_mm+self.up_mm*z[3],
                       elevation_deg=shot.elevation_deg+self.elevation_deg*z[4])
