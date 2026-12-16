"""Compatibility import for deepsnooker.physics.rails."""
import sys
from deepsnooker.physics import rails as _impl

sys.modules[__name__] = _impl
