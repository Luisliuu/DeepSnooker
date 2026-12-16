"""Compatibility import for deepsnooker.physics.schedule."""
import sys
from deepsnooker.physics import schedule as _impl

sys.modules[__name__] = _impl
