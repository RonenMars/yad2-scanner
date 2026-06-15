#Requires -RunAsAdministrator
<#
  reschedule-remind.ps1
  Installs (or reinstalls) the Yad2 Remind Windows task from task.remind.xml.

  USAGE (elevated PowerShell 7):
    .\reschedule-remind.ps1           # install / reinstall
    .\reschedule-remind.ps1 -Stop     # kill any running instance first, then reinstall

  The task runs remind.py every 5 minutes via PowerShell -WindowStyle Hidden
  so no console window flashes on screen.  Requires the user to be logged on
  (LogonType=InteractiveToken) — which is always the case on this machine.
#>

param(
    [switch]$Stop
)

$TaskName   = "Yad2 Remind"
$ProjectDir = "C:\Users\PC\Desktop\dev\yad2-scanner"
$XmlPath    = "$ProjectDir\task.remind.xml"

if (-not (Test-Path $XmlPath)) {
    Write-Error "task.remind.xml not found at $XmlPath"
    exit 1
}

if ($Stop) {
    Write-Host "Stopping $TaskName ..." -ForegroundColor Yellow
    schtasks /End /TN $TaskName 2>$null
    Start-Sleep -Seconds 2
}

schtasks /Delete /TN $TaskName /F 2>$null | Out-Null

Write-Host "Installing $TaskName from $XmlPath ..." -ForegroundColor Cyan
schtasks /Create /TN $TaskName /XML $XmlPath /F

if ($LASTEXITCODE -eq 0) {
    Write-Host "`n$TaskName installed successfully." -ForegroundColor Green
    Write-Host "Next run: within 5 minutes (StartWhenAvailable)."
    Write-Host "Error log: $ProjectDir\logs\remind.error.log" -ForegroundColor DarkGray
} else {
    Write-Error "schtasks import failed (exit $LASTEXITCODE)"
}
