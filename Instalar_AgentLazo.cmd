@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || (
  echo No se pudo acceder a la carpeta del proyecto.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo Instala Node.js 24 LTS con npm desde https://nodejs.org/en/download
  pause
  popd
  exit /b 1
)
echo Se instalaran dependencias locales del lockfile y Electron oficial; no se instalaran agentes ni modelos.
choice /C SN /N /M "Continuar con la instalacion? [S/N] "
if not "%ERRORLEVEL%"=="1" (
  popd
  exit /b 0
)
node scripts\setup.cjs install
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" (
  echo La instalacion no se ha completado. Revisa el error anterior.
  pause
  popd
  exit /b %RESULT%
)
echo Instalacion preparada. Abre Abrir_AgentLazo.cmd para iniciar.
pause
popd
