# Yerel MongoDB'yi (proje içindeki taşınabilir mongod) başlatır.
# Kullanım: npm run db
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$mongod = Join-Path $root '.mongodb\bin\mongod.exe'
$dataDir = Join-Path $root '.mongo-data'
$logFile = Join-Path $dataDir 'mongod.log'
$pidFile = Join-Path $dataDir 'mongod.pid'

if (-not (Test-Path $mongod)) {
  Write-Host "mongod bulunamadı: $mongod"
  Write-Host "Önce MongoDB arşivini .mongodb klasörüne açın (bkz. README)."
  exit 1
}

$existing = Get-NetTCPConnection -LocalPort 27017 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "27017 zaten dinleniyor (PID: $($existing.OwningProcess)). Hazır."
  exit 0
}

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$proc = Start-Process -FilePath $mongod `
  -ArgumentList @('--dbpath', "`"$dataDir`"", '--bind_ip', '127.0.0.1', '--port', '27017', '--logpath', "`"$logFile`"", '--logappend') `
  -WindowStyle Hidden -PassThru

$proc.Id | Set-Content $pidFile

for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  $listening = Get-NetTCPConnection -LocalPort 27017 -State Listen -ErrorAction SilentlyContinue
  if ($listening) {
    Write-Host "MongoDB çalışıyor → 127.0.0.1:27017 (PID: $($proc.Id), veri: $dataDir)"
    exit 0
  }
  if ($proc.HasExited) {
    Write-Host "mongod beklenmedik şekilde kapandı. Log: $logFile"
    exit 1
  }
}

Write-Host "mongod 20 saniye içinde yanıt vermedi. Log: $logFile"
exit 1
