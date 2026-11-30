<#
.SYNOPSIS
  Podplayer: create the git repo, push it to GitHub, turn on GitHub Pages and wait
  until the site is live. Safe to run again: it then just publishes your changes.

.DESCRIPTION
  Needs: git and the GitHub CLI (winget install GitHub.cli). Optional: Node.js for -WithWorker.
  If scripts are blocked, run:  powershell -ExecutionPolicy Bypass -File .\deploy.ps1

.EXAMPLE
  .\deploy.ps1
  .\deploy.ps1 -WithWorker     # repo named after this folder
  .\deploy.ps1 -Name my-player
  .\deploy.ps1 -UserSite        # uses USERNAME.github.io
#>
[CmdletBinding()]
param(
  [string]$Name = '',            # repository name (default: this folder's name)
  [switch]$UserSite,             # use the USERNAME.github.io repository
  [switch]$Private,              # private repo (Pages on private repos needs a paid plan)
  [switch]$WithWorker,           # also deploy the Cloudflare CORS proxy and point the app at it
  [string]$Message = "Deploy Podplayer $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
)

$ErrorActionPreference = 'Stop'
function Say($m)  { Write-Host "==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "!   $m" -ForegroundColor Yellow }
function Die($m)  { Write-Host "X   $m" -ForegroundColor Red; exit 1 }
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Die "$cmd is not installed. $hint" } }
# Run a native command; returns $true on exit code 0. Output goes to the console.
function Run { param([string]$Exe, [Parameter(ValueFromRemainingArguments)][string[]]$Rest)
  & $Exe @Rest | Out-Host; return ($LASTEXITCODE -eq 0) }
# Run a native command quietly and return its output (or $null on failure).
function Capture { param([string]$Exe, [Parameter(ValueFromRemainingArguments)][string[]]$Rest)
  $out = & $Exe @Rest 2>$null; if ($LASTEXITCODE -eq 0) { return ($out -join "`n").Trim() } else { return $null } }
function Replace-InFile($Path, $Pattern, $Replacement) {
  $text = [IO.File]::ReadAllText($Path)
  [IO.File]::WriteAllText($Path, [regex]::Replace($text, $Pattern, $Replacement, 'Multiline'))
}

Set-Location -Path $PSScriptRoot
# Default repository name: the project folder's name, cleaned to GitHub's allowed characters.
if (-not $Name) {
  $Name = ([regex]::Replace((Split-Path -Leaf (Get-Location).Path), '[^A-Za-z0-9._-]+', '-')).Trim('-')
  if (-not $Name) { $Name = 'podplayer' }
}
if (-not (Test-Path index.html) -or -not (Test-Path sw.js)) { Die 'Run this script from the Podplayer folder (index.html not found).' }

# ---------- 1. Tools and login ----------
Need git 'Install it from https://git-scm.com/downloads'
Need gh  'Install the GitHub CLI: winget install GitHub.cli  (then open a new terminal)'

& gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  Say 'Logging in to GitHub (a browser window will open)...'
  if (-not (Run gh auth login --hostname github.com --git-protocol https --web)) { Die 'GitHub login failed.' }
}
& gh auth setup-git *> $null

$Owner = Capture gh api user --jq .login
if (-not $Owner) { Die 'Could not read your GitHub username.' }
if ($UserSite) { $Name = "$Owner.github.io" }
$Full = "$Owner/$Name"
$OriginUrl = "https://$Owner.github.io"
$Visibility = if ($Private) { 'private' } else { 'public' }
$Branch = 'main'
Ok "GitHub user: $Owner -> repository $Full"

# ---------- 2. Optional: Cloudflare Worker proxy ----------
if ($WithWorker) {
  Say 'Setting up the Cloudflare proxy (worker\setup.ps1)...'
  & (Get-Process -Id $PID).Path -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'worker\setup.ps1') -Origin $OriginUrl
  if ($LASTEXITCODE -ne 0) { Warn 'Proxy setup failed; continuing without it. Run worker\setup.ps1 later, then .\deploy.ps1 again.' }
}

