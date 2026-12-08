@echo off
setlocal
cd /d "%~dp0"
title Preparar Sistema de Planejamento - V1.1.44
echo ============================================
echo   PREPARAR INTERFACE - V1.1.44
echo ============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado no PATH.
  echo Instale a versao LTS em https://nodejs.org/ e abra novamente este arquivo.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo npm nao foi encontrado. Reinstale o Node.js LTS e tente novamente.
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
  echo Instalando dependencias do projeto...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (echo Falha ao instalar dependencias. Verifique a internet e tente novamente. & pause & exit /b 1)
)
echo.
echo Compilando a interface...
call npm run build
if errorlevel 1 (echo Falha na compilacao. Confira as mensagens acima. & pause & exit /b 1)
echo.
echo Interface compilada com sucesso em backend\dist.
pause
