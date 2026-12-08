@echo off
setlocal
cd /d "%~dp0"
title Sistema de Planejamento - V1.1.44
echo ============================================
echo   SISTEMA DE PLANEJAMENTO - V1.1.44
echo ============================================
echo.
if not exist "backend\dist\index.html" (
  echo A interface ainda nao foi compilada.
  echo Executando PREPARAR_INTERFACE.bat...
  call PREPARAR_INTERFACE.bat
  if errorlevel 1 (pause & exit /b 1)
)
echo.
echo A autenticacao agora e individual por usuario.
echo No primeiro uso, abra http://localhost:8766 neste computador
echo para criar a conta inicial de Administrador.
echo.
python backend\server.py
pause
