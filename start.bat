@echo off
cd /d "%~dp0"
start "phone-picker-server" /min cmd /c "node src\serve.js"
timeout /t 2 >nul
start "" http://127.0.0.1:8123/app
