# Starts YAOP (sync server + web UI) with Docker on Windows.
# Pulls the prebuilt GHCR image by default; falls back to building locally if unavailable.
#
# Usage:
#   .\start.ps1              Start server + web UI (pull prebuilt image, fallback to local build)
#   .\start.ps1 build        Build locally from source and start
#   .\start.ps1 qr [URL]     Print the mobile setup QR again (optional custom URL)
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

function Wait-Ready {
    Write-Host -NoNewline "Waiting for YAOP server..."
    for ($i = 0; $i -lt 40; $i++) {
        docker compose exec -T server /app/yaop-server -healthcheck *> $null
        if ($LASTEXITCODE -eq 0) {
            Write-Host " ready!"
            return
        }
        Write-Host -NoNewline "."
        Start-Sleep -Milliseconds 500
    }
    Write-Warning "Timed out waiting for YAOP server (check .\start.ps1 logs)"
}

function Show-Info([string]$TargetUrl) {
    $port = if ($env:YAOP_PORT) { $env:YAOP_PORT } else { "8765" }
    if ([string]::IsNullOrWhiteSpace($TargetUrl)) {
        $ip = Get-LanIp
        $TargetUrl = "http://${ip}:${port}"
    }
    Write-Host ""
    Write-Host "  Web UI:      http://localhost:${port}"
    Write-Host "               Open it in your browser to create your single account"
    Write-Host "               and download your 24 recovery words (.txt or .md)."
    Write-Host "  LAN URL:     ${TargetUrl}   (to connect Desktop / Android on your Wi-Fi)"
    Write-Host ""
    Write-Host "  Optional - scan this QR to start directly from Android instead:"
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
        Show-Info $Url
    }
    "build" {
        docker compose -f compose.yaml -f compose.build.yaml up -d --build
        Wait-Ready
        Show-Info $Url
    }
    { $_ -in @("start", "up") } {
        docker compose pull *> $null
        if ($LASTEXITCODE -eq 0) {
            docker compose up -d
        } elseif (Test-Path "Dockerfile") {
            Write-Host "Prebuilt image not available locally yet - building from source..."
            docker compose -f compose.yaml -f compose.build.yaml up -d --build
        } else {
            docker compose up -d
        }
        Wait-Ready
        Show-Info $Url
    }
    default {
        Write-Error "Usage: .\start.ps1 [start|build|qr [URL]|stop|logs]"
    }
}
