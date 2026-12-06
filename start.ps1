# Starts YAOP (sync server + web UI) with Docker on Windows and prints the mobile setup QR.
# Usage:
#   .\start.ps1              Start server + web UI and print setup QR
#   .\start.ps1 qr [URL]     Print the setup QR again (optional custom URL)
#   .\start.ps1 stop         Stop the server
#   .\start.ps1 logs         Follow server logs

param(
    [string]$Command = "start",
    [string]$Url = ""
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Stop-WithError([string]$Message) {
    Write-Host ""
    Write-Host "  X $Message" -ForegroundColor Red
    Write-Host ""
    exit 1
}

# The failures a first run actually hits, each with what fixes it.
function Test-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Stop-WithError "Docker is not installed. Install Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/"
    }
    docker compose version *> $null
    if ($LASTEXITCODE -ne 0) { Stop-WithError "This Docker has no 'docker compose'. Update Docker Desktop." }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Docker is not running. Open Docker Desktop and wait until it says 'Engine running'." }
}

function Get-LanIp {
    try {
        $route = Get-NetRoute -DestinationPrefix "0.0.0.0/0" -ErrorAction Stop |
            Sort-Object RouteMetric, InterfaceMetric |
            Select-Object -First 1
        $addr = Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
            Select-Object -First 1
        if ($addr) { return $addr.IPAddress }
    } catch {}
    return "127.0.0.1"
}

function Show-SetupQr([string]$TargetUrl) {
    $port = if ($env:YAOP_PORT) { $env:YAOP_PORT } else { "8765" }
    if ([string]::IsNullOrWhiteSpace($TargetUrl)) {
        $ip = Get-LanIp
        $TargetUrl = "http://${ip}:${port}"
    }
    $token = (docker compose exec -T server cat /data/yaop/bearer.token 2>$null)
    if ($token) { $token = $token.Trim() }
    Write-Host ""
    Write-Host "  1) On this PC, open (it connects the web app to this server, nothing to paste):"
    if ($token) {
        Write-Host "       http://localhost:${port}/#setup=${token}"
    } else {
        Write-Host "       http://localhost:${port}"
    }
    Write-Host ""
    Write-Host "  2) On your phone (same Wi-Fi): YAOP -> Create a new vault -> With a server ->"
    Write-Host "     Scan the server's setup code. Server URL: ${TargetUrl}"
    if ($TargetUrl -like "http://127.*") {
        Write-Host "     ! Could not find this PC's Wi-Fi address. Pass it: .\start.ps1 qr http://<pc-ip>:${port}"
    }
    Write-Host "     If the phone cannot connect: same Wi-Fi? Windows firewall allowing port ${port}?"
    Write-Host ""
    docker compose exec -T server sh -c `
        '/app/yaop-server -data-dir /data/yaop -print-setup -public-url "$1" | qrencode -t ansiutf8' _ $TargetUrl
}

switch ($Command.ToLower()) {
    "stop" {
        docker compose down
    }
    "logs" {
        docker compose logs -f
    }
    "qr" {
        Test-Docker
        Show-SetupQr $Url
    }
    { $_ -in @("start", "up") } {
        Test-Docker
        # Phones cannot reach "localhost": the server hands this address out in pairing QRs.
        if (-not $env:YAOP_PUBLIC_URL) {
            $p = if ($env:YAOP_PORT) { $env:YAOP_PORT } else { "8765" }
            $env:YAOP_PUBLIC_URL = if ($Url) { $Url } else { "http://$(Get-LanIp):$p" }
        }
        docker compose up -d --build
        if ($LASTEXITCODE -ne 0) {
            $port = if ($env:YAOP_PORT) { $env:YAOP_PORT } else { "8765" }
            Stop-WithError "Could not build or start (the error is above). If port $port is in use: `$env:YAOP_PORT=8766; .\start.ps1"
        }
        Write-Host -NoNewline "Waiting for YAOP server..."
        $ready = $false
        for ($i = 0; $i -lt 60; $i++) {
            docker compose exec -T server /app/yaop-server -healthcheck *> $null
            if ($LASTEXITCODE -eq 0) {
                Write-Host " ready!"
                $ready = $true
                break
            }
            Write-Host -NoNewline "."
            Start-Sleep -Milliseconds 500
        }
        if (-not $ready) { Stop-WithError "The server did not answer in 30 s. See why with: .\start.ps1 logs" }
        Show-SetupQr $Url
    }
    default {
        Write-Error "Usage: .\start.ps1 [start|qr [URL]|stop|logs]"
    }
}
