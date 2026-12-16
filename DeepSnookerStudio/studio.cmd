@echo off
setlocal
cd /d "%~dp0"
if not defined DEEPSNOOKER_ROOT set "DEEPSNOOKER_ROOT=%~dp0..\DeepSnooker"
if not exist "%DEEPSNOOKER_ROOT%\.venv\Scripts\python.exe" call "%DEEPSNOOKER_ROOT%\start.cmd" setup
"%DEEPSNOOKER_ROOT%\.venv\Scripts\python.exe" -B -X utf8 -m studio.serve %*
if errorlevel 1 pause
