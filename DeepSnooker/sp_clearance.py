"""Compatibility import for deepsnooker.physics.clearance."""
import sys
from deepsnooker.physics import clearance as _impl

sys.modules[__name__] = _impl
