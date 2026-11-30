$ErrorActionPreference = 'Continue'
$workspace = $env:CODER_WORKSPACE
$tvIp = $env:TV_IP
if (-not $workspace) { throw 'Set CODER_WORKSPACE, for example yourname/main' }
if (-not $tvIp) { $tvIp = '192.168.1.75' }
$coder = "$env:USERPROFILE\.claude\bin\coder.exe"
$log = Join-Path $PSScriptRoot 'ssh-stable.log'
while ($true) {
  Add-Content -Path $log -Value "START $(Get-Date -Format o)"
  Write-Host 'Hisense SSH: connecting. Keep this window open.' -ForegroundColor Green
  & $coder ssh $workspace -R "18008:${tvIp}:8008"
  Add-Content -Path $log -Value "EXIT $(Get-Date -Format o) code=$LASTEXITCODE"
  Write-Host 'Hisense SSH: reconnecting in 5 seconds...' -ForegroundColor Yellow
  Start-Sleep -Seconds 5
}
