#Requires -RunAsAdministrator
<#
  reset-and-reschedule.ps1
  Resets the Neon + Sheets DB, then delegates scheduling to reschedule.ps1.
  Run from an elevated PowerShell 7 prompt inside the project directory.

  USAGE:
    .\reset-and-reschedule.ps1                          # reset DB + test task (15-min)
    .\reset-and-reschedule.ps1 -Mode op                 # reset DB + production task (3h)
    .\reset-and-reschedule.ps1 -Mode op -Stop -NoImmediateRun

  All flags except -Mode are forwarded to reschedule.ps1 as-is.
  -Mode           : prod | op | test (default: test)
  -Stop           : kill any running instance before reinstalling
  -NoImmediateRun : suppress the instant StartWhenAvailable catch-up run
  -Cron           : override triggers with cron expressions (forwarded to reschedule.ps1)
  -Every          : override triggers with a compact duration, e.g. "3h", "1h 30m" (forwarded)
#>

param(
    [ValidateSet("prod", "op", "test")]
    [string]$Mode = "test",

    [switch]$Stop,
    [switch]$NoImmediateRun,
    [string]$Cron,
    [string]$Every
)

$ErrorActionPreference = "Stop"
$ProjectDir = "C:\Users\PC\Desktop\dev\yad2-scanner"
$Python     = "$ProjectDir\.venv\Scripts\python.exe"
$Op         = "C:\Users\PC\AppData\Local\Microsoft\WinGet\Links\op.exe"
$EnvFile    = "$ProjectDir\.env.op"

Write-Host "`n=== Step 1: Reset Neon + Google Sheets ===" -ForegroundColor Cyan
& $Op run --env-file=$EnvFile -- $Python "$ProjectDir\reset_stores.py" --yes
if ($LASTEXITCODE -ne 0) { throw "DB reset failed (exit $LASTEXITCODE)" }
Write-Host "DB reset complete." -ForegroundColor Green

Write-Host "`n=== Step 2: Reinstall scheduler task ===" -ForegroundColor Cyan
$rescheduleArgs = @("-Mode", $Mode)
if ($Stop)           { $rescheduleArgs += "-Stop" }
if ($NoImmediateRun) { $rescheduleArgs += "-NoImmediateRun" }
if ($Cron)           { $rescheduleArgs += @("-Cron", $Cron) }
if ($Every)          { $rescheduleArgs += @("-Every", $Every) }

& "$ProjectDir\reschedule.ps1" @rescheduleArgs
