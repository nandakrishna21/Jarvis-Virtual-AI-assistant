param(
    [int]$Port = 8000,
    [switch]$NoOllama,
    [switch]$Lan
)

$ErrorActionPreference = "Continue"
$Root = "C:\JARVIS"
$Python = "$Root\backend\.venv\Scripts\python.exe"
$Logs = "$Root\logs"

# Low-memory defaults for this 8 GB CPU-only host. BLAS/OpenMP thread pools
# reserve memory per thread, so cap them at one. Unload the Ollama fallback
# quickly and keep Whisper on the tiny model. Set any of these in your shell
# before running to override.
if (-not $env:OMP_NUM_THREADS) { $env:OMP_NUM_THREADS = "1" }
if (-not $env:MKL_NUM_THREADS) { $env:MKL_NUM_THREADS = "1" }
if (-not $env:OPENBLAS_NUM_THREADS) { $env:OPENBLAS_NUM_THREADS = "1" }
if (-not $env:NUMEXPR_NUM_THREADS) { $env:NUMEXPR_NUM_THREADS = "1" }
if (-not $env:VECLIB_MAXIMUM_THREADS) { $env:VECLIB_MAXIMUM_THREADS = "1" }
if (-not $env:TOKENIZERS_PARALLELISM) { $env:TOKENIZERS_PARALLELISM = "false" }
if (-not $env:OLLAMA_KEEP_ALIVE) { $env:OLLAMA_KEEP_ALIVE = "30s" }
if (-not $env:JARVIS_WHISPER_MODEL) { $env:JARVIS_WHISPER_MODEL = "tiny" }

if (-not (Test-Path -LiteralPath $Python)) {
    Write-Host "Virtualenv python not found: $Python"
    exit 1
}
if (-not (Test-Path -LiteralPath $Logs)) {
    New-Item -ItemType Directory -Path $Logs | Out-Null
}

function Test-Port([int]$PortNumber) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $client.Connect("127.0.0.1", $PortNumber)
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

function Get-LanAddress {
    try {
        $candidates = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object {
                $_.IPAddress -notlike "127.*" -and
                $_.IPAddress -notlike "169.254*" -and
                $_.PrefixOrigin -ne "WellKnown" -and
                $_.InterfaceAlias -notlike "*Tailscale*" -and
                $_.IPAddress -notmatch "^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\."
            }
        $ip = $candidates |
            Sort-Object @{ Expression = {
                if ($_.IPAddress -like "192.168.*") { 0 }
                elseif ($_.IPAddress -like "10.*") { 1 }
                elseif ($_.IPAddress -match "^172\.(1[6-9]|2[0-9]|3[0-1])\.") { 2 }
                else { 3 }
            } }, InterfaceMetric |
            Select-Object -First 1 -ExpandProperty IPAddress
        return $ip
    } catch {
        return $null
    }
}

if (-not $NoOllama) {
    if (-not (Test-Port 11434)) {
        $ollama = Get-Command ollama -ErrorAction SilentlyContinue
        if ($ollama) {
            Write-Host "Starting Ollama..."
            Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden `
                -RedirectStandardOutput "$Logs\ollama.log" -RedirectStandardError "$Logs\ollama.err.log"
            Start-Sleep -Seconds 5
        } else {
            Write-Host "Ollama not on PATH - skipping local model server."
        }
    } else {
        Write-Host "Ollama already running."
    }
}

if (Test-Port $Port) {
    Write-Host "Backend already listening on $Port - nothing to start."
    exit 0
}

$HostAddress = "127.0.0.1"
if ($Lan) {
    $HostAddress = "0.0.0.0"
    $lanIp = Get-LanAddress
    Write-Host "LAN mode: the server will listen on every network interface."
    if ($lanIp) {
        Write-Host "Open JARVIS on your phone at: http://${lanIp}:$Port"
    } else {
        Write-Host "Could not detect a LAN address. Check your Wi-Fi connection."
    }
    $ts = Get-Command tailscale -ErrorAction SilentlyContinue
    if ($ts) {
        try { $tsIp = (& tailscale ip -4 2>$null | Select-Object -First 1).Trim() } catch { $tsIp = "" }
        if ($tsIp) { Write-Host "Tailscale URL (other systems, same Tailscale account): http://${tsIp}:$Port" }
    }
    Write-Host "Tip: set JARVIS_API_KEY in backend\.env if you expose JARVIS outside your trusted network."
    $env:JARVIS_LAN_MODE = "true"
}

Write-Host "Starting JARVIS backend on http://${HostAddress}:$Port (API + dashboard)"
Start-Process -FilePath $Python `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "$HostAddress", "--port", "$Port", "--workers", "1" `
    -WorkingDirectory "$Root\backend" -WindowStyle Hidden `
    -RedirectStandardOutput "$Logs\backend.log" -RedirectStandardError "$Logs\backend.err.log"

$ok = $false
for ($i = 0; $i - 30; $i++) {
    Start-Sleep -Seconds 1
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
}

if ($ok) {
    try {
        $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop | Select-Object -First 1
        $server = Get-Process -Id $listener.OwningProcess -ErrorAction Stop
        $server.PriorityClass = "AboveNormal"
        Write-Host "Backend priority raised to AboveNormal."
    } catch {
        Write-Host "Could not raise backend priority (continuing)."
    }
    Write-Host "JARVIS is up: http://127.0.0.1:$Port"
    if ($Lan) {
        $lanIp = Get-LanAddress
        if ($lanIp) {
            Write-Host "Phone / tablet URL: http://${lanIp}:$Port"
            Write-Host "On the phone: open that URL, then use the browser menu - Install app / Add to Home Screen."
            Write-Host "Note: installing as an app with offline support needs HTTPS. Without it, add it as a home-screen shortcut - the app still works on Wi-Fi."
        }
    }
} else {
    Write-Host "Backend did not become healthy. Check $Logs\backend.err.log"
    exit 1
}