# ---------- 3. Local git repository ----------
if (-not (Test-Path .nojekyll)) { New-Item -ItemType File .nojekyll | Out-Null }   # serve files as-is
if (-not (Test-Path .gitignore)) { Set-Content .gitignore ".DS_Store`nnode_modules/`nworker/.wrangler/`n*.log`n" }

if (-not (Test-Path .git)) {
  Say 'Creating local git repository...'
  & git init -q
  & git checkout -q -b $Branch 2>$null; if ($LASTEXITCODE -ne 0) { & git branch -M $Branch }
}
$cur = Capture git symbolic-ref --quiet --short HEAD   # works before the first commit too
if ($cur) { $Branch = $cur }

if (-not (Capture git config user.name))  { & git config user.name (Capture gh api user --jq '.name // .login') }
if (-not (Capture git config user.email)) { & git config user.email (Capture gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"') }

& git add -A
& git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Ok 'No changes to commit.' }
else {
  & git commit -q -m $Message
  if ($LASTEXITCODE -ne 0) { Die 'git commit failed.' }
  Ok "Committed: $Message"
}
if (-not (Capture git rev-parse HEAD)) { Die 'Nothing to publish (empty repository).' }

# ---------- 4. GitHub repository + push ----------
& gh repo view $Full *> $null
if ($LASTEXITCODE -eq 0) {
  Say "Repository $Full exists; pushing changes..."
  & git remote get-url origin *> $null
  if ($LASTEXITCODE -eq 0) { & git remote set-url origin "https://github.com/$Full.git" }
  else { & git remote add origin "https://github.com/$Full.git" }
  if (-not (Run git push -u origin $Branch)) { Die 'git push failed.' }
} else {
  Say "Creating $Visibility repository $Full and pushing..."
  & git remote remove origin *> $null
  if (-not (Run gh repo create $Full "--$Visibility" --source . --remote origin --push --description 'Podplayer: a private podcast and media player that runs in the browser')) {
    Die 'Creating the repository failed.'
  }
}
Ok "Code is on https://github.com/$Full"

# ---------- 5. GitHub Pages ----------
& gh api "repos/$Full/pages" *> $null
if ($LASTEXITCODE -eq 0) { Ok 'GitHub Pages already enabled.' }
else {
  Say "Enabling GitHub Pages (branch $Branch, folder /)..."
  & gh api -X POST "repos/$Full/pages" -f "source[branch]=$Branch" -f 'source[path]=/' *> $null
  if ($LASTEXITCODE -ne 0) {
    if ($Private) { Die 'Could not enable Pages. Pages for private repositories needs a paid GitHub plan; rerun without -Private.' }
    Die "Could not enable GitHub Pages. Enable it manually: Settings -> Pages -> Deploy from a branch -> $Branch / (root)."
  }
}

& gh api -X POST "repos/$Full/pages/builds" *> $null   # fresh build, also when nothing changed
Say 'Waiting for the site to build (usually under a minute)...'
$Status = 'unknown'
for ($i = 0; $i -lt 60; $i++) {
  $Status = Capture gh api "repos/$Full/pages/builds/latest" --jq .status
  if (-not $Status) { $Status = 'pending' }
  if ($Status -eq 'built') { break }
  if ($Status -eq 'errored') { Die "GitHub Pages build failed. See https://github.com/$Full/actions" }
  Start-Sleep -Seconds 5
}
$SiteUrl = Capture gh api "repos/$Full/pages" --jq .html_url
if (-not $SiteUrl) { $SiteUrl = "$OriginUrl/$Name/" }
if ($Status -eq 'built') { Ok "Deployed! Open $SiteUrl" } else { Warn "Still building (status: $Status). It should appear shortly at $SiteUrl" }
if (-not $WithWorker -and -not (Select-String -Path js/config.js -Pattern "proxyUrl: 'https" -Quiet)) {
  Write-Host '   Tip: many podcast feeds need the free CORS proxy. Run again with -WithWorker to set it up.'
}
