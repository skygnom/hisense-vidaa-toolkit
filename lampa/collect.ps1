<#
collect.ps1 — приёмник телеметрии lampa-telemetry.js для Windows.
Чистый PowerShell 5.1+, без зависимостей и без admin/urlacl (TcpListener,
а не HttpListener — резервация netsh не нужна). Эквивалент collect.py.

Запуск (обычно двойным кликом по run-collect.cmd):
  powershell -NoProfile -ExecutionPolicy Bypass -File collect.ps1 [-Port 8877]

Endpoints (как collect.py):
  GET  /health             -> {"ok":true}
  POST /diag               -> тело JSON {batch:[...]} дописывается в diag.jsonl
  GET  /diag?b=...         -> beacon-fallback (тело в query)
  GET  /lampa-telemetry.js -> отдаёт плагин, токен __DIAG_COLLECTOR_URL__
                              заменяется на http://<Host-заголовок>/diag
CORS: * на всё. Остановка: Ctrl+C.

При первом запуске брандмауэр Windows спросит доступ — разрешить для частной
сети, иначе телевизор не достучится до ПК.
#>
#Requires -Version 5.1
param(
  [int]$Port = 8877,
  [string]$Out = (Join-Path $PSScriptRoot 'diag.jsonl'),
  [string]$Www = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-DiagLine([string]$jsonText) {
  $recv = [DateTimeOffset]::Now.ToString('yyyy-MM-ddTHH:mm:sszzz')
  $line = $null
  try {
    $obj = $jsonText | ConvertFrom-Json
    $obj | Add-Member -NotePropertyName '_recv' -NotePropertyValue $recv -Force
    $line = ConvertTo-Json -InputObject $obj -Compress -Depth 100
  } catch {
    $cut = $jsonText.Substring(0, [Math]::Min(4000, $jsonText.Length))
    $line = ConvertTo-Json -Compress -InputObject @{ raw = $cut; _recv = $recv }
  }
  [System.IO.File]::AppendAllText($Out, $line + "`n", $Utf8)
}

function Send-Response($stream, [int]$code, [string]$text, [string]$contentType, [byte[]]$bodyBytes) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("HTTP/1.1 $code $text`r`n")
  [void]$sb.Append("Access-Control-Allow-Origin: *`r`n")
  [void]$sb.Append("Access-Control-Allow-Methods: GET, POST, OPTIONS`r`n")
  [void]$sb.Append("Access-Control-Allow-Headers: *`r`n")
  [void]$sb.Append("Connection: close`r`n")
  if ($contentType) { [void]$sb.Append("Content-Type: $contentType`r`n") }
  [void]$sb.Append("Cache-Control: no-store`r`n")
  [void]$sb.Append("Content-Length: $($bodyBytes.Length)`r`n`r`n")
  $head = $Utf8.GetBytes($sb.ToString())
  $stream.Write($head, 0, $head.Length)
  if ($bodyBytes.Length -gt 0) { $stream.Write($bodyBytes, 0, $bodyBytes.Length) }
  $stream.Flush()
}

function Send-Json($stream, [int]$code, [string]$text, [hashtable]$obj) {
  $bytes = $Utf8.GetBytes((ConvertTo-Json -Compress -InputObject $obj))
  Send-Response $stream $code $text 'application/json' $bytes
}

