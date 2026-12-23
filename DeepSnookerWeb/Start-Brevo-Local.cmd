@echo off
setlocal
cd /d "%~dp0"
call Start-Email-Preview.cmd --brevo
