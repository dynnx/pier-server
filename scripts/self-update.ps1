<#
Updates Pier Server from its GitHub releases, on Windows. Run it from the Pier Server folder:

  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1                 newest version on your channel
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -Auto           for Task Scheduler: only when Pier says so
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -Channel beta   use this channel this time
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -Version 1.2.3  exactly this version (also to go back)
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -Rollback       put back the copy from before the last update
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -DryRun         say what would happen and change nothing
  powershell -ExecutionPolicy Bypass -File scripts\self-update.ps1 -Force          also run in a git checkout

The channel, "install by itself" and the Install button live in Pier, on the Pier Server page.
Your data, .env and docker-compose.override.yml are never touched. The folder from before is kept
next to this one as <folder>.previous, and the Docker image as harbor-server:previous.
#>
param(
  [switch]$Auto,
  [switch]$DryRun,
  [switch]$Force,
  [switch]$Rollback,
  [ValidateSet('', 'public', 'beta')][string]$Channel = '',
  [string]$Version = ''
)
$ErrorActionPreference = 'Stop'
$Repo = 'dynnx/pier-server'
$Service = 'harbor'
$Image = if ($env:HARBOR_IMAGE) { $env:HARBOR_IMAGE } else { 'harbor-server' }
$Keep = @('.env', 'data', 'node_modules', 'docker-compose.override.yml', '.git', '.update-lock', 'update.log', '.harbor-previous-version')
$TagPattern = '^v\d+\.\d+\.\d+(-beta\.\d+)?$'

$Dir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Prev = "$Dir.previous"
$Lock = Join-Path $Dir '.update-lock'
$Work = $null
$Locked = $false
Set-Location $Dir

