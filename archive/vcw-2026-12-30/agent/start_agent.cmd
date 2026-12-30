@echo off
rem VCW agent: presses Launch on the Violet web for this PC (see README.md)
cd /d "%~dp0"
where python >nul 2>nul || (echo Python is not installed. Install Python 3 from python.org, then run this again. & pause & exit /b 1)
python -c "import playwright" 2>nul || python -m pip install --user playwright
python -m playwright install firefox
python vcw_agent.py
pause
