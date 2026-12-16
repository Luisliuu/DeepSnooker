"""Compatibility import for deepsnooker.physics.impact."""
import sys
from deepsnooker.physics import impact as _impl

sys.modules[__name__] = _impl
