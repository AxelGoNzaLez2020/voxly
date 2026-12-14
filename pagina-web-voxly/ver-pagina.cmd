@echo off
rem Abre la pagina web de Voxly en el navegador, con todas sus animaciones.
rem (Con doble clic en index.html el navegador bloquea los scripts de las animaciones.)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Hace falta Node.js para ver la pagina asi: https://nodejs.org
  pause
  exit /b 1
)
node servidor-local.mjs
pause
