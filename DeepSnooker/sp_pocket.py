"""Compatibility import for deepsnooker.physics.pocket."""
import sys
from deepsnooker.physics import pocket as _impl

sys.modules[__name__] = _impl
