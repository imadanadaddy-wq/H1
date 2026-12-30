@echo off
rem VCW new PC setup: double-click. Asks for administrator rights once (programs), then starts the VCW helper as you.
rem What it does: see README.txt. Log: setup-log.txt next to this file.
cd /d "%~dp0"
set "VCW_KIT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File \"' + $env:VCW_KIT + 'setup.ps1\"'); exit $p.ExitCode"
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
rem the agent and helper go to %USERPROFILE%\VCW, running old ones are ended first, then the new ones start
if exist "%PY%" "%PY%" "%VCW_KIT%helper\helper_ctl.py" install "%USERPROFILE%\VCW"
echo.
echo Done. Results and what is left to do by hand: setup-log.txt (also README.txt).
pause
