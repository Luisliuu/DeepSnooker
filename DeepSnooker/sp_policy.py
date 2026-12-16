"""Compatibility import for deepsnooker.ai.planning.policy."""
import sys
from deepsnooker.ai.planning import policy as _impl

sys.modules[__name__] = _impl
