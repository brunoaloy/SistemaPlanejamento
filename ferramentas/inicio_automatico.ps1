# Executar como administrador, durante a manutencao. Nao grava senha e nao eleva a conta.
param([Parameter(Mandatory)][string]$PastaCopia,[switch]$Reverter)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$names=@('Sistema de Planejamento V1.1.44','Monitor do Sistema de Planejamento','Backup diario do Sistema de Planejamento')
$owner=[Security.Principal.WindowsIdentity]::GetCurrent()
$tasks=foreach($name in $names){
    $t=Get-ScheduledTask -TaskName $name -TaskPath '\'
    if($t.State -eq 'Running' -or $t.Actions.Count -ne 1 -or $t.Actions[0].WorkingDirectory.TrimEnd('\') -ne $root){
        throw "Tarefa em uso ou pasta incorreta: $name"
    }
    if($t.Principal.UserId -notin @($env:USERNAME,$owner.Name,$owner.User.Value) -or $t.Principal.RunLevel -ne 'Limited'){
        throw "Revise a conta de $name"
    }
    $t
}
if(!(Test-Path -LiteralPath $PastaCopia -PathType Container)){throw 'Pasta de reversao inexistente'}
$before=@{}
foreach($t in $tasks){
    $before[$t.TaskName]=Export-ScheduledTask -TaskName $t.TaskName -TaskPath '\'
    $path=Join-Path $PastaCopia ($t.TaskName+'.xml')
    if(!$Reverter){
        if(Test-Path -LiteralPath $path){throw 'Use uma pasta nova para a reversao'}
        Set-Content -LiteralPath $path -Value $before[$t.TaskName] -Encoding Unicode
    }elseif(!(Test-Path -LiteralPath $path -PathType Leaf)){throw 'Copia de reversao ausente'}
}
$updated=@()
try{
    foreach($t in $tasks){
        $name=$t.TaskName
        if($Reverter){
            $xml=Get-Content -Raw -LiteralPath (Join-Path $PastaCopia ($name+'.xml'))
            Register-ScheduledTask -TaskName $name -TaskPath '\' -Xml $xml -Force | Out-Null
        }else{
            $t.Principal.LogonType='S4U'
            if($name -ne $names[2]){
                $t.Triggers=@(New-ScheduledTaskTrigger -AtStartup)
                $t.Settings.ExecutionTimeLimit='PT0S'
                $t.Settings.RestartCount=5
                $t.Settings.RestartInterval='PT1M'
            }
            $t.Settings.StartWhenAvailable=$true
            $t.Settings.DisallowStartIfOnBatteries=$false
            $t.Settings.StopIfGoingOnBatteries=$false
            $t.Settings.MultipleInstances='IgnoreNew'
            Set-ScheduledTask -InputObject $t | Out-Null
        }
        $updated+=$name
        $saved=Get-ScheduledTask -TaskName $name -TaskPath '\'
        if(!$Reverter -and ($saved.Principal.LogonType -ne 'S4U' -or ($name -ne $names[2] -and $saved.Triggers[0].CimClass.CimClassName -ne 'MSFT_TaskBootTrigger'))){throw "Falha ao validar $name"}
        Write-Output "$name / $($saved.Principal.LogonType) / $($saved.Triggers.Count) gatilho(s)"
    }
}catch{
    foreach($name in $updated){Register-ScheduledTask -TaskName $name -TaskPath '\' -Xml $before[$name] -Force | Out-Null}
    throw
}
