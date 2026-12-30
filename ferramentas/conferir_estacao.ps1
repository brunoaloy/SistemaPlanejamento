# Somente leitura. Executar em outra estacao da rede da empresa, sem credenciais.
param([switch]$Continuo)
$ErrorActionPreference='Stop'
$hostServidor='192.168.45.152'
if(Get-NetIPAddress -AddressFamily IPv4 | Where-Object IPAddress -eq $hostServidor){
    throw 'Este e o proprio servidor. Use outra estacao da empresa.'
}
$falhas=0
do {
    try {
        $resposta=Invoke-RestMethod -Uri "http://$($hostServidor):8766/api/health" -TimeoutSec 6 -MaximumRedirection 0
        if($resposta.ok -ne $true -or $resposta.login -ne $true){throw 'Falha de disponibilidade'}
        if($falhas -gt 0 -or !$Continuo){Write-Output "Disponivel em $(Get-Date)"}
        $falhas=0
    } catch {
        $falhas++
        Write-Warning "Sem confirmacao de acesso ou de login em $(Get-Date). Tentativa $falhas"
        if(!$Continuo){exit 1}
        if($falhas -eq 2){[System.Media.SystemSounds]::Exclamation.Play()}
    }
    if($Continuo){Start-Sleep -Seconds 30}
} while ($Continuo)
