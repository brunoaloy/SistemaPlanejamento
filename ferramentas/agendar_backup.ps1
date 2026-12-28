param([switch]$Reverter)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$name = 'Backup diario do Sistema de Planejamento'
$task = Get-ScheduledTask -TaskName $name -TaskPath '\'
if ($task.Actions.Count -ne 1 -or $task.Actions[0].WorkingDirectory.TrimEnd('\') -ne $root -or $task.Actions[0].Arguments -notmatch 'backup_sqlite\.py') {
    throw 'A tarefa existente nao aponta para este projeto.'
}
$original = Join-Path $root 'dados\agenda_backup_anterior.xml'
if ($Reverter) {
    $xml = [xml](Get-Content -LiteralPath $original -Raw)
    if ($xml.Task.Triggers.ChildNodes.Count -ne 1) {throw 'Confira o XML da agenda anterior.'}
    $hours = @(([DateTimeOffset]::Parse($xml.Task.Triggers.CalendarTrigger.StartBoundary)).LocalDateTime.TimeOfDay)
} else {
    if (-not (Test-Path -LiteralPath $original)) {
        Export-ScheduledTask -TaskName $name -TaskPath '\' | Set-Content -LiteralPath $original -Encoding Unicode
    }
    $hours = @(7,9,11,13,15,17 | ForEach-Object {New-TimeSpan -Hours $_ -Minutes 30})
}
$triggers = @($hours | ForEach-Object {New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.Add($_))})
$settings = $task.Settings
if ($Reverter) {
    $settings.RestartCount = [int]$xml.Task.Settings.RestartOnFailure.Count
    $settings.RestartInterval = $xml.Task.Settings.RestartOnFailure.Interval
} else {
    $settings.RestartCount = 2
    $settings.RestartInterval = 'PT5M'
}
Set-ScheduledTask -TaskName $name -TaskPath '\' -Trigger $triggers -Settings $settings | Out-Null
(Get-ScheduledTask -TaskName $name -TaskPath '\').Triggers | Select-Object StartBoundary
