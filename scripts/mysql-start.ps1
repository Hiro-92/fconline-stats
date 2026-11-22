# Starts the user-level MySQL instance in the background. Does nothing if it is already running.
# It is not a Windows service, so run this again after a reboot: npm run db:start
# Keep this file ASCII: PowerShell 5.1 misreads UTF-8 without a BOM.
$ini = Join-Path $env:USERPROFILE ".mysql-fconline\my.ini"
$mysqld = "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe"

if (-not (Test-Path $ini)) { throw "Config not found: $ini" }

function Test-Listening {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $client.Connect("127.0.0.1", 3306); return $true } catch { return $false } finally { $client.Close() }
}

if (Test-Listening) {
  Write-Output "MySQL is already running."
  exit 0
}

Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=`"$ini`"" -WindowStyle Hidden

foreach ($i in 1..30) {
  Start-Sleep -Seconds 1
  if (Test-Listening) {
    Write-Output "MySQL started (127.0.0.1:3306)"
    exit 0
  }
}
throw "MySQL did not start within 30 seconds. See logs: $env:USERPROFILE\.mysql-fconline\data\*.err"
