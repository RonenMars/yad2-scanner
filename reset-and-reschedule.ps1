#Requires -RunAsAdministrator
<#
  reset-and-reschedule.ps1
  Resets the Neon + Sheets DB and reinstalls the test scheduler task (15-min cycle).
  Run from an elevated PowerShell 7 prompt inside the project directory.

  -Stop : kill any currently running task instance before reinstalling.
#>

param(
    [switch]$Stop
)

$ErrorActionPreference = "Stop"
$ProjectDir = "C:\Users\PC\Desktop\dev\yad2-scanner"
$Python     = "$ProjectDir\.venv\Scripts\python.exe"
$Op         = "C:\Users\PC\AppData\Local\Microsoft\WinGet\Links\op.exe"
$EnvFile    = "$ProjectDir\.env.op"
$TaskName   = "Yad2 Scanner"
$TestXml    = "$ProjectDir\task.test.xml"

if ($Stop) {
    Write-Host "`n=== Stopping running instance (if any) ===" -ForegroundColor Cyan
    schtasks /End /TN $TaskName 2>&1 | Out-Null
    Write-Host "Stop signal sent (no-op if task was not running)."
}

Write-Host "`n=== Step 1: Reset Neon + Google Sheets ===" -ForegroundColor Cyan
& $Op run --env-file=$EnvFile -- $Python "$ProjectDir\reset_stores.py" --yes
if ($LASTEXITCODE -ne 0) { throw "DB reset failed (exit $LASTEXITCODE)" }
Write-Host "DB reset complete." -ForegroundColor Green

Write-Host "`n=== Step 2: Reinstall scheduler task ===" -ForegroundColor Cyan
schtasks /Delete /TN $TaskName /F 2>&1 | Out-Null
Write-Host "Old task removed (or did not exist)."

$cred = Get-Credential -UserName $env:USERNAME -Message "Enter your Windows password for the scheduled task:"
schtasks /Create /TN $TaskName /XML $TestXml /RU $env:USERNAME /RP $cred.GetNetworkCredential().Password
if ($LASTEXITCODE -ne 0) { throw "Task creation failed (exit $LASTEXITCODE)" }
Write-Host "Scheduler task created." -ForegroundColor Green

Write-Host "`n=== Done ===" -ForegroundColor Cyan
Write-Host "DB reset + test task installed (15-min cycle)."
Write-Host "Run '.\reschedule.ps1 -Mode op -Stop' to switch to the 3h production schedule."
Write-Host "Watch logs:"
Write-Host "  Get-Content '$ProjectDir\scan.log' -Wait -Tail 20" -ForegroundColor Yellow
