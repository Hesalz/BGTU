param(
    [Parameter(Mandatory = $true)]
    [string]$DeployDirectory
)

$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $DeployDirectory 'cinema.pid'
$backupDirectory = Join-Path $DeployDirectory 'backup'
$previousJar = Join-Path $backupDirectory 'cinema-previous.jar'
$previousConfig = Join-Path $backupDirectory 'app-previous.properties'

if (Test-Path $pidFile) {
    $processId = [int](Get-Content $pidFile)
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
    Remove-Item -Force $pidFile
}

if (!(Test-Path $previousJar) -or !(Test-Path $previousConfig)) {
    Remove-Item -Force (Join-Path $DeployDirectory 'cinema.jar') -ErrorAction SilentlyContinue
    Remove-Item -Force (Join-Path $DeployDirectory 'config\app.properties') -ErrorAction SilentlyContinue
    Write-Host 'No previous version exists; failed deployment removed.'
    exit 0
}

Copy-Item -Force $previousJar (Join-Path $DeployDirectory 'cinema.jar')
Copy-Item -Force $previousConfig (Join-Path $DeployDirectory 'config\app.properties')
$process = Start-Process -FilePath 'java' `
    -ArgumentList '-jar', 'cinema.jar', '--config', 'config\app.properties' `
    -WorkingDirectory $DeployDirectory -PassThru
$process.Id | Set-Content $pidFile
Start-Sleep -Seconds 2
Invoke-WebRequest 'http://localhost:8081/api/status' -UseBasicParsing | Out-Null
Write-Host 'Previous version restored and started.'
