@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title DeepSnooker Web - Private LAN
runtime\python.exe -I -B -X utf8 -u app\web_server.py --lan
if errorlevel 1 pause
