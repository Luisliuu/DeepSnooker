"""Compatibility import for deepsnooker.physics.middle."""
import sys
from deepsnooker.physics import middle as _impl

sys.modules[__name__] = _impl
