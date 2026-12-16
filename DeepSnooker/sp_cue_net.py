"""Compatibility import for deepsnooker.ai.models.pot_net."""
import sys
from deepsnooker.ai.models import pot_net as _impl

sys.modules[__name__] = _impl
