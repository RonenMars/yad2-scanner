#Requires -RunAsAdministrator
<#
  reschedule-bot.ps1
  Installs (or reinstalls) the Yad2 Bot Windows task from task.bot.xml.
  The bot runs bot.py on every system boot and restarts automatically on crash.

  USAGE (elevated PowerShell 7):
    .\reschedule-bot.ps1           # install / reinstall
    .\reschedule-bot.ps1 -Stop     # kill any running instance first, then reinstall

  After install, start it immediately without rebooting:
    schtasks /Run /TN "Yad2 Bot"
#>

param(
    [switch]$Stop
)

$TaskName = "Yad2 Bot"
$XmlPath  = "$PSScriptRoot\task.bot.xml"

if (-not (Test-Path $XmlPath)) {
    Write-Error "task.bot.xml not found at $XmlPath"
    exit 1
}

# Optionally kill the running process before reinstalling
if ($Stop) {
    Write-Host "Stopping $TaskName ..." -ForegroundColor Yellow
    schtasks /End /TN $TaskName 2>$null
    Start-Sleep -Seconds 2
}

# Remove existing task (ignore error if it doesn't exist)
schtasks /Delete /TN $TaskName /F 2>$null | Out-Null

# Import the task (prompts for password)
Write-Host "Installing $TaskName from $XmlPath ..." -ForegroundColor Cyan
schtasks /Create /TN $TaskName /XML $XmlPath /RU "PC" /RP "*"

if ($LASTEXITCODE -eq 0) {
    Write-Host "`n$TaskName installed successfully." -ForegroundColor Green
    Write-Host "Starting it now ..."
    schtasks /Run /TN $TaskName
    Write-Host "Done. Check logs\bot.error.log if anything looks wrong." -ForegroundColor Green
} else {
    Write-Error "schtasks import failed (exit $LASTEXITCODE)"
}
