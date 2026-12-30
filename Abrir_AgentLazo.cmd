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
  echo Instala Node.js 24 LTS con npm: https://nodejs.org/en/download
  pause
  popd
  exit /b 1
)
node scripts\setup.cjs launch
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" pause
popd
exit /b %RESULT%
