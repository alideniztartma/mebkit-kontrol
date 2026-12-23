@echo off
cd /d "%~dp0"
echo Mebo 3: http://localhost:8000
start "" http://localhost:8000
py -m http.server 8000 --bind 127.0.0.1 --directory web
pause