if ($Version -and $Version -notmatch '^\d+\.\d+\.\d+(-beta\.\d+)?$') { Write-Host "`"$Version`" is not a version like 1.2.3 or 1.2.3-beta.4."; exit 2 }

if ($Auto -and -not $DryRun) {
  $log = Join-Path $Dir 'update.log'
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Get-Content $log -Tail 2000 | Set-Content "$log.tmp"; Move-Item -Force "$log.tmp" $log }
  Start-Transcript -Path $log -Append | Out-Null
}

function Say($text) { Write-Host $text }
function Stop-Update($text, $code = 1) {
  Say $text
  Finish
  exit $code
}
function Finish {
  if ($script:Work -and (Test-Path $script:Work)) { Remove-Item -Recurse -Force $script:Work -ErrorAction SilentlyContinue }
  if ($script:Locked) { Remove-Item -Force $Lock -ErrorAction SilentlyContinue; $script:Locked = $false }
  if ($Auto -and -not $DryRun) { Stop-Transcript -ErrorAction SilentlyContinue | Out-Null }
}

# Runs a program and gives back { Code, Lines }. Docker writes progress to stderr, which is not an error.
function Invoke-Program([string]$exe, [string[]]$arguments, [switch]$Show) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $lines = & $exe @arguments 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
  } catch {
    $lines = @("$_")
    $code = 1
  } finally {
    $ErrorActionPreference = $old
  }
  if ($Show) { $lines | ForEach-Object { Say $_ } }
  return [pscustomobject]@{ Code = $code; Lines = @($lines) }
}
function Run([string]$exe, [string[]]$arguments) {
  if ($DryRun) { Say "  would run: $exe $($arguments -join ' ')"; return $true }
  return (Invoke-Program $exe $arguments -Show).Code -eq 0
}
function Remove-Entry($path) { if ($DryRun) { Say "  would remove $path" } elseif (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force } }
function Copy-Entry($from, $to) { if ($DryRun) { Say "  would copy $from to $to" } else { Copy-Item -LiteralPath $from -Destination $to -Recurse -Force } }

function Get-PackageVersion($folder) {
  $text = Get-Content -Raw (Join-Path $folder 'package.json')
  if ($text -match '"version"\s*:\s*"([^"]+)"') { return $Matches[1] }
  return ''
}

if (-not (Test-Path 'package.json') -or -not (Test-Path 'src\update-cli.js')) { Stop-Update 'Run this from the Pier Server folder (scripts\self-update.ps1).' }
$Current = Get-PackageVersion $Dir

# The token can come from the environment or from .env, like Docker reads it. It is never printed.
$Token = $env:HARBOR_UPDATE_TOKEN
if (-not $Token -and (Test-Path '.env')) {
  $line = Get-Content '.env' | Where-Object { $_ -match '^HARBOR_UPDATE_TOKEN=' } | Select-Object -Last 1
  if ($line) { $Token = ($line -replace '^HARBOR_UPDATE_TOKEN=', '').Trim().Trim('"').Trim("'") }
}

$Docker = $false
if ($env:HARBOR_UPDATE_DOCKER -ne '0' -and (Test-Path 'docker-compose.yml') -and (Get-Command docker -ErrorAction SilentlyContinue)) {
  $Docker = (Invoke-Program 'docker' @('compose', 'version')).Code -eq 0
}

function Restore($failed) {
  if (-not (Test-Path $Prev)) { Stop-Update "There is no earlier copy to go back to ($Prev)." }
  $was = if (Test-Path "$Prev\.harbor-previous-version") { (Get-Content "$Prev\.harbor-previous-version" | Select-Object -First 1) } else { 'the earlier copy' }
  Say "Going back to $was."
  if ($failed) {
    # Files the failed release added that the old one did not have.
    foreach ($entry in Get-ChildItem -Force -LiteralPath $failed) {
      if ($Keep -contains $entry.Name) { continue }
      if (-not (Test-Path -LiteralPath (Join-Path $Prev $entry.Name))) { Remove-Entry (Join-Path $Dir $entry.Name) }
    }
  }
  foreach ($entry in Get-ChildItem -Force -LiteralPath $Prev) {
    if ($Keep -contains $entry.Name) { continue }
    Remove-Entry (Join-Path $Dir $entry.Name)
    Copy-Entry $entry.FullName (Join-Path $Dir $entry.Name)
  }
  if ($Docker) {
    if ((Invoke-Program 'docker' @('image', 'inspect', "${Image}:previous")).Code -eq 0) {
      Run 'docker' @('tag', "${Image}:previous", "${Image}:latest") | Out-Null
      Run 'docker' @('compose', 'up', '-d', '--no-build') | Out-Null
    } else {
      Run 'docker' @('compose', 'up', '-d', '--build') | Out-Null
    }
  } else {
    Say 'Start Pier Server again (start.cmd).'
  }
}

function Lock-Update {
  if ($DryRun) { return }
  if ((Test-Path $Lock) -and (Get-Item $Lock).LastWriteTime -lt (Get-Date).AddHours(-1)) { Remove-Item -Force $Lock }
  try { New-Item -ItemType Directory -Path $Lock -ErrorAction Stop | Out-Null } catch { Stop-Update "Another update is running. If not, delete $Lock." }
  $script:Locked = $true
}

try {
  if ($Rollback) {
    Lock-Update
    Restore $null
    Finish
    exit 0
  }

  # Ask Pier what to install: inside the container with Docker, so it sees the saved channel.
  $ask = @('src/update-cli.js', 'status')
  if ($Channel) { $ask += @('--channel', $Channel) }
  if ($Version) { $ask += @('--version', $Version) }
  if ($Docker -and ((Invoke-Program 'docker' @('compose', 'ps', '-q', $Service)).Lines -join '').Trim()) {
    $answer = Invoke-Program 'docker' (@('compose', 'exec', '-T', $Service, 'node') + $ask)
  } elseif ($Docker) {
    $answer = Invoke-Program 'docker' (@('compose', 'run', '--rm', '--no-deps', '-T', $Service, 'node') + $ask)
  } elseif (Get-Command node -ErrorAction SilentlyContinue) {
    $env:HARBOR_UPDATE_TOKEN = $Token
    $answer = Invoke-Program 'node' $ask
  } else {
    Stop-Update "Neither Docker nor Node.js was found, so Pier can't be asked about updates."
  }
  $fields = @{}
  foreach ($line in $answer.Lines) { if ($line -match '^HARBOR_([A-Z]+)=(.*)$') { $fields[$Matches[1]] = $Matches[2] } }
  if ($fields['ERROR']) { Stop-Update "No update: $($fields['ERROR'])" }
  if (-not $fields['CURRENT']) { Stop-Update "Pier did not answer: $($answer.Lines -join ' ')" }
  $Tag = $fields['TAG']
  $Latest = $fields['LATEST']
  $go = if ($Auto) { $fields['INSTALL'] } else { $fields['AVAILABLE'] }
  if ($go -ne '1') {
    if ($fields['AVAILABLE'] -eq '1') { Say "$Latest is out ($($fields['CHANNEL'])), but installing by itself is off. Press Install on the Pier Server page, or run this without -Auto." }
    else { Say "Pier Server $Current is up to date ($($fields['CHANNEL']))." }
    Finish
    exit 0
  }
  if ($Tag -notmatch $TagPattern) { Stop-Update "Pier named a release that does not look right: $Tag" }
  if ((Test-Path '.git') -and -not $Force) { Stop-Update 'This folder is a git checkout. Use git pull instead, or add -Force to overwrite it.' }

  Say "Updating Pier Server $Current to $Latest."
  Lock-Update
  if (-not (Get-Command tar -ErrorAction SilentlyContinue)) { Stop-Update 'tar.exe is missing (it comes with Windows 10 and newer).' }
  $script:Work = Join-Path ([IO.Path]::GetTempPath()) ("harbor-update-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path (Join-Path $Work 'new') | Out-Null
  $url = "https://api.github.com/repos/$Repo/tarball/$Tag"
  if ($DryRun) {
    $with = if ($Token) { ' (with HARBOR_UPDATE_TOKEN)' } else { '' }
    Say "  would download $url$with"
    $New = Join-Path $Work 'new\release'
  } else {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $headers = @{ 'Accept' = 'application/vnd.github+json'; 'User-Agent' = 'Harbor' }
    if ($Token) { $headers['Authorization'] = "Bearer $Token" }
    $file = Join-Path $Work 'release.tar.gz'
    try {
      Invoke-WebRequest -Uri $url -Headers $headers -OutFile $file -UseBasicParsing -TimeoutSec 600
    } catch {
      $hint = if (-not $Token) { ' While the repository is private, set HARBOR_UPDATE_TOKEN in .env.' } else { '' }
      Stop-Update "The download failed.$hint"
    }
    if ((Invoke-Program 'tar' @('-xzf', $file, '-C', (Join-Path $Work 'new'))).Code -ne 0) { Stop-Update 'The download is damaged.' }
    $New = (Get-ChildItem -Directory (Join-Path $Work 'new') | Select-Object -First 1).FullName
    if (-not $New -or -not (Test-Path (Join-Path $New 'package.json')) -or -not (Test-Path (Join-Path $New 'src'))) { Stop-Update 'The download is not Pier Server.' }
    $got = Get-PackageVersion $New
    if ($got -ne $Latest) { Stop-Update "The download is version $got, not $Latest. Nothing was changed." }
  }

  Say "Keeping a copy of $Current in $Prev."
  Remove-Entry $Prev
  if ($DryRun) { Say '  would copy this folder (without data and node_modules) into it' }
  else {
    New-Item -ItemType Directory -Path $Prev | Out-Null
    foreach ($entry in Get-ChildItem -Force -LiteralPath $Dir) {
      if (@('node_modules', 'data', '.update-lock', 'update.log') -contains $entry.Name) { continue }
      Copy-Item -LiteralPath $entry.FullName -Destination (Join-Path $Prev $entry.Name) -Recurse -Force
    }
    Set-Content -Path (Join-Path $Prev '.harbor-previous-version') -Value $Current
  }
  if ($Docker -and (Invoke-Program 'docker' @('image', 'inspect', "${Image}:latest")).Code -eq 0) {
    Run 'docker' @('tag', "${Image}:latest", "${Image}:previous") | Out-Null
  }

  Say "Copying $Latest in."
  if (-not $DryRun) {
    foreach ($entry in Get-ChildItem -Force -LiteralPath $New) {
      if ($Keep -contains $entry.Name) { continue }
      $target = Join-Path $Dir $entry.Name
      if ($entry.Name -eq 'docker-compose.yml' -and (Test-Path $target) -and ((Get-FileHash $target).Hash -ne (Get-FileHash $entry.FullName).Hash)) {
        Copy-Item -Force $target "$target.before-update"
        Say 'docker-compose.yml changed. Yours is kept as docker-compose.yml.before-update; put your own changes in docker-compose.override.yml or .env.'
      }
      if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
      Copy-Item -LiteralPath $entry.FullName -Destination $target -Recurse -Force
    }
  }

  if ($Docker) {
    Say 'Building and starting it.'
    if (-not (Run 'docker' @('compose', 'up', '-d', '--build'))) {
      Say 'The build failed.'
      Restore $New
      Stop-Update 'Pier Server was put back.'
    }
    if ($DryRun) { Finish; exit 0 }
    # Wait until the container says it is healthy (its check runs every 30 seconds).
    $state = 'starting'
    for ($i = 0; $i -lt 60; $i++) {
      $cid = ((Invoke-Program 'docker' @('compose', 'ps', '-q', $Service)).Lines -join '').Trim()
      $probe = if ($cid) { Invoke-Program 'docker' @('inspect', '-f', '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}', $cid) } else { $null }
      $state = if ($probe -and $probe.Code -eq 0) { ($probe.Lines -join '').Trim() } else { 'gone' }
      if (@('healthy', 'unhealthy', 'exited', 'dead', 'gone') -contains $state) { break }
      Start-Sleep -Seconds 3
    }
    if ($state -ne 'healthy') {
      Say "$Latest did not start ($state)."
      Restore $New
      Stop-Update 'Pier Server was put back.'
    }
  } else {
    Run 'npm' @('ci', '--omit=dev', '--omit=optional', '--ignore-scripts', '--no-fund', '--no-audit') | Out-Null
    Say "Stop Pier Server and start it again (start.cmd) to use $Latest."
  }
  Say "Pier Server is now $Latest."
  Finish
  exit 0
} catch {
  Stop-Update "The update stopped: $($_.Exception.Message)"
}
