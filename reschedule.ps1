#Requires -RunAsAdministrator
<#
  reschedule.ps1
  Reinstalls the Yad2 Scanner Windows task from the chosen XML definition.
  Use this whenever task.xml / task.op.xml changes (triggers, quiet hours, etc.).

  USAGE (elevated PowerShell 7):
    .\reschedule.ps1                         # default: task.xml (plain .env)
    .\reschedule.ps1 -Mode op                # task.op.xml  — secrets via 1Password op run
    .\reschedule.ps1 -Mode test              # task.test.xml — 15-min test cycle

    # Override the schedule with a semicolon-separated list of cron expressions.
    # Only minute and hour fields are used; day/month/weekday must be "* * *".
    .\reschedule.ps1 -Cron "0 0,3,6,9,12,15,18,21 * * *;30 8 * * *;0 23 * * *"
    .\reschedule.ps1 -Mode op -Cron "0 */2 * * *;30 8 * * *"

  XML files:
    task.xml      Production task — plain .env, every 3h + 08:30 + 23:00.
    task.op.xml   Production task — 1Password op run injection (same triggers).
    task.test.xml Test task       — 15-min cycle, --now flag, no WakeToRun.

  SCHEDULE (task.xml / task.op.xml):
    Runs:        00:00, 03:00, 06:00, 09:00, 12:00, 15:00, 18:00, 21:00 + 08:30 + 23:00
    Quiet hours: 23:30–08:30 Asia/Jerusalem (saves listings, suppresses notifications)
    Morning flush: 08:30 run notifies everything saved during quiet hours.

  -Cron FORMAT:
    Standard 5-field cron (minute hour day month weekday); day/month/weekday
    are ignored — all triggers are daily. Supported hour/minute syntax:
      single value   : 8
      comma list     : 0,3,6,9,12
      step           : */3   (every 3rd value in range, 0-based)
      range          : 6-18  (inclusive)
    Multiple expressions are separated by semicolons.
    When -Cron is supplied the base XML's <Triggers> block is replaced in a
    temp copy; the XML file on disk is NOT modified.

  NOTE: does NOT reset the database — use reset-and-reschedule.ps1 for that.
#>

param(
    [ValidateSet("prod", "op", "test")]
    [string]$Mode = "prod",

    # One or more cron expressions (semicolons as separator) that override the
    # triggers in the chosen XML.  Example: "0 */3 * * *;30 8 * * *;0 23 * * *"
    [string]$Cron
)

$ErrorActionPreference = "Stop"
$ProjectDir = "C:\Users\PC\Desktop\dev\yad2-scanner"
$TaskName   = "Yad2 Scanner"
$NS         = "http://schemas.microsoft.com/windows/2004/02/mit/task"

$XmlMap = @{
    prod = "$ProjectDir\task.xml"
    op   = "$ProjectDir\task.op.xml"
    test = "$ProjectDir\task.test.xml"
}
$BaseXml = $XmlMap[$Mode]

# ---------------------------------------------------------------------------
# Cron helpers
# ---------------------------------------------------------------------------

function Expand-CronField {
    <# Expand a single cron field (minute or hour) into a sorted int array. #>
    param([string]$Field, [int]$Min, [int]$Max)
    $result = [System.Collections.Generic.List[int]]::new()
    foreach ($part in $Field -split ',') {
        if ($part -eq '*') {
            $Min..$Max | ForEach-Object { $result.Add($_) }
        } elseif ($part -match '^(\d+)-(\d+)$') {
            [int]$Matches[1]..[int]$Matches[2] | ForEach-Object { $result.Add($_) }
        } elseif ($part -match '^\*/(\d+)$') {
            $step = [int]$Matches[1]
            for ($v = $Min; $v -le $Max; $v += $step) { $result.Add($v) }
        } elseif ($part -match '^\d+$') {
            $result.Add([int]$part)
        } else {
            throw "Unsupported cron field token: '$part'"
        }
    }
    return ($result | Sort-Object -Unique)
}

function ConvertFrom-CronExpressions {
    <# Parse semicolon-separated cron expressions into @{Hour;Minute} objects. #>
    param([string]$Expressions)
    $times = [System.Collections.Generic.List[PSCustomObject]]::new()
    foreach ($expr in ($Expressions -split ';')) {
        $expr = $expr.Trim()
        if (-not $expr) { continue }
        $parts = $expr -split '\s+'
        if ($parts.Count -lt 2) { throw "Invalid cron expression (need at least minute + hour): '$expr'" }
        $minutes = Expand-CronField $parts[0] 0 59
        $hours   = Expand-CronField $parts[1] 0 23
        foreach ($h in $hours) {
            foreach ($m in $minutes) {
                $times.Add([PSCustomObject]@{ Hour = $h; Minute = $m })
            }
        }
    }
    return ($times | Sort-Object Hour, Minute | Select-Object -Unique)
}

