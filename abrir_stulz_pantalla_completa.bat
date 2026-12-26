@echo off
REM Lanzador directo de STULZ ProyectIntake en Pantalla Completa nativa (Edge / Chrome)
set URL=http://127.0.0.1:8000

if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=%URL% --start-fullscreen
  exit /b 0
)
if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files\Microsoft\Edge\Application\msedge.exe" --app=%URL% --start-fullscreen
  exit /b 0
)
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=%URL% --start-fullscreen
  exit /b 0
)
start "" %URL%
