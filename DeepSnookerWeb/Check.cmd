@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
runtime\python.exe -I -B -X utf8 app\check_web.py
if errorlevel 1 (echo CHECK FAILED) else (echo OK - DeepSnooker Web)
pause
