@echo off
rem VCW new PC setup: double-click. Asks for administrator rights once (programs), then starts the VCW helper as you.
rem What it does: see README.txt. Log: setup-log.txt next to this file.
cd /d "%~dp0"
set "VCW_KIT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File \"' + $env:VCW_KIT + 'setup.ps1\"'); exit $p.ExitCode"
set "PYW=%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe"
if exist "%PYW%" if exist "%USERPROFILE%\VCW\helper\helper_watch.py" (
  start "" /d "%USERPROFILE%\VCW\helper" "%PYW%" "%USERPROFILE%\VCW\helper\helper_watch.py"
  echo VCW helper started: it starts the agent, and a Firefox window opens for the Violet login.
)
echo.
echo Done. Results and what is left to do by hand: setup-log.txt (also README.txt).
pause
