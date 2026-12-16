"""Compatibility import for deepsnooker.ai.models.position_net."""
import sys
from deepsnooker.ai.models import position_net as _impl

sys.modules[__name__] = _impl
