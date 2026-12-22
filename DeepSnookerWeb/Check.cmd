@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
runtime\python.exe -I -B -X utf8 app\check_web.py
if not errorlevel 1 runtime\python.exe -I -B -X utf8 app\check_friends.py
if errorlevel 1 (echo CHECK FAILED) else (echo OK - DeepSnooker Web)
pause
