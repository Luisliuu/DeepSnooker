@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title DeepSnooker Web - Local
runtime\python.exe -I -B -X utf8 -u app\web_server.py --port 8798 --open-site
if errorlevel 1 pause
