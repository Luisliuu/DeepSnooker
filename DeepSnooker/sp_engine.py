"""Compatibility import for deepsnooker.physics.engine."""
import sys
from deepsnooker.physics import engine as _impl

if __name__ == '__main__':
    _impl.main()
else:
    sys.modules[__name__] = _impl
