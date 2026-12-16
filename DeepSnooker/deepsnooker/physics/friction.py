"""Ball contact friction used in the impact and multi-contact solvers."""
import math


def ball_friction_candidate(speed, *, frozen=False, mean_dirty_percent=0.):
    """Candidate coefficient. See docs/COLLISION.md for the measured subset."""
    if (not math.isfinite(speed) or speed < 0 or not 0 <= mean_dirty_percent <= 100):
        raise ValueError('相对速率须为非负有限数，平均污损百分数须在 0 到 100 之间。')
    p1 = .02 if frozen else .009951
    return (p1+.108*math.exp(-1.088*speed)) * (1+.85*mean_dirty_percent/100)
