@echo off
setlocal
cd /d "%~dp0DeepSnooker"
if errorlevel 1 exit /b 1
call start.cmd %*
exit /b %errorlevel%
