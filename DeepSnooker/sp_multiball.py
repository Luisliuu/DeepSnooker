"""Compatibility import for deepsnooker.physics.multiball."""
import sys
from deepsnooker.physics import multiball as _impl

sys.modules[__name__] = _impl
