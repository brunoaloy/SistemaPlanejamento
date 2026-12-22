# Remove o atalho do Sistema de Planejamento deste computador.
# Nao apaga nada do sistema nem dos dados: eles ficam no computador servidor.

$ErrorActionPreference = 'SilentlyContinue'
$Nome    = 'Sistema de Planejamento'
$destino = Join-Path $env:LOCALAPPDATA 'Planejamento'
$menu    = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'

Remove-Item (Join-Path ([System.Environment]::GetFolderPath('Desktop')) "$Nome.lnk") -Force
Remove-Item (Join-Path $menu "$Nome.lnk") -Force
Remove-Item $destino -Recurse -Force

Write-Host ''
Write-Host "  $Nome foi removido deste computador." -ForegroundColor Green
Write-Host '  O sistema e os dados continuam no computador servidor, sem alteracao.'
Write-Host ''
