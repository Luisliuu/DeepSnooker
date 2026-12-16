@echo off
setlocal
cd /d "%~dp0"
set "PYTHONHOME="
set "PYTHONPATH="
set "PYTHONNOUSERSITE=1"
set "exe=.venv\Scripts\python.exe"
if not exist "%exe%" set "exe=python.exe"
"%exe%" -X utf8 sp_lab_ui.py
if errorlevel 1 pause
