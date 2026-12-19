# One-time migration helper (Netlify -> Cloudflare). Copies the daily backups backups/YYYY-MM-DD from the
# Netlify Blobs store pf-workouts-v2 into the R2 bucket pf-workouts-v2, under the same keys.
# - Netlify side is READ-ONLY (netlify blobs:get). The live document shared-workout-database is NOT copied:
#   the user's data goes in through Export JSON -> Import JSON in the app.
# - Run it BEFORE importing on the new site (empty bucket), so no copied file replaces a newer snapshot.
# - Needs: netlify CLI logged in and linked (this repo), and `npx wrangler login` done once.
# Usage, from the repo root in PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\copy-netlify-backups-to-r2.ps1           (to Cloudflare)
#   powershell -ExecutionPolicy Bypass -File scripts\copy-netlify-backups-to-r2.ps1 -Local -PersistTo <dir>
#     (test run into the local bucket of `wrangler pages dev --persist-to <dir>`)
param([switch]$Local, [string]$PersistTo = '')

$ErrorActionPreference = 'Stop'
$store = 'pf-workouts-v2'
$dir = Join-Path $PSScriptRoot '..\migration-backups'   # git-ignored: personal data
New-Item -ItemType Directory -Force $dir | Out-Null

$keys = netlify blobs:list $store --prefix backups/ --json | ConvertFrom-Json |
  ForEach-Object { $_.blobs } | ForEach-Object { $_.key } | Where-Object { $_ -match '^backups/\d{4}-\d{2}-\d{2}$' }
if (-not $keys) { throw 'No backups found in Netlify Blobs (is the netlify CLI logged in and linked?)' }

$target = if ($Local) { @('--local') + $(if ($PersistTo) { @('--persist-to', $PersistTo) } else { @() }) } else { @('--remote') }
foreach ($key in $keys) {
  $file = Join-Path $dir ($key -replace '/', '_')
  netlify blobs:get $store $key -O $file | Out-Null
  Get-Content -Raw $file | ConvertFrom-Json | Out-Null   # refuses to upload a file that is not JSON
  npx --yes wrangler@4 r2 object put "$store/$key" --file $file --content-type application/json @target
  if ($LASTEXITCODE -ne 0) { throw "Upload failed for $key" }
  Write-Host "copied $key"
}
Write-Host "Done: $($keys.Count) backups copied to R2 bucket $store."
