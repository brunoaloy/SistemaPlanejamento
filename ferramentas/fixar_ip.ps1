# Fixa o IP atual da placa Ethernet e volta para o modo automático se a conexão falhar.
# Sem -Aplicar, só executa os testes. Exige administrador.
param([switch]$Aplicar)
$ErrorActionPreference='Stop'
$placa='Ethernet'; $ip='192.168.45.152'; $mascara='255.255.255.0'; $roteador='192.168.45.1'; $dns=@('172.16.0.2','8.8.8.8'); $porta=8766
$dados=Join-Path (Split-Path $PSScriptRoot) 'dados'
$registro=Join-Path $dados 'ip_fixo.log'; $aviso=Join-Path $dados 'aviso_reinicio.json'
function Anotar($texto){ $linha="$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') $texto"; Write-Output $linha; if($Aplicar){ [IO.File]::AppendAllText($registro,$linha+"`r`n") } }
function Testar-Porta($destino,$numero){ $c=New-Object Net.Sockets.TcpClient; try{ return $c.ConnectAsync($destino,$numero).Wait(3000) -and $c.Connected }catch{ return $false }finally{ $c.Close() } }
function Testar-Rede {
 $falhas=@()
 $e=Get-NetIPAddress -InterfaceAlias $placa -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object IPAddress -eq $ip
 if(-not $e -or $e.AddressState -ne 'Preferred'){ $falhas+='endereco' }
 if(-not (Test-Connection $roteador -Count 2 -Quiet)){ $falhas+='roteador' }
 try{ Resolve-DnsName 'www.google.com' -Type A -DnsOnly -QuickTimeout | Out-Null }catch{ $falhas+='nomes' }
 if(-not (Testar-Porta 'www.google.com' 443)){ $falhas+='internet' }
 if(-not (Testar-Porta $ip $porta)){ $falhas+='sistema' }
 if((Get-NetConnectionProfile -InterfaceAlias $placa -ErrorAction SilentlyContinue).NetworkCategory -ne 'Private'){ $falhas+='perfil da rede' }
 return ,$falhas
}
$inicial=Testar-Rede
Anotar "Teste inicial: $(if($inicial.Count){'falhou em '+($inicial -join ', ')}else{'tudo certo'})"
if(-not $Aplicar){ exit $inicial.Count }
if($inicial.Count){ Anotar 'Nada foi alterado.'; exit 1 }
if((Get-NetIPInterface -InterfaceAlias $placa -AddressFamily IPv4).Dhcp -ne 'Enabled'){ Anotar 'O IP ja estava fixo. Nada foi alterado.'; exit 0 }
$agora=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
[IO.File]::WriteAllText($aviso,"{`"created`": $agora, `"at`": $($agora+120)}")
Start-Sleep 120
$ok=$false
try{
 netsh interface ipv4 set address name="$placa" source=static address=$ip mask=$mascara gateway=$roteador | Out-Null
 if($LASTEXITCODE){ throw 'O Windows recusou o endereco.' }
 netsh interface ipv4 set dnsservers name="$placa" source=static address=$($dns[0]) validate=no | Out-Null
 netsh interface ipv4 add dnsservers name="$placa" address=$($dns[1]) index=2 validate=no | Out-Null
 for($i=0;$i -lt 8 -and -not $ok;$i++){
  Start-Sleep 5
  # O firewall do sistema so libera a porta em rede privada.
  if((Get-NetConnectionProfile -InterfaceAlias $placa -ErrorAction SilentlyContinue).NetworkCategory -eq 'Public'){ Set-NetConnectionProfile -InterfaceAlias $placa -NetworkCategory Private }
  $falhas=Testar-Rede; $ok=-not $falhas.Count
 }
 if(-not $ok){ Anotar "Falhou em: $($falhas -join ', ')" }
}catch{ Anotar "Erro: $($_.Exception.Message)" }
if($ok){ Anotar "IP fixo aplicado: $ip" }
else{
 netsh interface ipv4 set address name="$placa" source=dhcp | Out-Null
 netsh interface ipv4 set dnsservers name="$placa" source=dhcp | Out-Null
 Start-Sleep 12; $volta=Testar-Rede
 Anotar "Voltou para o modo automatico: $(if($volta.Count){'verificar '+($volta -join ', ')}else{'tudo certo'})"
}
Remove-Item $aviso -Force -ErrorAction SilentlyContinue
exit [int](-not $ok)