# ---------------------------------------------------------------------------
# XML patching
# ---------------------------------------------------------------------------

function New-TriggerNode {
    param([System.Xml.XmlDocument]$Doc, [int]$Hour, [int]$Minute)
    $t = $Doc.CreateElement("CalendarTrigger", $NS)

    $sb = $Doc.CreateElement("StartBoundary", $NS)
    $sb.InnerText = "2026-01-01T{0:D2}:{1:D2}:00" -f $Hour, $Minute
    $t.AppendChild($sb) | Out-Null

    $en = $Doc.CreateElement("Enabled", $NS)
    $en.InnerText = "true"
    $t.AppendChild($en) | Out-Null

    $sbd = $Doc.CreateElement("ScheduleByDay", $NS)
    $di  = $Doc.CreateElement("DaysInterval", $NS)
    $di.InnerText = "1"
    $sbd.AppendChild($di) | Out-Null
    $t.AppendChild($sbd) | Out-Null

    return $t
}

function Set-XmlTriggers {
    <# Replace the <Triggers> block in $XmlPath and return the patched temp file path. #>
    param([string]$XmlPath, [PSCustomObject[]]$Times)

    $doc = New-Object System.Xml.XmlDocument
    $doc.PreserveWhitespace = $true
    $reader = [System.Xml.XmlReader]::Create($XmlPath)
    try { $doc.Load($reader) } finally { $reader.Close() }

    $nsm = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
    $nsm.AddNamespace("t", $NS)

    $triggersNode = $doc.SelectSingleNode("//t:Triggers", $nsm)
    if (-not $triggersNode) { throw "No <Triggers> element found in $XmlPath" }

    # Remove all existing triggers
    $triggersNode.RemoveAll()

    foreach ($time in $Times) {
        $node = New-TriggerNode $doc $time.Hour $time.Minute
        $triggersNode.AppendChild($node) | Out-Null
    }

    $tmpPath = [System.IO.Path]::GetTempFileName() -replace '\.tmp$', '.xml'
    $settings = New-Object System.Xml.XmlWriterSettings
    $settings.Encoding = [System.Text.Encoding]::Unicode   # UTF-16 LE
    $settings.Indent   = $true
    $writer = [System.Xml.XmlWriter]::Create($tmpPath, $settings)
    try { $doc.Save($writer) } finally { $writer.Close() }

    return $tmpPath
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

$XmlToImport = $BaseXml
$TempFile    = $null

if ($Cron) {
    Write-Host "`n=== Parsing cron expression(s) ===" -ForegroundColor Cyan
    $times = ConvertFrom-CronExpressions $Cron
    if ($times.Count -eq 0) { throw "No valid times parsed from: $Cron" }

    Write-Host "Triggers to install ($($times.Count)):"
    $times | ForEach-Object { Write-Host ("  {0:D2}:{1:D2}" -f $_.Hour, $_.Minute) }

    $TempFile    = Set-XmlTriggers -XmlPath $BaseXml -Times $times
    $XmlToImport = $TempFile
    Write-Host "Patched XML written to: $TempFile"
}

Write-Host "`n=== Reinstalling '$TaskName' (mode=$Mode) ===" -ForegroundColor Cyan
Write-Host "XML: $XmlToImport"

schtasks /Delete /TN $TaskName /F 2>&1 | Out-Null
Write-Host "Old task removed (or did not exist)."

$cred = Get-Credential -UserName $env:USERNAME -Message "Enter your Windows password for the scheduled task:"
schtasks /Create /TN $TaskName /XML $XmlToImport /RU $env:USERNAME /RP $cred.GetNetworkCredential().Password
if ($LASTEXITCODE -ne 0) { throw "Task creation failed (exit $LASTEXITCODE)" }

if ($TempFile -and (Test-Path $TempFile)) { Remove-Item $TempFile -Force }

Write-Host "`n=== Done ===" -ForegroundColor Green
Write-Host "Task '$TaskName' installed."
Write-Host "Next scheduled runs:"
Write-Host "  schtasks /Query /TN '$TaskName' /FO LIST /V" -ForegroundColor Yellow
Write-Host "Watch logs:"
Write-Host "  Get-Content '$ProjectDir\scan.log' -Wait -Tail 20" -ForegroundColor Yellow
