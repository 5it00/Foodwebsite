@echo off
title Food website - keep this window open
cd /d "%~dp0"
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3100"
node server.js
echo.
echo The website stopped.
pause