function Handle-Client($client) {
  $stream = $client.GetStream()
  $reader = New-Object System.IO.StreamReader($stream, $Utf8)
  $requestLine = $reader.ReadLine()
  if ([string]::IsNullOrWhiteSpace($requestLine)) { return }
  $parts = $requestLine -split ' '
  $method = $parts[0].ToUpperInvariant()
  $target = $parts[1]
  $headers = @{}
  while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line -or $line -eq '') { break }
    $idx = $line.IndexOf(':')
    if ($idx -gt 0) {
      $headers[$line.Substring(0, $idx).Trim().ToLowerInvariant()] = $line.Substring($idx + 1).Trim()
    }
  }
  $body = ''
  if ($method -eq 'POST') {
    $len = 0
    if ($headers.ContainsKey('content-length')) {
      [void][int]::TryParse($headers['content-length'], [ref]$len)
    }
    if ($len -gt 0) {
      $buf = New-Object 'char[]' $len
      $read = 0
      while ($read -lt $len) {
        $n = $reader.Read($buf, $read, $len - $read)
        if ($n -le 0) { break }
        $read += $n
      }
      if ($read -gt 0) { $body = ($buf[0..($read - 1)] -join '') }
    }
  }
  $q = $target.IndexOf('?')
  $path = $target
  $query = ''
  if ($q -ge 0) {
    $path = $target.Substring(0, $q)
    $query = $target.Substring($q + 1)
  }
  $hostHeader = $headers['host']
  if ([string]::IsNullOrWhiteSpace($hostHeader)) { $hostHeader = "127.0.0.1:$Port" }

  Write-Host ((Get-Date -Format 'HH:mm:ss') + ' ' + $method + ' ' + $target)

  if ($method -eq 'OPTIONS') {
    Send-Response $stream 204 'No Content' $null ([byte[]]@())
    return
  }
  if ($method -eq 'POST' -and $path -eq '/diag') {
    Write-DiagLine $body
    Send-Json $stream 200 'OK' @{ ok = $true }
    return
  }
  if ($method -eq 'GET' -and $path -eq '/health') {
    Send-Json $stream 200 'OK' @{ ok = $true }
    return
  }
  if ($method -eq 'GET' -and $path -eq '/diag') {
    $beacon = ''
    foreach ($pair in ($query -split '&')) {
      if ($pair.StartsWith('b=')) { $beacon = $pair.Substring(2); break }
    }
    if ($beacon -ne '') {
      $decoded = [Uri]::UnescapeDataString($beacon)
      Write-DiagLine $decoded
    }
    Send-Json $stream 200 'OK' @{ ok = $true }
    return
  }
  if ($method -eq 'GET') {
    $name = $path.TrimStart('/')
    if ($name -ne '' -and -not $name.Contains('/') -and -not $name.Contains('..')) {
      $filePath = Join-Path $Www $name
      if (Test-Path -LiteralPath $filePath -PathType Leaf) {
        $bytes = [System.IO.File]::ReadAllBytes($filePath)
        if ($name.EndsWith('.js')) {
          $collector = 'http://' + $hostHeader + '/diag'
          $text = $Utf8.GetString($bytes).Replace('__DIAG_COLLECTOR_URL__', $collector)
          $bytes = $Utf8.GetBytes($text)
        }
        $ctype = 'application/octet-stream'
        if ($name.EndsWith('.js')) { $ctype = 'application/javascript' }
        Send-Response $stream 200 'OK' $ctype $bytes
        return
      }
    }
  }
  Send-Json $stream 404 'Not Found' @{ ok = $false }
}

$lanIp = $null
try {
  $lanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -First 1).IPAddress
} catch {}
if (-not $lanIp) { $lanIp = 'IP-PC (см. ipconfig)' }

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Port)
$listener.Start()
Write-Host "collect.ps1: порт $Port, журнал $Out, статика $Www"
Write-Host "Адрес для TV: http://${lanIp}:$Port"
Write-Host "Плагин в Lampa (Настройки -> Расширения -> Добавить плагин):"
Write-Host "  http://${lanIp}:$Port/lampa-telemetry.js"
Write-Host "Проверка с этого ПК (второе окно): curl http://127.0.0.1:$Port/health"
Write-Host 'Остановка: Ctrl+C. Брандмауэр Windows: разрешить частную сеть.'

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 10000
      $client.SendTimeout = 10000
      Handle-Client $client
    } catch {
      Write-Host ((Get-Date -Format 'HH:mm:ss') + ' WARN ' + $_.Exception.Message)
    } finally {
      try { $client.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
