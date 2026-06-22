@echo off
setlocal
cd /d "%~dp0"
echo Installing Vocal Studio Web AI backend...
echo.
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo Python was not found. Install Python 3.12 first, then run this again.
  pause
  exit /b 1
)
python -m venv "..\..\work\ai_env"
"..\..\work\ai_env\Scripts\python.exe" -m pip install --upgrade pip
"..\..\work\ai_env\Scripts\python.exe" -m pip install -r requirements.txt
echo.
echo Done. Now run "Open Vocal Studio Web.bat".
pause
