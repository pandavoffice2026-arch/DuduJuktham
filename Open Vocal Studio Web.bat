@echo off
setlocal
cd /d "%~dp0"
echo Starting Vocal Studio Web...
echo.
set "NODE_EXE=C:\Users\Asus\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" (
  where node >nul 2>nul
  if %errorlevel% neq 0 (
    echo Node.js was not found. Please install Node.js or open index.html manually.
    pause
    exit /b 1
  )
  set "NODE_EXE=node"
)
start "Vocal Studio Web Server - keep this open" cmd /k "cd /d "%~dp0" && "%NODE_EXE%" server.js"
echo Waiting for local server...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ready=$false; for($i=0;$i -lt 20;$i++){Start-Sleep -Seconds 1; try{Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8787/api/status' -TimeoutSec 2 | Out-Null; $ready=$true; break}catch{Write-Host 'Still waiting...'}}; if($ready){Start-Process 'http://127.0.0.1:8787'}else{Write-Host 'Server did not start. Check the server window.'}"
echo.
echo If the browser says refused to connect, check the server window and press Reload.
echo You can close the server window when you finish using the app.
