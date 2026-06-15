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
    [string]$Cron,

    # Compact duration string: repeat every N hours/minutes/seconds starting at
    # midnight.  Examples: "3h", "90m", "1h 30m", "2h 15m 30s"
    # Seconds are rounded to the nearest minute. Cannot be used with -Cron.
    [string]$Every,

    # Stop any currently running instance of the task before reinstalling.
    # Use this when switching modes mid-run to avoid overlapping processes.
    [switch]$Stop,

    # After installing, disable then immediately re-enable the task so Windows
    # clears the missed-run backlog (StartWhenAvailable). Without this, the task
    # fires instantly on registration because the start boundary is in the past.
    [switch]$NoImmediateRun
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

function ConvertFrom-DurationString {
    <# Parse a compact duration string ("3h", "1h 30m", "90m 45s") into total minutes. #>
    param([string]$Duration)
    $h = 0; $m = 0; $s = 0
    if ($Duration -match '(\d+)\s*h') { $h = [int]$Matches[1] }
    if ($Duration -match '(\d+)\s*m') { $m = [int]$Matches[1] }
    if ($Duration -match '(\d+)\s*s') { $s = [int]$Matches[1] }
    $totalMinutes = $h * 60 + $m + [math]::Round($s / 60)
    if ($totalMinutes -lt 1) { throw "Duration must be at least 1 minute: '$Duration'" }
    if (1440 % $totalMinutes -ne 0) {
        Write-Host ("  Warning: 1440 min/day is not evenly divisible by {0} min — " +
                    "last interval of the day will be shorter.") -f $totalMinutes -ForegroundColor DarkYellow
    }
    return $totalMinutes
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

$XmlToImport = $BaseXml
$TempFile    = $null

if ($Every -and $Cron) { throw "Use -Every or -Cron, not both." }

if ($Every) {
    Write-Host "`n=== Parsing -Every duration ===" -ForegroundColor Cyan
    $intervalMin = ConvertFrom-DurationString $Every
    $h = [math]::Floor($intervalMin / 60); $m = $intervalMin % 60
    $intervalLabel = if ($h -gt 0 -and $m -gt 0) { "${h}h ${m}m" }
                     elseif ($h -gt 0)            { "${h}h" }
                     else                          { "${m}m" }
    Write-Host "  Interval: every $intervalLabel ($intervalMin min)"

    $times = [System.Collections.Generic.List[PSCustomObject]]::new()
    for ($min = 0; $min -lt 1440; $min += $intervalMin) {
        $times.Add([PSCustomObject]@{ Hour = [math]::Floor($min / 60); Minute = $min % 60 })
    }

    $timeLabels = $times | ForEach-Object {
        $period = if ($_.Hour -lt 12) { "AM" } else { "PM" }
        $h12    = if ($_.Hour % 12 -eq 0) { 12 } else { $_.Hour % 12 }
        "{0:D2}:{1:D2} ({2}:{3:D2} {4})" -f $_.Hour, $_.Minute, $h12, $_.Minute, $period
    }
    Write-Host ""
    Write-Host "New schedule — $($times.Count) daily trigger(s):" -ForegroundColor Green
    $timeLabels | ForEach-Object { Write-Host "  • $_" }
    Write-Host ""

    $TempFile    = Set-XmlTriggers -XmlPath $BaseXml -Times $times
    $XmlToImport = $TempFile
}

if ($Cron) {
    Write-Host "`n=== Parsing cron expression(s) ===" -ForegroundColor Cyan
    $times = ConvertFrom-CronExpressions $Cron
    if ($times.Count -eq 0) { throw "No valid times parsed from: $Cron" }

    # Readable schedule summary
    $timeLabels = $times | ForEach-Object {
        $h = $_.Hour; $m = $_.Minute
        $period = if ($h -lt 12) { "AM" } else { "PM" }
        $h12    = if ($h % 12 -eq 0) { 12 } else { $h % 12 }
        "{0:D2}:{1:D2} ({2}:{3:D2} {4})" -f $h, $m, $h12, $m, $period
    }
    Write-Host ""
    Write-Host "New schedule — $($times.Count) daily trigger(s):" -ForegroundColor Green
    $timeLabels | ForEach-Object { Write-Host "  • $_" }

    # Gap analysis: show interval between consecutive triggers
    if ($times.Count -gt 1) {
        $gaps = for ($i = 1; $i -lt $times.Count; $i++) {
            $prev = $times[$i-1]; $curr = $times[$i]
            ($curr.Hour * 60 + $curr.Minute) - ($prev.Hour * 60 + $prev.Minute)
        }
        $minGap = ($gaps | Measure-Object -Minimum).Minimum
        $maxGap = ($gaps | Measure-Object -Maximum).Maximum
        if ($minGap -eq $maxGap) {
            $h = [math]::Floor($minGap / 60); $m = $minGap % 60
            $intervalStr = if ($h -gt 0 -and $m -gt 0) { "${h}h ${m}min" }
                           elseif ($h -gt 0)            { "${h}h" }
                           else                          { "${m}min" }
            Write-Host "  Interval: every $intervalStr" -ForegroundColor DarkGray
        } else {
            Write-Host "  Interval: varies (${minGap}–${maxGap} min between triggers)" -ForegroundColor DarkGray
        }
    }
    Write-Host ""

    $TempFile    = Set-XmlTriggers -XmlPath $BaseXml -Times $times
    $XmlToImport = $TempFile
}

if ($Stop) {
    Write-Host "`n=== Stopping running instance (if any) ===" -ForegroundColor Cyan
    schtasks /End /TN $TaskName 2>&1 | Out-Null
    Write-Host "Stop signal sent (no-op if task was not running)."
}

Write-Host "`n=== Reinstalling '$TaskName' (mode=$Mode) ===" -ForegroundColor Cyan
Write-Host "XML: $XmlToImport"

schtasks /Delete /TN $TaskName /F 2>&1 | Out-Null
Write-Host "Old task removed (or did not exist)."

$cred = Get-Credential -UserName $env:USERNAME -Message "Enter your Windows password for the scheduled task:"
schtasks /Create /TN $TaskName /XML $XmlToImport /RU $env:USERNAME /RP $cred.GetNetworkCredential().Password
if ($LASTEXITCODE -ne 0) { throw "Task creation failed (exit $LASTEXITCODE)" }

if ($TempFile -and (Test-Path $TempFile)) { Remove-Item $TempFile -Force }

if ($NoImmediateRun) {
    # Disable + re-enable resets the scheduler's missed-run tracking so the
    # task doesn't fire immediately due to StartWhenAvailable on a past boundary.
    schtasks /Change /TN $TaskName /DISABLE 2>&1 | Out-Null
    Start-Sleep -Milliseconds 500
    schtasks /Change /TN $TaskName /ENABLE  2>&1 | Out-Null
    Write-Host "Immediate catch-up run suppressed — next run at the next scheduled slot." -ForegroundColor Yellow
}

Write-Host "`n=== Done ===" -ForegroundColor Green
Write-Host "Task '$TaskName' installed."
Write-Host "Next scheduled runs:"
Write-Host "  schtasks /Query /TN '$TaskName' /FO LIST /V" -ForegroundColor Yellow
Write-Host "Watch logs:"
Write-Host "  Get-Content '$ProjectDir\logs\scan.log' -Wait -Tail 20" -ForegroundColor Yellow
