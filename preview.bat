@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo   wuhuobin.top  local preview
echo   --------------------------------------------
echo   http://127.0.0.1:8787/
echo.
echo   Keep this window open while browsing.
echo   Press Ctrl+C to stop the server.
echo.

start "" http://127.0.0.1:8787/

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8787 --bind 127.0.0.1
) else (
  py -m http.server 8787 --bind 127.0.0.1
)

pause
