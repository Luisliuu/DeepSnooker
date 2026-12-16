@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 exit /b 1
"runtime\python.exe" -I -B -X utf8 "app\room_train.py" --output-dir "runs" %*
set "code=%errorlevel%"
if "%~1"=="" pause
exit /b %code%
