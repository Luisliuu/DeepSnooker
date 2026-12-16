"""Compatibility import for deepsnooker.ai.planning.player."""
import sys
from deepsnooker.ai.planning import player as _impl

sys.modules[__name__] = _impl
