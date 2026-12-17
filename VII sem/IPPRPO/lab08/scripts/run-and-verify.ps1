param(
    [Parameter(Mandatory = $true)]
    [string]$DeployDirectory,

    [Parameter(Mandatory = $true)]
    [ValidateSet('dev', 'test')]
    [string]$Environment
)

$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $DeployDirectory 'cinema.pid'
if (Test-Path $pidFile) {
    $processId = [int](Get-Content $pidFile)
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
    Remove-Item -Force $pidFile
}

$process = Start-Process -FilePath 'java' `
    -ArgumentList '-jar', 'cinema.jar', '--config', 'config\app.properties' `
    -WorkingDirectory $DeployDirectory -PassThru
$process.Id | Set-Content $pidFile

$expectedConfig = if ($Environment -eq 'dev') {
    'capacity=3; hold-minutes=2'
} else {
    'capacity=5; hold-minutes=10'
}
$capacity = if ($Environment -eq 'dev') { 3 } else { 5 }

Start-Sleep -Seconds 2
$actualConfig = (Invoke-WebRequest 'http://localhost:8081/api/config' -UseBasicParsing).Content
if ($actualConfig -ne $expectedConfig) {
    throw "Unexpected configuration: $actualConfig"
}

for ($seat = 1; $seat -le $capacity; $seat++) {
    $response = Invoke-WebRequest "http://localhost:8081/api/reserve?seat=$seat&customer=Jenkins$seat" `
        -UseBasicParsing
    if ($response.StatusCode -ne 200) {
        throw "Reservation $seat failed"
    }
}

$rejected = $false
try {
    Invoke-WebRequest "http://localhost:8081/api/reserve?seat=$($capacity + 1)&customer=Overflow" `
        -UseBasicParsing -ErrorAction Stop | Out-Null
} catch {
    $rejected = $true
}
if (!$rejected) {
    throw 'Capacity overflow was accepted'
}

Write-Host "Smoke test passed for $Environment."
