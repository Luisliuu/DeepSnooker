"""Frozen inference weights in the core source tree or portable app."""
from pathlib import Path

WEIGHTS_DIR = Path(__file__).resolve().parents[3]/'weights'
