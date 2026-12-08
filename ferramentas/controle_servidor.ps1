param(
    [Parameter(Mandatory)]
    [ValidateSet('Status','Iniciar','Pausar','Backup','Restringir','Liberar')]
    [string]$Acao,

    [string]$TaskName = 'Sistema de Planejamento V1.1.44',
    [string]$MonitorTaskName = 'Monitor do Sistema de Planejamento',

    [ValidateRange(1,65535)]
    [int]$Port = 8766
)

$ErrorActionPreference = 'Stop'

function Test-ServerReady {
    try {
        return [bool](Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2).ok
    } catch {
        return $false
    }
}

function Test-PortListening {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

function Show-Access {
    if (Test-Path -LiteralPath $adminFlag -PathType Leaf) {
        Write-Host 'Acesso: somente administradores.'
    } else {
        Write-Host 'Acesso: administradores e contas comuns aprovadas.'
    }
}

$mutex = $null
$locked = $false
try {
    $task = Get-ScheduledTask -TaskName $TaskName
    $root = (Resolve-Path -LiteralPath $task.Actions.WorkingDirectory).Path
    if (-not (Test-Path -LiteralPath (Join-Path $root 'backend/server.py') -PathType Leaf)) {
        throw 'A pasta da tarefa nao contem o servidor.'
    }
    $data = Join-Path $root 'dados'
    if (-not (Test-Path -LiteralPath $data -PathType Container)) { throw 'Pasta de dados nao encontrada.' }
    $pauseFlag = Join-Path $data 'manutencao.flag'
    $adminFlag = Join-Path $data 'somente_administradores.flag'
    if ($Acao -ne 'Status') {
        $mutexName = 'Local\PlanejamentoControle_' + ($TaskName -replace '[^a-zA-Z0-9]','_')
        $mutex = [Threading.Mutex]::new($false, $mutexName)
        try { $locked = $mutex.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $locked = $true }
        if (-not $locked) { throw 'Outro comando do controle esta em andamento.' }
    }

    switch ($Acao) {
        'Status' {
            $responding = Test-ServerReady
            if (Test-Path -LiteralPath $pauseFlag -PathType Leaf) {
                if (Test-PortListening) { Write-Host 'Servidor: pausa registrada, mas a porta ainda esta em uso.' }
                else { Write-Host 'Servidor: em manutencao. Use I para retomar.' }
            } elseif ($responding) {
                Write-Host 'Servidor: online.'
            } else {
                Write-Host ('Servidor: sem resposta. Tarefa do Windows: ' + $task.State)
            }
            Show-Access
            $monitor = Get-ScheduledTask -TaskName $MonitorTaskName -ErrorAction SilentlyContinue
            if ($monitor) { Write-Host ('Monitor: ' + $(if ($monitor.State -eq 'Running') {'em execucao'} else {'parado (' + $monitor.State + ')'})) }
            else { Write-Host 'Monitor: tarefa nao localizada.' }
            $addresses = Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' }
            $ethernet = @($addresses | Where-Object InterfaceAlias -eq 'Ethernet')
            if ($ethernet.Count -gt 0) { $addresses = $ethernet }
            foreach ($address in $addresses) {
                Write-Host ("Endereco da rede ({0}): http://{1}:{2}" -f $address.InterfaceAlias,$address.IPAddress,$Port)
            }
            $backupDir = Join-Path $data 'backups'
            if (Test-Path -LiteralPath $backupDir -PathType Container) {
                $latest = Get-ChildItem -LiteralPath $backupDir -Filter '*.db' -File |
                    Sort-Object LastWriteTime -Descending | Select-Object -First 1
            }
            if ($latest) { Write-Host ('Ultimo backup: ' + $latest.LastWriteTime.ToString('dd/MM/yyyy HH:mm') + ' - ' + $latest.Name) }
            else { Write-Host 'Ultimo backup: nenhum encontrado.' }
            if ((Get-Command git.exe -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath (Join-Path $root '.git'))) {
                $commit = & git -C $root rev-parse --short HEAD
                if ($LASTEXITCODE -eq 0) { Write-Host ('Commit da pasta: ' + $commit) }
            }
        }
        'Pausar' {
            if (-not (Test-Path -LiteralPath $pauseFlag -PathType Leaf)) {
                New-Item -ItemType File -Path $pauseFlag | Out-Null
            }
            if ($task.State -eq 'Running') { Stop-ScheduledTask -TaskName $TaskName }
            for ($i=0; $i -lt 24; $i++) {
                if (-not (Test-PortListening)) {
                    Write-Host 'Servidor pausado. A pausa permanece ao entrar novamente no Windows.'
                    exit 0
                }
                Start-Sleep -Milliseconds 400
            }
            throw 'A pausa foi registrada, mas a porta continua em uso. Confira com V antes de atualizar.'
        }
        'Iniciar' {
            if (Test-Path -LiteralPath $pauseFlag -PathType Leaf) { Remove-Item -LiteralPath $pauseFlag }
            if ($task.State -ne 'Running') { Start-ScheduledTask -TaskName $TaskName }
            for ($i=0; $i -lt 24; $i++) {
                if (Test-ServerReady) {
                    Write-Host 'Servidor online. A API respondeu.'
                    Show-Access
                    exit 0
                }
                Start-Sleep -Milliseconds 400
            }
            throw 'O servidor nao confirmou a retomada. Confira com V.'
        }
        'Backup' {
            $python = Join-Path (Split-Path -Parent $task.Actions.Execute) 'python.exe'
            if (-not (Test-Path -LiteralPath $python -PathType Leaf)) { throw 'Python do servidor nao localizado.' }
            & $python (Join-Path $root 'ferramentas/backup_sqlite.py')
            if ($LASTEXITCODE -ne 0) { throw 'O backup nao foi concluido.' }
        }
        'Restringir' {
            New-Item -ItemType File -Path $adminFlag -Force | Out-Null
            Show-Access
        }
        'Liberar' {
            if (Test-Path -LiteralPath $adminFlag -PathType Leaf) { Remove-Item -LiteralPath $adminFlag }
            Show-Access
        }
    }
    exit 0
} catch {
    Write-Host ('Falha: ' + $_.Exception.Message)
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
