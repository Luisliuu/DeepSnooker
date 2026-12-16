"""Source builds use a sibling checkout or DEEPSNOOKER_ROOT. Releases use the bundled solver."""
from pathlib import Path
import os

HERE = Path(__file__).resolve().parent
CORE = HERE.parent if (HERE.parent/'room_server.py').is_file() else Path(
    os.environ.get('DEEPSNOOKER_ROOT', HERE.parents[1]/'DeepSnooker')).resolve()
