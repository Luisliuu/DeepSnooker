"""Compatibility import for deepsnooker.environment.room."""
import sys
from deepsnooker.environment import room as _impl

sys.modules[__name__] = _impl
