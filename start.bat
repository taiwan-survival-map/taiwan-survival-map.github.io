@echo off
chcp 65001 >nul
cd /d "%~dp0site"
echo Open http://localhost:8123 , press Ctrl+C to stop
start "" http://localhost:8123
py -m http.server 8123 || python -m http.server 8123
