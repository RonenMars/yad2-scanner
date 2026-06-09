#Requires -RunAsAdministrator
<#
  reschedule.ps1
  Reinstalls the Yad2 Scanner Windows task from the chosen XML definition.
  Use this whenever task.xml / task.op.xml changes (triggers, quiet hours, etc.).

  USAGE (elevated PowerShell 7):
    .\reschedule.ps1              # default: task.xml (plain .env)
    .\reschedule.ps1 -Mode op     # task.op.xml  — secrets via 1Password op run
    .\reschedule.ps1 -Mode test   # task.test.xml — 15-min test cycle

  XML files:
    task.xml      Production task — plain .env, every 3h + 08:30 + 23:00.
    task.op.xml   Production task — 1Password op run injection (same triggers).
    task.test.xml Test task       — 15-min cycle, --now flag, no WakeToRun.

  SCHEDULE (task.xml / task.op.xml):
    Runs:        00:00, 03:00, 06:00, 09:00, 12:00, 15:00, 18:00, 21:00 + 08:30 + 23:00
    Quiet hours: 23:30–08:30 Asia/Jerusalem (saves listings, suppresses notifications)
    Morning flush: 08:30 run notifies everything saved during quiet hours.

  NOTE: does NOT reset the database — use reset-and-reschedule.ps1 for that.
#>

param(
    [ValidateSet("prod", "op", "test")]
    [string]$Mode = "prod"
)

$ErrorActionPreference = "Stop"
$ProjectDir = "C:\Users\PC\Desktop\dev\yad2-scanner"
$TaskName   = "Yad2 Scanner"

$XmlMap = @{
    prod = "$ProjectDir\task.xml"
    op   = "$ProjectDir\task.op.xml"
    test = "$ProjectDir\task.test.xml"
}
$Xml = $XmlMap[$Mode]

Write-Host "`n=== Reinstalling '$TaskName' (mode=$Mode) ===" -ForegroundColor Cyan
Write-Host "XML: $Xml"

# Remove existing task (ignore error if it doesn't exist)
schtasks /Delete /TN $TaskName /F 2>&1 | Out-Null
Write-Host "Old task removed (or did not exist)."

$cred = Get-Credential -UserName $env:USERNAME -Message "Enter your Windows password for the scheduled task:"
schtasks /Create /TN $TaskName /XML $Xml /RU $env:USERNAME /RP $cred.GetNetworkCredential().Password
if ($LASTEXITCODE -ne 0) { throw "Task creation failed (exit $LASTEXITCODE)" }

Write-Host "`n=== Done ===" -ForegroundColor Green
Write-Host "Task '$TaskName' installed from: $Xml"
Write-Host "Next scheduled runs visible in Task Scheduler or:"
Write-Host "  schtasks /Query /TN '$TaskName' /FO LIST /V" -ForegroundColor Yellow
Write-Host "Watch logs:"
Write-Host "  Get-Content '$ProjectDir\scan.log' -Wait -Tail 20" -ForegroundColor Yellow
