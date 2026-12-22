# Instalador do Sistema de Planejamento (rede interna da empresa)
# Cria um atalho que abre o sistema em janela propria, parecendo um programa,
# sem a barra do navegador. Nao precisa de administrador: instala so para a
# conta do Windows que esta usando agora.

$ErrorActionPreference = 'Stop'

# ================= Ajuste aqui se o endereco do servidor mudar =================
$Endereco = 'http://192.168.45.152:8766'
$Nome     = 'Sistema de Planejamento'
# ==============================================================================

$raiz    = Split-Path -Parent $MyInvocation.MyCommand.Path
$destino = Join-Path $env:LOCALAPPDATA 'Planejamento'
$perfil  = Join-Path $destino 'perfil'
$icone   = Join-Path $destino 'planejamento.ico'

Write-Host ''
Write-Host "  Instalando: $Nome" -ForegroundColor Cyan
Write-Host "  Endereco:   $Endereco"
Write-Host ''

# 1) Procurar o navegador: Edge primeiro, depois Chrome.
$navegador = @(
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $navegador) {
  Write-Host '  Nao encontrei o Microsoft Edge nem o Google Chrome neste computador.' -ForegroundColor Red
  Write-Host '  Instale um dos dois e rode a instalacao de novo.'
  return
}
Write-Host "  Navegador:  $navegador"

# 2) Preparar a pasta do aplicativo (perfil isolado) e copiar o icone.
New-Item -ItemType Directory -Force -Path $perfil | Out-Null
$icoOrigem = Join-Path $raiz 'planejamento.ico'
if (-not (Test-Path $icoOrigem)) {
  Write-Host '  Nao encontrei o arquivo planejamento.ico ao lado deste instalador.' -ForegroundColor Red
  return
}
Copy-Item $icoOrigem $icone -Force

# 3) Criar os atalhos na Area de trabalho e no Menu Iniciar.
$argumentos = "--app=$Endereco --user-data-dir=`"$perfil`" --no-first-run --no-default-browser-check"
$ws = New-Object -ComObject WScript.Shell
$menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
foreach ($pasta in @([System.Environment]::GetFolderPath('Desktop'), $menu)) {
  $lnk = Join-Path $pasta "$Nome.lnk"
  $sc = $ws.CreateShortcut($lnk)
  $sc.TargetPath       = $navegador
  $sc.Arguments        = $argumentos
  $sc.IconLocation     = "$icone,0"
  $sc.Description       = $Nome
  $sc.WorkingDirectory = $destino
  $sc.Save()
}

Write-Host ''
Write-Host "  Pronto! Procure o icone '$Nome' na area de trabalho." -ForegroundColor Green
Write-Host '  Ele abre direto na tela de login, com o mesmo usuario e senha de hoje.'
Write-Host ''
