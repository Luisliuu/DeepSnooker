"""Compatibility import for deepsnooker.common.geometry."""
import sys
from deepsnooker.common import geometry as _impl

if __name__ == '__main__':
    _impl.main()
else:
    sys.modules[__name__] = _impl
