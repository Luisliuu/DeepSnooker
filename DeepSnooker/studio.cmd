@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" call start.cmd setup
".venv\Scripts\python.exe" -B -X utf8 studio\serve.py %*
if errorlevel 1 pause
