@echo off
setlocal
cd /d "%~dp0"
call start.cmd demo
set "code=%errorlevel%"
pause
exit /b %code%
