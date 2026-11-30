$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$file = Join-Path $root 'wallpapers.zip'
$port = 19000
$coder = "$env:USERPROFILE\.claude\bin\coder.exe"
if (-not (Test-Path $file -PathType Leaf)) {
  Write-Host 'Put wallpapers.zip next to this script first.' -ForegroundColor Red
  exit 1
}
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
$listener.Start()
$workspace = $env:CODER_WORKSPACE
if (-not $workspace) { throw 'Set CODER_WORKSPACE, for example yourname/main' }
$command = "& '$coder' ssh $workspace -R '19000:127.0.0.1:19000'"
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
Start-Process powershell.exe -ArgumentList '-NoExit','-EncodedCommand',$encoded
Write-Host 'Wallpaper upload server is ready. Keep both PowerShell windows open.' -ForegroundColor Green
Write-Host 'The agent will download the archive and verify its hash.'
while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $stream = $client.GetStream()
    $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::ASCII)
    $request = $reader.ReadLine()
    if (-not $request) { continue }
    while ($reader.ReadLine()) {}
    $parts = $request.Split(' ')
    $method = $parts[0]
    $url = $parts[1].Split('?')[0]
    if ($method -eq 'GET' -and $url -eq '/wallpapers.zip') {
      $body = [IO.File]::ReadAllBytes($file)
      $head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/zip`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
      $stream.Write($head, 0, $head.Length)
      $stream.Write($body, 0, $body.Length)
      $stream.Flush()
      Write-Host 'wallpapers.zip sent.'
    } else {
      $body = [Text.Encoding]::ASCII.GetBytes('not found')
      $head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 404 Not Found`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
      $stream.Write($head, 0, $head.Length)
      $stream.Write($body, 0, $body.Length)
      $stream.Flush()
    }
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
  } finally {
    $client.Close()
  }
}
