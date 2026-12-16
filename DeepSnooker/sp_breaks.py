"""Compatibility import for deepsnooker.ai.planning.breaks."""
import sys
from deepsnooker.ai.planning import breaks as _impl

sys.modules[__name__] = _impl
