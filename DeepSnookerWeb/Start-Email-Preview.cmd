@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title DeepSnooker - Local email preview
if not defined STUDIO_PYTHON if exist "..\DeepSnooker\.venv\Scripts\python.exe" set "STUDIO_PYTHON=..\DeepSnooker\.venv\Scripts\python.exe"
if not defined STUDIO_PYTHON if exist "..\..\..\DeepSnooker-dev\DeepSnooker\.venv\Scripts\python.exe" set "STUDIO_PYTHON=..\..\..\DeepSnooker-dev\DeepSnooker\.venv\Scripts\python.exe"
if not defined STUDIO_PYTHON set "STUDIO_PYTHON=python"
"%STUDIO_PYTHON%" -B -X utf8 -u email_preview\server.py --open-site %*
if errorlevel 1 pause
