param(
    [Parameter(Mandatory = $true)]
    [string]$ArtifactPath,

    [Parameter(Mandatory = $true)]
    [string]$ConfigPath,

    [Parameter(Mandatory = $true)]
    [string]$DeployDirectory
)

$ErrorActionPreference = 'Stop'
$configDirectory = Join-Path $DeployDirectory 'config'
$backupDirectory = Join-Path $DeployDirectory 'backup'
$deployedJar = Join-Path $DeployDirectory 'cinema.jar'
$deployedConfig = Join-Path $configDirectory 'app.properties'

New-Item -ItemType Directory -Force -Path $configDirectory, $backupDirectory | Out-Null

if (Test-Path $deployedJar) {
    Copy-Item -Force $deployedJar (Join-Path $backupDirectory 'cinema-previous.jar')
}
if (Test-Path $deployedConfig) {
    Copy-Item -Force $deployedConfig (Join-Path $backupDirectory 'app-previous.properties')
}

Copy-Item -Force $ArtifactPath "$deployedJar.new"
Copy-Item -Force $ConfigPath "$deployedConfig.new"
Move-Item -Force "$deployedJar.new" $deployedJar
Move-Item -Force "$deployedConfig.new" $deployedConfig

Get-FileHash $deployedJar -Algorithm SHA256
