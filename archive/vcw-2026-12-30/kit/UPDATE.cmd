@echo off
rem VCW update for PC __PC__: double-click once. It puts in the new agent and helper; after this they update by themselves.
rem Not touched: games, Violet, the Violet login (agent\firefox-profile), logs. Nothing to type. No administrator rights.
setlocal
set "T=%TEMP%\vcw-update-__PC__"
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" --version >nul 2>nul
if errorlevel 1 (echo Python is missing here: use the install kit from the VCW PC tab instead. & goto end)
if exist "%T%" rmdir /s /q "%T%"
mkdir "%T%"
echo [1/2] Downloading for PC __PC__ ...
"%SystemRoot%\System32\curl.exe" -fsSL -o "%T%\kit.zip" "__VCW_SERVER__/api/kit?pc=__PC__"
if errorlevel 1 (echo Download failed. Nothing was changed. & goto clean)
"%PY%" -m zipfile -e "%T%\kit.zip" "%T%"
if errorlevel 1 (echo The download is broken. Nothing was changed. & goto clean)
echo [2/2] Starting the new version, about a minute ...
"%PY%" "%T%\vcw-kit-pc__PC__\helper\helper_ctl.py" update "%USERPROFILE%\VCW"
:clean
cd /d "%TEMP%"
rmdir /s /q "%T%"
:end
echo.
pause
