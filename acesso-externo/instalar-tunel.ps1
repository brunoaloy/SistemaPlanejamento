# Coloca o cloudflared para rodar sozinho neste servidor, usando o TOKEN do painel
# Cloudflare (Zero Trust -> Networks -> Tunnels -> seu tunel).
# Como usar: clique com o botao direito neste arquivo -> "Executar com o PowerShell".
# Ele pede permissao de administrador, pede o token e pronto.

$ErrorActionPreference = 'Stop'
$cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'

if (-not (Test-Path $cloudflared)) {
  Write-Host '  Nao encontrei o cloudflared. Instale-o antes.' -ForegroundColor Red
  Read-Host '  Tecle Enter para sair'; return
}

# Se nao estiver como administrador, reabre este script pedindo elevacao.
$souAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
            ).IsInRole([Security.Principal.WindowsBuiltinRole]::Administrator)
if (-not $souAdmin) {
  Write-Host '  Pedindo permissao de administrador...' -ForegroundColor Cyan
  Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$PSCommandPath`""
  return
}

Write-Host ''
Write-Host '  Cole aqui o TOKEN do tunel (ou o comando inteiro do painel) e tecle Enter:' -ForegroundColor Cyan
$entrada = (Read-Host '  Token').Trim()

# Aceita tanto o token puro quanto o comando inteiro "... service install <token>".
if ($entrada -match 'install\s+(\S+)') { $token = $Matches[1] } else { $token = $entrada }

if ($token.Length -lt 20) {
  Write-Host '  Esse token parece invalido. Copie novamente do painel.' -ForegroundColor Red
  Read-Host '  Tecle Enter para sair'; return
}

# Remove uma instalacao anterior (se existir) e instala de novo.
& $cloudflared service uninstall 2>$null
& $cloudflared service install $token

Write-Host ''
Write-Host '  Pronto! O tunel vai subir em alguns segundos.' -ForegroundColor Green
Write-Host '  No painel da Cloudflare ele deve aparecer como HEALTHY / Conectado.'
Read-Host '  Tecle Enter para fechar'
