@echo off
setlocal EnableExtensions
title Controle do Sistema de Planejamento
set "PLANEJAMENTO_SHELL=pwsh.exe"
if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" set "PLANEJAMENTO_SHELL=%ProgramFiles%\PowerShell\7\pwsh.exe"

if /i "%~1"=="status" (
    call :executar Status
    exit /b
)

:menu
echo.
echo  Sistema de Planejamento
echo.
echo  [I] Iniciar ou retomar o servidor
echo  [P] Pausar para manutencao
echo  [A] Restringir a administradores
echo  [L] Liberar contas comuns
echo  [B] Criar backup do banco
echo  [V] Ver status do servidor
echo  [S] Sair
echo.
choice /c IPALBVS /n /m "Escolha uma opcao: "
if errorlevel 8 goto erro_menu
if not errorlevel 1 goto erro_menu
if errorlevel 7 exit /b 0
if errorlevel 6 goto verificar
if errorlevel 5 goto backup
if errorlevel 4 goto liberar
if errorlevel 3 goto restringir
if errorlevel 2 goto pausar

:iniciar
call :executar Iniciar
goto menu

:pausar
choice /c NS /n /m "A equipe perdera acesso ate a retomada. Confirmar pausa? [N/S] "
if not errorlevel 2 goto menu
if errorlevel 3 goto menu
call :executar Pausar
goto menu

:restringir
call :executar Restringir
goto menu

:liberar
choice /c NS /n /m "Liberar contas comuns aprovadas e solicitacoes de cadastro? [N/S] "
if not errorlevel 2 goto menu
if errorlevel 3 goto menu
call :executar Liberar
goto menu

:backup
call :executar Backup
goto menu

:verificar
call :executar Status
goto menu

:erro_menu
echo Nao foi possivel ler a opcao. Abra o arquivo no Prompt de Comando do Windows.
pause
exit /b 1

:executar
set "PLANEJAMENTO_CONTROL_ACTION=%~1"
"%PLANEJAMENTO_SHELL%" -NoProfile -Command ^
    "$ErrorActionPreference='Stop'; try {" ^
    "  $task=Get-ScheduledTask -TaskName 'Sistema de Planejamento V1.1.44';" ^
    "  $path=Join-Path $task.Actions.WorkingDirectory 'ferramentas/controle_servidor.ps1';" ^
    "  & $path -Acao $env:PLANEJAMENTO_CONTROL_ACTION; exit $LASTEXITCODE" ^
    "} catch { Write-Host ('Falha: ' + $_.Exception.Message); exit 1 }"
exit /b %errorlevel%
