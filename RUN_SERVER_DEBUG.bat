@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXE=C:\Users\Asus\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
echo Starting server in debug mode...
echo Keep this window open.
echo.
"%NODE_EXE%" server.js
echo.
echo Server stopped. If there is an error above, send a screenshot.
pause
