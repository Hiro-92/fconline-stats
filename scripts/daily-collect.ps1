# Daily match collection, run by Windows Task Scheduler (task "FC Online daily collect").
# 1. Starts MySQL if needed.
# 2. Re-fetches player-level details for stored matches that lack them (oldest first, both modes).
#    The Nexon API drops matches after about 30 days, so this goes before new matches.
#    When nothing is missing this makes no API calls.
# 3. Collects new matches with whatever budget is left, one mode per day:
#    even day of month -> official (top tier 800-1300 first, then regular), odd day -> manager.
# All steps share one daily budget (limit minus 300 calls kept for the web), counted in Api_Usage.
# Logs go to logs\collect-YYYYMMDD.log in the project folder.
# Triggers: 09:30 daily, plus logon and session unlock (a PC asleep at 09:30 runs it when the user comes back).
# It runs at most once per day: if today's log already has an "end" line, it exits without doing anything.
# A run cut off by sleep has no "end" line, so the next trigger runs it again (stored matches are skipped).
# Keep this file ASCII: PowerShell 5.1 misreads UTF-8 without a BOM.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$today = Get-Date
$log = Join-Path $logDir ("collect-" + $today.ToString("yyyyMMdd") + ".log")
$mode = if ($today.Day % 2 -eq 0) { "official" } else { "manager" }

if ((Test-Path $log) -and (Select-String -Path $log -Pattern "\] end, exit=" -Quiet)) { exit 0 }

function Write-Log($text) { "[$((Get-Date).ToString('s'))] $text" | Out-File -Append -Encoding utf8 $log }

# Node prints UTF-8. Decode it as UTF-8 and write the log as UTF-8 so Korean messages stay readable.
# (Plain *>> redirection in PowerShell 5.1 mixed encodings and garbled the log on 2026-11-13.)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Invoke-Logged([scriptblock]$command) {
  & $command 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
}

Write-Log "start, new-match mode=$mode"
Invoke-Logged { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "mysql-start.ps1") }

foreach ($backfillMode in @("manager", "official")) {
  Write-Log "backfill details: $backfillMode"
  Invoke-Logged { npm.cmd run --silent backfill:details -- --mode $backfillMode }
}

if ($mode -eq "official") {
  # Top tier first (division 800-1300: Super Champions .. Challenger 3), following only opponents in that range.
  # If no top-tier user is left, the next step spends the remaining budget on regular official collection.
  Write-Log "collect new matches: official, top tier 800-1300"
  Invoke-Logged { npm.cmd run --silent collect -- --mode official --division-from 800 --division-to 1300 }
}
Write-Log "collect new matches: $mode"
Invoke-Logged { npm.cmd run --silent collect -- --mode $mode }
# New matches invalidate the analysis cache (Query_Cache); refill the shared baselines so the first page view is fast.
Write-Log "warm analysis cache"
Invoke-Logged { npm.cmd run --silent cache:warm }
Write-Log "end, exit=$LASTEXITCODE"
