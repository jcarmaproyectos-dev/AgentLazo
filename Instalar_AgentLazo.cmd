@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Instala Node.js 24 LTS con npm desde https://nodejs.org/en/download
  pause
  exit /b 1
)
echo Se instalaran dependencias locales del lockfile y Electron oficial; no se instalaran agentes ni modelos.
choice /C SN /N /M "Continuar con la instalacion? [S/N] "
if errorlevel 2 exit /b 0
node scripts\setup.cjs install
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" (
  echo La instalacion no se ha completado. Revisa el error anterior.
  pause
  exit /b %RESULT%
)
echo Instalacion preparada. Abre Abrir_AgentLazo.cmd para iniciar.
pause
