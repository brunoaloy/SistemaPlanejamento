@echo off
setlocal
cd /d "%~dp0"
title Sistema de Planejamento - Limpar dados de teste
echo ============================================================
echo   SISTEMA DE PLANEJAMENTO - LIMPEZA DOS DADOS OPERACIONAIS
echo ============================================================
echo.
echo ATENCAO: Pare o servidor antes de continuar (Ctrl+C).
echo O script fara um backup automatico antes de limpar.
echo Contas, equipes, localidades e configuracao Google serao mantidas.
echo.
python ferramentas\zerar_dados_teste.py
set RESULT=%ERRORLEVEL%
echo.
if not "%RESULT%"=="0" (
  echo A limpeza nao foi concluida. Codigo: %RESULT%
) else (
  echo Processo finalizado.
)
echo.
pause
exit /b %RESULT%
