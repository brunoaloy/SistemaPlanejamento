@echo off
setlocal
cd /d "%~dp0"
title Dependencias Google Sheets - Sistema de Planejamento
where python >nul 2>nul
if errorlevel 1 (
  echo Python nao foi encontrado no PATH.
  pause
  exit /b 1
)
echo Instalando a biblioteca oficial de autenticacao do Google...
python -m pip install -r requirements.txt
if errorlevel 1 (
  echo Falha na instalacao. Verifique a internet ou solicite apoio da TI.
  pause
  exit /b 1
)
echo.
echo Dependencias instaladas. Agora coloque a chave JSON em:
echo secrets\google_sheets_service_account.json
pause
