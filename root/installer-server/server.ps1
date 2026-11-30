$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 9000
$coder = "$env:USERPROFILE\.claude\bin\coder.exe"
$tunnelStarted = $false
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Any, $port)
$listener.Start()
$workspace = $env:CODER_WORKSPACE
if (-not $workspace) { throw 'Set CODER_WORKSPACE, for example yourname/main' }
Write-Host 'Hisense Q0924 ROOT FIX v1.0.4' -ForegroundColor Green
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.*' } | ForEach-Object {
  Write-Host "Open on Hisense: http://$($_.IPAddress):$port/install.html" -ForegroundColor Cyan
}
Write-Host 'Keep this window open. No open-web access is used.'

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $remote = $client.Client.RemoteEndPoint.Address.ToString()
    $stream = $client.GetStream()
    $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::ASCII)
    $request = $reader.ReadLine()
    if (-not $request) { continue }
    $length = 0
    while ($true) {
      $line = $reader.ReadLine()
      if (-not $line) { break }
      if ($line -match '^Content-Length:\s*(\d+)') { $length = [int]$Matches[1] }
    }
    $parts = $request.Split(' ')
    $method = $parts[0]
    $url = [Uri]::UnescapeDataString($parts[1].Split('?')[0])
    Write-Host "$remote $method $url"
    $status = '200 OK'
    $type = 'text/plain; charset=utf-8'
    [byte[]]$body = @()
    if ($method -eq 'POST' -and $url -eq '/recon') {
      $chars = New-Object char[] $length
      $read = 0
      while ($read -lt $length) {
        $n = $reader.Read($chars, $read, $length - $read)
        if ($n -le 0) { break }
        $read += $n
      }
      $text = [Text.Encoding]::UTF8.GetString([Text.Encoding]::ASCII.GetBytes(($chars[0..($read-1)] -join '')))
      $capture = Join-Path $root ('capture-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt')
      [IO.File]::WriteAllText($capture, $text, [Text.Encoding]::UTF8)
      Write-Host $text
      $body = [Text.Encoding]::ASCII.GetBytes('ok')
      if (-not $tunnelStarted -and $text -match 'INSTALL') {
        $tunnelStarted = $true
        $command = "& '$coder' ssh $workspace -R '18008:${remote}:8008'"
        $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
        Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand',$encoded
        Write-Host "Opening SSH tunnel for $remote; keep the new window open." -ForegroundColor Yellow
      }
    } elseif ($method -eq 'GET') {
      $file = $null
      if ($url -eq '/' -or $url -eq '/install.html') { $file = Join-Path $root 'install.html' }
      if ($url -eq '/pub/installer.ipk') { $file = Join-Path $root 'pub\installer.ipk' }
      if ($url -eq '/pub/sw2.js') { $file = Join-Path $root 'pub\sw2.js' }
      if ($file -and (Test-Path $file -PathType Leaf)) {
        $body = [IO.File]::ReadAllBytes($file)
        if ($file -like '*.html') { $type = 'text/html; charset=utf-8' } else { $type = 'application/octet-stream' }
      } else {
        $status = '404 Not Found'
        $body = [Text.Encoding]::ASCII.GetBytes('not found')
      }
    } else {
      $status = '405 Method Not Allowed'
    }
    $head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status`r`nContent-Type: $type`r`nContent-Length: $($body.Length)`r`nCache-Control: no-store`r`nAccess-Control-Allow-Origin: *`r`nConnection: close`r`n`r`n")
    $stream.Write($head, 0, $head.Length)
    if ($body.Length) { $stream.Write($body, 0, $body.Length) }
    $stream.Flush()
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
  } finally {
    $client.Close()
  }
}
