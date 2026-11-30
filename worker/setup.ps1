<#
.SYNOPSIS
  Podplayer: set up the Cloudflare Worker CORS proxy (free plan is enough).

.DESCRIPTION
  1. checks Node.js, logs you in to Cloudflare (browser) if needed
  2. limits the proxy to your site's web pages (ALLOWED_ORIGINS in wrangler.toml)
  3. deploys the worker
  4. optionally stores Podcast Index API keys as encrypted secrets
  5. tests the proxy and writes its URL into ..\js\config.js
  If scripts are blocked: powershell -ExecutionPolicy Bypass -File .\worker\setup.ps1

.EXAMPLE
  .\worker\setup.ps1
  .\worker\setup.ps1 -Origin https://you.github.io -PodcastIndex -AllowLocalhost
#>
[CmdletBinding()]
param(
  [string]$Origin = '',      # site allowed to use the proxy (default: detected)
  [switch]$AllowLocalhost,   # also allow http://localhost:8000
  [switch]$PodcastIndex,     # ask for Podcast Index key + secret and store them
  [string]$Name = ''         # worker name (default: from wrangler.toml)
)
$ErrorActionPreference = 'Stop'
function Say($m)  { Write-Host "==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "!   $m" -ForegroundColor Yellow }
function Die($m)  { Write-Host "X   $m" -ForegroundColor Red; exit 1 }
function Edit-File($Path, $Pattern, $Replacement) {
  $text = [IO.File]::ReadAllText($Path)
  $new = [regex]::Replace($text, $Pattern, { param($m) $Replacement }, 'Multiline')  # literal replacement
  [IO.File]::WriteAllText($Path, $new)
}
function Wrangler { & npx --yes wrangler@4 @args }

Set-Location -Path $PSScriptRoot
if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { Die 'Node.js is needed: install it from https://nodejs.org (then open a new terminal).' }

# ---------- 1. Which site may use the proxy ----------
if (-not $Origin -and (Get-Command gh -ErrorAction SilentlyContinue)) {
  & gh auth status *> $null
  if ($LASTEXITCODE -eq 0) { $Origin = "https://$((& gh api user --jq .login).Trim()).github.io" }
}
if (-not $Origin) {
  $remote = & git -C .. remote get-url origin 2>$null
  if ($remote -match 'github\.com[:/]([^/]+)/') { $Origin = "https://$($Matches[1]).github.io" }
}
if (-not $Origin) { $Origin = Read-Host "Your site's address (e.g. https://you.github.io)" }
$Origin = ($Origin.ToLower() -replace '^(https?://[^/]+).*$', '$1')
if ($Origin -notmatch '^https?://[^/]+$') { Die "Not a valid origin: $Origin" }
$Origins = $Origin
if ($AllowLocalhost) { $Origins += ',http://localhost:8000' }
Edit-File 'wrangler.toml' '^ALLOWED_ORIGINS = .*$' "ALLOWED_ORIGINS = `"$Origins`""
if ($Name) { Edit-File 'wrangler.toml' '^name = .*$' "name = `"$Name`"" }
Ok "Proxy will accept requests from: $Origins"

# ---------- 2. Cloudflare login ----------
$who = (Wrangler whoami 2>&1) -join "`n"
if ($who -notmatch 'associated with|logged in with') {
  Say 'Logging in to Cloudflare (a browser window will open; create a free account if you have none)...'
  Wrangler login
}

# ---------- 3. Deploy ----------
Say 'Deploying the worker...'
$out = Wrangler deploy 2>&1 | Tee-Object -Variable deployLog
if ($LASTEXITCODE -ne 0) { Die 'Deploy failed (see above).' }
$m = [regex]::Match(($deployLog -join "`n"), 'https://[A-Za-z0-9.-]+\.workers\.dev')
$Url = if ($m.Success) { $m.Value } else { Warn "Couldn't read the worker address."; Read-Host 'Paste the worker URL (https://....workers.dev)' }
$Url = $Url.TrimEnd('/')
Ok "Worker deployed: $Url"

# ---------- 4. Podcast Index keys (optional) ----------
if ($PodcastIndex) {
  Write-Host "Get free keys at https://api.podcastindex.org (stored encrypted in Cloudflare, never in the app)."
  $key = Read-Host 'Podcast Index API key'
  $secure = Read-Host 'Podcast Index API secret' -AsSecureString
  $secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  $key | Wrangler secret put PI_KEY | Out-Null
  $secret | Wrangler secret put PI_SECRET | Out-Null
  Ok 'Podcast Index keys saved.'
}

# ---------- 5. Test and configure the app ----------
Say 'Testing the proxy (new workers can take a few seconds to appear)...'
$health = $null
for ($i = 0; $i -lt 10; $i++) {
  try { $health = Invoke-RestMethod -Uri "$Url/health" -Headers @{ Origin = $Origin } -TimeoutSec 10; if ($health.ok) { break } } catch { }
  Start-Sleep -Seconds 3
}
if ($health.ok) { Ok "Proxy responds (Podcast Index: $($health.podcastIndex))" } else { Warn "No answer from $Url/health yet; it may need a minute." }

$config = Join-Path $PSScriptRoot '..\js\config.js'
if (Test-Path $config) {
  Edit-File $config "proxyUrl: '[^']*'" "proxyUrl: '$Url/?url='"
  $what = 'proxy'
  if ($PodcastIndex -or $health.podcastIndex) {
    Edit-File $config "podcastIndexEndpoint: '[^']*'" "podcastIndexEndpoint: '$Url/search'"
    Edit-File $config "searchProvider: '[^']*'" "searchProvider: 'podcastindex'"
    $what = 'proxy and Podcast Index search'
  }
  Ok "Updated js/config.js ($what)."
}
Write-Host ''
Write-Host "Proxy URL for Settings -> CORS proxy:  $Url/?url="
Write-Host 'Redeploy the site (.\deploy.ps1) so the app uses it by default.'
