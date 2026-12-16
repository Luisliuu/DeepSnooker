"""Compatibility import path for the separate DeepSnookerStudio source project."""
from pathlib import Path
__path__ = [str(Path(__file__).resolve().parents[2]/'DeepSnookerStudio'/'studio')]
