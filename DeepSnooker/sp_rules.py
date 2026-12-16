"""Compatibility import for deepsnooker.rules.referee."""
import sys
from deepsnooker.rules import referee as _impl

sys.modules[__name__] = _impl
