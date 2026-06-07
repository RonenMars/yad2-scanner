# Creates (or reuses) the "yad2-scanner" Neon project and writes its connection
# string into .env as DATABASE_URL. Run from YOUR session so it uses the
# `neonctl auth` you already did:   ! pwsh -File .\setup_neon.ps1
$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot '.env'

Write-Host "Looking for an existing 'yad2-scanner' project..."
$list = neonctl projects list -o json | ConvertFrom-Json
$projects = if ($null -ne $list.projects) { $list.projects } else { $list }
$proj = $projects | Where-Object { $_.name -eq 'yad2-scanner' } | Select-Object -First 1

if ($proj) {
    $projectId = $proj.id
    Write-Host "Reusing existing project: $projectId"
} else {
    Write-Host "Creating project 'yad2-scanner'..."
    $created = neonctl projects create --name yad2-scanner -o json | ConvertFrom-Json
    $projectId = $created.project.id
    Write-Host "Created project: $projectId"
}

$uri = (neonctl connection-string --project-id $projectId).Trim()
if (-not $uri) { throw "could not obtain a connection string" }

$content = Get-Content $envPath -Raw
$content = [regex]::Replace($content, '(?m)^DATABASE_URL=.*$', ('DATABASE_URL=' + $uri))
Set-Content -Path $envPath -Value $content -NoNewline -Encoding utf8

$masked = $uri -replace '://([^:]+):[^@]+@', '://$1:****@'
Write-Host ""
Write-Host "DATABASE_URL written to .env (masked): $masked"
Write-Host "Done."
