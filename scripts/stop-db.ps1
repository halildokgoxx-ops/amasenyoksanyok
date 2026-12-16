# Yerel MongoDB'yi durdurur.
# Kullanım: npm run db:stop
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root '.mongo-data'
$pidFile = Join-Path $dataDir 'mongod.pid'

if (-not (Test-Path $pidFile)) {
  Write-Host 'PID dosyası yok; mongod bu script ile başlatılmamış olabilir.'
  exit 0
}

$processId = (Get-Content $pidFile -Raw).Trim()
$proc = Get-Process -Id $processId -ErrorAction SilentlyContinue
if ($proc) {
  Stop-Process -Id $processId
  Write-Host "mongod durduruldu (PID: $processId)."
} else {
  Write-Host 'Süreç zaten kapalı.'
}
Remove-Item $pidFile -ErrorAction SilentlyContinue
