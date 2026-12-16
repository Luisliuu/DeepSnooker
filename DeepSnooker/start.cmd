@echo off
setlocal
cd /d "%~dp0"
set "PYTHONHOME="
set "PYTHONPATH="
set "PYTHONNOUSERSITE=1"
set "PYTHONDONTWRITEBYTECODE=1"
set "PYTHONUTF8=1"
set "exe=.runtime\python.exe"
set "script=menu.py"
if not "%~1"=="" set "script=manage.py"
if exist "%exe%" goto launch
set "exe=.venv\Scripts\python.exe"
if exist "%exe%" goto launch
where py.exe >nul 2>nul
if errorlevel 1 goto fallback
py -3.12 -X utf8 "%script%" %*
goto done
:fallback
set "exe=python.exe"
:launch
"%exe%" -X utf8 "%script%" %*
:done
set "code=%errorlevel%"
if not "%code%"=="0" if "%~1"=="" (
echo Check Guide.html and Python 3.12 x64.
pause
)
exit /b %code%
