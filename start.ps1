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
    Write-Host "  2) On your phone (same Wi-Fi): YAOP -> Create vault -> Connect a server -> scan:"
    Write-Host "       (server URL: ${TargetUrl})"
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
        Show-SetupQr $Url
    }
    { $_ -in @("start", "up") } {
        docker compose up -d --build
        Write-Host -NoNewline "Waiting for YAOP server..."
        for ($i = 0; $i -lt 30; $i++) {
            docker compose exec -T server /app/yaop-server -healthcheck *> $null
            if ($LASTEXITCODE -eq 0) {
                Write-Host " ready!"
                break
            }
            Write-Host -NoNewline "."
            Start-Sleep -Milliseconds 500
        }
        Show-SetupQr $Url
    }
    default {
        Write-Error "Usage: .\start.ps1 [start|qr [URL]|stop|logs]"
    }
}
