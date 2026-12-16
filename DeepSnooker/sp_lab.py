"""Compatibility import for deepsnooker.physics.cue."""
import sys
from deepsnooker.physics import cue as _impl

if __name__ == '__main__':
    _impl.main()
else:
    sys.modules[__name__] = _impl
