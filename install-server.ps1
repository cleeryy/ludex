# Ludex server installer for Windows (per-user, checksum-verified) -- no admin,
# no NSSM, no service account: a scheduled task starts the server at logon.
#
# One-liner:
#   irm https://github.com/cleeryy/ludex/releases/latest/download/install-server.ps1 | iex
#
# Flags mirror install-server.sh: -Version, -Prefix, -Bind, -Port, -DataDir,
# -GamesDir, -MediaDir, -PublicUrl, -Config, -Service/-NoService, -Yes,
# -Status, -Upgrade, -Uninstall, -PrintConfig, -Help.
#
# Verification: SHA-256 against the release SHA256SUMS, and the minisign
# signature over that list when minisign.exe is on PATH (same updater key as
# the desktop, pinned below). A mismatch aborts before anything is written.
# Windows server zips come from the release workflow
# (`ludex-server-<tag>-x86_64-pc-windows-msvc.zip`, covered by SHA256SUMS);
# older tags predate it and stop with a clear message instead of installing
# nothing.
#
#Requires -Version 5.1
[CmdletBinding()]
param(
  [string]$Version = 'latest',
  [string]$Prefix,
  [string]$Bind = '0.0.0.0',
  [int]$Port = 8080,
  [string]$DataDir,
  [string]$GamesDir,
  [string]$MediaDir,
  [string]$PublicUrl,
  [string]$Config,
  [switch]$Service,
  [switch]$NoService,
  [switch]$Yes,
  [switch]$Status,
  [switch]$Upgrade,
  [switch]$Uninstall,
  [switch]$PrintConfig,
  [switch]$Help,
  # Release asset root: an https URL or a local directory (fixtures, mirrors).
  [string]$BaseUri
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$script:RunFromFile = -not [string]::IsNullOrEmpty($PSCommandPath)
$script:Repo = 'cleeryy/ludex'
$script:ReleaseRoot = 'https://github.com/cleeryy/ludex/releases'
$script:TaskName = 'Ludex Server'
$script:MinisignPublicKey = 'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDY3REYxRjdENkY4NDI1RDgKUldUWUpZUnZmUi9mWjdndnFKc3dvVkJSak9HeWdIYlJDZ0NreVVFRjVwUUZMWXBpRW53RHRoc0MK'
$script:MinisignKeyId = '67DF1F7D6F8425D8'
$script:TempDir = $null
# $PSBoundParameters inside a function describes that function, so the script's
# own bound flags are captured once here.
$script:Given = @{
  Prefix    = $PSBoundParameters.ContainsKey('Prefix')
  Bind      = $PSBoundParameters.ContainsKey('Bind')
  Port      = $PSBoundParameters.ContainsKey('Port')
  DataDir   = $PSBoundParameters.ContainsKey('DataDir')
  GamesDir  = $PSBoundParameters.ContainsKey('GamesDir')
  MediaDir  = $PSBoundParameters.ContainsKey('MediaDir')
  PublicUrl = $PSBoundParameters.ContainsKey('PublicUrl')
  Config    = $PSBoundParameters.ContainsKey('Config')
  Service   = $PSBoundParameters.ContainsKey('Service')
  NoService = $PSBoundParameters.ContainsKey('NoService')
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
}

# ---------------------------------------------------------------------------
# Messages and exits
# ---------------------------------------------------------------------------

function Write-Step {
  param([string]$Message)
  Write-Host "ludex: $Message"
}

function Stop-WithCode {
  param([int]$Code, [string]$Message)
  Write-Host ''
  Write-Host "FAILED: $Message" -ForegroundColor Red
  if ($script:RunFromFile) { exit $Code }
  throw "FAILED: $Message"
}

function Stop-Usage {
  param([string]$Message)
  Write-Host (Get-Usage)
  Stop-WithCode -Code 2 -Message $Message
}

function Get-Usage {
  return @'
Ludex server installer (Windows)

usage: install-server.ps1 [options]

  -Version <x.y.z>    install an exact release (default: latest)
  -Prefix <dir>       install root (default: %LOCALAPPDATA%\Ludex Server)
  -Bind <address>     listen address, optionally host:port (default: 0.0.0.0)
  -Port <n>           listen port (default: 8080)
  -DataDir <dir>      database and JWT secret (default: <Prefix>\data)
  -GamesDir <dir>     library volume (default: <Prefix>\games)
  -MediaDir <dir>     artwork cache (default: <Prefix>\media)
  -PublicUrl <url>    advertised base URL behind a proxy (http/https)
  -Config <file>      read LUDEX_* values from this env file; flags win
  -Service            register the per-user logon task (default)
  -NoService          install the binaries only
  -Yes                never prompt
  -Status             print what is installed and exit
  -Upgrade            reinstall the latest (or -Version), keeping data + task
  -Uninstall          remove the binaries, task and record; keep your data
  -PrintConfig        print the resolved configuration (secrets masked)
  -Help               print this text

The first admin account is created in the web UI at /setup, only while no users
exist. No admin rights are needed and no password is accepted on the command
line.
'@
}

# ---------------------------------------------------------------------------
# Resources
# ---------------------------------------------------------------------------

function Join-ResourceUri {
  param([string]$Root, [string]$Name)
  if ($Root -match '^(?i)https?://') { return ($Root.TrimEnd('/') + '/' + $Name) }
  return (Join-Path $Root $Name)
}

function Resolve-LocalBaseUri {
  param([string]$Root)
  if ($Root -match '^file:(//)?') { return ([uri]$Root).LocalPath }
  return $Root
}

function Get-ResourceText {
  param([string]$Uri)
  if ($Uri -match '^(?i)https?://') {
    $params = @{ Uri = $Uri; UserAgent = 'ludex-install'; ErrorAction = 'Stop' }
    if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('UseBasicParsing')) {
      $params['UseBasicParsing'] = $true
    }
    $response = Invoke-WebRequest @params
    if ($null -ne $response.Content -and $response.Content -isnot [byte[]]) { return [string]$response.Content }
    return [Text.Encoding]::UTF8.GetString($response.Content)
  }
  if (-not (Test-Path -LiteralPath $Uri)) { throw "Resource not found: $Uri" }
  return (Get-Content -LiteralPath $Uri -Raw)
}

function Get-ResourceTextOrNull {
  param([string]$Uri)
  try { return (Get-ResourceText -Uri $Uri) } catch { return $null }
}

function Get-ResourceJsonOrNull {
  param([string]$Uri)
  $text = Get-ResourceTextOrNull -Uri $Uri
  if ([string]::IsNullOrWhiteSpace($text)) { return $null }
  try { return ($text | ConvertFrom-Json) } catch { return $null }
}

function Save-Resource {
  param([string]$Uri, [string]$Path)
  if ($Uri -match '^(?i)https?://') {
    if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Force }
    $params = @{ Uri = $Uri; OutFile = $Path; UserAgent = 'ludex-install'; ErrorAction = 'Stop' }
    if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('UseBasicParsing')) {
      $params['UseBasicParsing'] = $true
    }
    Invoke-WebRequest @params
    return
  }
  if (-not (Test-Path -LiteralPath $Uri)) { throw "Resource not found: $Uri" }
  Copy-Item -LiteralPath $Uri -Destination $Path -Force
}

# ---------------------------------------------------------------------------
# Values: env file, flags, validation
# ---------------------------------------------------------------------------

function Read-EnvFile {
  param([string]$Path)
  $map = @{}
  if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) { return $map }
  foreach ($line in (Get-Content -LiteralPath $Path)) {
    $entry = $line.Trim()
    if (-not $entry -or $entry.StartsWith('#')) { continue }
    $index = $entry.IndexOf('=')
    if ($index -lt 1) { continue }
    $key = $entry.Substring(0, $index).Trim()
    $value = $entry.Substring($index + 1).Trim()
    if ($value.Length -ge 2) {
      $first = $value.Substring(0, 1)
      $last = $value.Substring($value.Length - 1, 1)
      if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
        $value = $value.Substring(1, $value.Length - 2)
      }
    }
    $map[$key] = $value
  }
  return $map
}

function Split-BindValue {
  param([string]$Value)
  $hostPart = $Value.Trim()
  $portPart = $null
  if ($hostPart -match '^\[(.+)\]:(\d+)$') {
    $hostPart = $Matches[1]
    $portPart = $Matches[2]
  } elseif ($hostPart -match '^([^:]+):(\d+)$') {
    $hostPart = $Matches[1]
    $portPart = $Matches[2]
  }
  return [pscustomobject]@{ Host = $hostPart; Port = $portPart }
}

function Get-DefaultPrefix {
  $base = $env:LOCALAPPDATA
  if ([string]::IsNullOrWhiteSpace($base)) { $base = Join-Path $HOME 'AppData\Local' }
  return (Join-Path $base 'Ludex Server')
}

function Resolve-Configuration {
  $root = if ($Prefix) { $Prefix } else { Get-DefaultPrefix }
  $map = @{}

  $installedEnv = Join-Path $root 'ludex.env'
  $installed = Read-EnvFile -Path $installedEnv
  foreach ($key in $installed.Keys) { $map[$key] = $installed[$key] }

  if ($Config) {
    if (-not (Test-Path -LiteralPath $Config)) { Stop-Usage "config file not found: $Config" }
    $overlay = Read-EnvFile -Path $Config
    foreach ($key in $overlay.Keys) { $map[$key] = $overlay[$key] }
  }

  $resolvedBind = $Bind
  if ($map.ContainsKey('LUDEX_BIND') -and -not $script:Given.Bind) { $resolvedBind = $map['LUDEX_BIND'] }
  $parts = Split-BindValue -Value $resolvedBind
  if ($parts.Host -match '^\[(.+)\]$') { $parts.Host = $Matches[1] }

  $resolvedPort = $Port
  if (-not $script:Given.Port) {
    if ($parts.Port) { $resolvedPort = [int]$parts.Port }
    elseif ($map.ContainsKey('LUDEX_BIND')) {
      $fromMap = Split-BindValue -Value $map['LUDEX_BIND']
      if ($fromMap.Port) { $resolvedPort = [int]$fromMap.Port }
    }
  }

  $resolvedData = $DataDir
  if (-not $resolvedData -and $map.ContainsKey('LUDEX_DATA_DIR')) { $resolvedData = $map['LUDEX_DATA_DIR'] }
  if (-not $resolvedData) { $resolvedData = Join-Path $root 'data' }

  $resolvedGames = $GamesDir
  if (-not $resolvedGames -and $map.ContainsKey('LUDEX_GAMES_DIR')) { $resolvedGames = $map['LUDEX_GAMES_DIR'] }
  if (-not $resolvedGames) { $resolvedGames = Join-Path $root 'games' }

  $resolvedMedia = $MediaDir
  if (-not $resolvedMedia -and $map.ContainsKey('LUDEX_MEDIA_DIR')) { $resolvedMedia = $map['LUDEX_MEDIA_DIR'] }
  if (-not $resolvedMedia) { $resolvedMedia = Join-Path $root 'media' }

  $resolvedPublic = $PublicUrl
  if (-not $script:Given.PublicUrl -and $map.ContainsKey('LUDEX_PUBLIC_URL')) {
    $resolvedPublic = $map['LUDEX_PUBLIC_URL']
  }
  if ($resolvedPublic) { $resolvedPublic = $resolvedPublic.Trim().TrimEnd('/') }

  $installService = $true
  if ($NoService) { $installService = $false }
  elseif (-not $Service -and $map.ContainsKey('LUDEX_INSTALL_SERVICE')) {
    $installService = ($map['LUDEX_INSTALL_SERVICE'] -match '^(?i)(1|true|yes|on)$')
  }

  return [pscustomobject]@{
    Root       = $root
    EnvFile    = Join-Path $root 'ludex.env'
    BinDir     = Join-Path $root 'bin'
    DataDir    = $resolvedData
    GamesDir   = $resolvedGames
    MediaDir   = $resolvedMedia
    Host       = $parts.Host
    Port       = $resolvedPort
    PublicUrl  = $resolvedPublic
    Service    = $installService
  }
}

function Assert-Configuration {
  param($ConfigValues)
  if (-not [IO.Path]::IsPathRooted($ConfigValues.Root)) { Stop-Usage '-Prefix must be an absolute path.' }
  if (-not $ConfigValues.Host) { Stop-Usage '-Bind cannot be empty.' }
  if ($ConfigValues.Host -notmatch '^[A-Za-z0-9._\[\]:-]+$') { Stop-Usage "-Bind is not an address: $($ConfigValues.Host)" }
  if ($ConfigValues.Port -lt 1 -or $ConfigValues.Port -gt 65535) {
    Stop-Usage '-Port must be a number between 1 and 65535.'
  }
  foreach ($pair in @(
      @('DataDir', $ConfigValues.DataDir),
      @('GamesDir', $ConfigValues.GamesDir),
      @('MediaDir', $ConfigValues.MediaDir))) {
    if (-not [IO.Path]::IsPathRooted($pair[1])) { Stop-Usage "-$($pair[0]) must be an absolute path." }
    if ($pair[1] -match '["'']') { Stop-Usage "-$($pair[0]) cannot contain quotes." }
  }
  if ($ConfigValues.PublicUrl -and $ConfigValues.PublicUrl -notmatch '^(?i)https?://') {
    Stop-Usage '-PublicUrl must start with http:// or https://.'
  }
}

function Get-BindAddress {
  param($ConfigValues)
  if ($ConfigValues.Host -match ':') { return "[$($ConfigValues.Host)]:$($ConfigValues.Port)" }
  return "$($ConfigValues.Host):$($ConfigValues.Port)"
}

function Get-DisplayUrl {
  param($ConfigValues)
  if ($ConfigValues.PublicUrl) { return $ConfigValues.PublicUrl }
  if ($ConfigValues.Host -eq '0.0.0.0' -or $ConfigValues.Host -eq '::') {
    $hostName = if ($env:COMPUTERNAME) { $env:COMPUTERNAME } else { 'localhost' }
    return "http://${hostName}:$($ConfigValues.Port)"
  }
  if ($ConfigValues.Host -match ':') { return "http://[$($ConfigValues.Host)]:$($ConfigValues.Port)" }
  return "http://$($ConfigValues.Host):$($ConfigValues.Port)"
}

function Show-Configuration {
  param($ConfigValues)
  Write-Host "ludex-server configuration (mode: user)"
  Write-Host "  bind:        $(Get-BindAddress -ConfigValues $ConfigValues)"
  Write-Host "  url:         $(Get-DisplayUrl -ConfigValues $ConfigValues)"
  Write-Host "  public url:  $(if ($ConfigValues.PublicUrl) { $ConfigValues.PublicUrl } else { 'none' })"
  Write-Host "  data:        $($ConfigValues.DataDir)"
  Write-Host "  games:       $($ConfigValues.GamesDir)"
  Write-Host "  media:       $($ConfigValues.MediaDir)"
  Write-Host "  prefix:      $($ConfigValues.Root)"
  Write-Host "  env file:    $($ConfigValues.EnvFile)"
  Write-Host "  service:     $(if ($ConfigValues.Service) { "yes (task '$script:TaskName')" } else { 'no' })"
  if (Test-Path -LiteralPath $ConfigValues.EnvFile) {
    $map = Read-EnvFile -Path $ConfigValues.EnvFile
    $hidden = @($map.Keys | Where-Object { $_ -match 'SECRET|PASSWORD|TOKEN|_KEY$' })
    if ($hidden.Count -gt 0) { Write-Host "  secrets:     masked ($($hidden -join ' '))" }
  }
}

function Set-EnvValue {
  param([string]$Path, [string]$Key, [string]$Value)
  $lines = @()
  if (Test-Path -LiteralPath $Path) { $lines = @(Get-Content -LiteralPath $Path) }
  $found = $false
  $updated = foreach ($line in $lines) {
    if ($line -match ('^' + [regex]::Escape($Key) + '=')) {
      $found = $true
      "$Key=$Value"
    } else {
      $line
    }
  }
  if (-not $found) { $updated = @($updated) + "$Key=$Value" }
  [IO.File]::WriteAllLines($Path, [string[]]$updated, (New-Object Text.UTF8Encoding($false)))
}

function New-Secret {
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [Convert]::ToBase64String($bytes)
}

function Write-EnvFile {
  param($ConfigValues)
  $dir = Split-Path -Parent $ConfigValues.EnvFile
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  if (-not (Test-Path -LiteralPath $ConfigValues.EnvFile)) {
    $header = @(
      '# Written by install-server.ps1; restart the Ludex Server task after editing.',
      "LUDEX_BIND=$(Get-BindAddress -ConfigValues $ConfigValues)",
      "LUDEX_DATA_DIR=$($ConfigValues.DataDir)",
      "LUDEX_GAMES_DIR=$($ConfigValues.GamesDir)",
      "LUDEX_MEDIA_DIR=$($ConfigValues.MediaDir)",
      'LUDEX_SERVER_NAME=Ludex',
      "LUDEX_JWT_SECRET=$(New-Secret)"
    )
    if ($ConfigValues.PublicUrl) { $header += "LUDEX_PUBLIC_URL=$($ConfigValues.PublicUrl)" }
    [IO.File]::WriteAllLines($ConfigValues.EnvFile, [string[]]$header, (New-Object Text.UTF8Encoding($false)))
    Write-Step "wrote $($ConfigValues.EnvFile)"
  } else {
    $map = Read-EnvFile -Path $ConfigValues.EnvFile
    if (-not $map.ContainsKey('LUDEX_JWT_SECRET') -or -not $map['LUDEX_JWT_SECRET']) {
      Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_JWT_SECRET' -Value (New-Secret)
    }
    Write-Step "updating $($ConfigValues.EnvFile)"
  }
  Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_BIND' -Value (Get-BindAddress -ConfigValues $ConfigValues)
  Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_DATA_DIR' -Value $ConfigValues.DataDir
  Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_GAMES_DIR' -Value $ConfigValues.GamesDir
  Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_MEDIA_DIR' -Value $ConfigValues.MediaDir
  if ($ConfigValues.PublicUrl) {
    Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_PUBLIC_URL' -Value $ConfigValues.PublicUrl
  }
  Set-EnvValue -Path $ConfigValues.EnvFile -Key 'LUDEX_INSTALL_SERVICE' -Value $(if ($ConfigValues.Service) { '1' } else { '0' })
}

function Write-Launcher {
  param([string]$Root)
  $launcher = Join-Path $Root 'run-server.ps1'
  $body = @'
# Generated by install-server.ps1: starts the server with ludex.env.
$root = Split-Path -Parent $PSCommandPath
$envFile = Join-Path $root 'ludex.env'
if (Test-Path -LiteralPath $envFile) {
  foreach ($line in Get-Content -LiteralPath $envFile) {
    $entry = $line.Trim()
    if (-not $entry -or $entry.StartsWith('#')) { continue }
    $index = $entry.IndexOf('=')
    if ($index -lt 1) { continue }
    $key = $entry.Substring(0, $index).Trim()
    $value = $entry.Substring($index + 1).Trim()
    if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    [Environment]::SetEnvironmentVariable($key, $value, 'Process')
  }
}
& (Join-Path $root 'bin\ludex-server.exe')
'@
  [IO.File]::WriteAllText($launcher, $body, (New-Object Text.UTF8Encoding($false)))
  Write-Step "wrote $launcher"
  return $launcher
}

# ---------------------------------------------------------------------------
# Scheduled task (per-user, no admin, no NSSM)
# ---------------------------------------------------------------------------

function Test-TaskPresent {
  try { return ($null -ne (Get-ScheduledTask -TaskName $script:TaskName -ErrorAction Stop)) } catch { return $false }
}

function Stop-ServerTask {
  if (-not (Test-TaskPresent)) { return }
  try { Stop-ScheduledTask -TaskName $script:TaskName -ErrorAction SilentlyContinue } catch { }
}

function Register-ServerTask {
  param([string]$Root, [string]$Launcher)
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f $Launcher) `
    -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $script:TaskName -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $script:TaskName -ErrorAction SilentlyContinue
  Write-Step "registered the logon task '$script:TaskName'"
}

function Remove-ServerTask {
  if (-not (Test-TaskPresent)) { return }
  Stop-ScheduledTask -TaskName $script:TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $script:TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Step "removed the logon task '$script:TaskName'"
}

# ---------------------------------------------------------------------------
# Release resolution and verification
# ---------------------------------------------------------------------------

function Format-Tag {
  param([string]$Value)
  $tag = $Value.Trim()
  if ($tag -match '^(?i)v\d') { return $tag }
  if ($tag -match '^\d+\.\d+') { return "v$tag" }
  return $tag
}

function Get-ReleaseTag {
  if ($Version -and $Version -ne 'latest') { return (Format-Tag -Value $Version) }
  $meta = Get-ResourceJsonOrNull -Uri "$script:ReleaseRoot/latest/download/latest.json"
  if ($meta -and $meta.version) { return "v$($meta.version)" }
  $release = Get-ResourceJsonOrNull -Uri "https://api.github.com/repos/$script:Repo/releases/latest"
  if ($release -and $release.tag_name) { return [string]$release.tag_name }
  Stop-WithCode -Code 1 -Message 'Could not resolve the latest release; pass -Version <tag>.'
}

function Get-Checksums {
  param([string]$Base)
  $text = Get-ResourceTextOrNull -Uri (Join-ResourceUri -Root $Base -Name 'SHA256SUMS')
  if ([string]::IsNullOrWhiteSpace($text)) { Stop-WithCode -Code 1 -Message "No SHA256SUMS next to $Base." }
  $map = @{}
  foreach ($line in ($text -split "`r?`n")) {
    if ($line -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
      $map[$Matches[2].Trim()] = $Matches[1].ToLowerInvariant()
    }
  }
  return [pscustomobject]@{ Text = $text; Map = $map }
}

function Get-ServerAsset {
  param($Checksums, [string]$Tag)
  $names = @($Checksums.Map.Keys | Where-Object { $_ -match '(?i)^ludex-server-.+-x86_64-pc-windows-msvc\.zip$' })
  if ($names.Count -eq 0) {
    Stop-WithCode -Code 1 -Message @"
No Windows server zip in SHA256SUMS. This release does not publish one (older
tags predate the Windows build; the desktop installers are separate). Use a
newer release, run the server in Docker, or build from source (docs/DEPLOY.md).
"@
  }
  $preferred = @($names | Where-Object { $_ -match [regex]::Escape($Tag) })
  $name = if ($preferred.Count -gt 0) { $preferred[0] } else { $names[0] }
  return [pscustomobject]@{ Name = $name; Sha256 = $Checksums.Map[$name] }
}

function Assert-Signature {
  param([string]$ChecksumsPath, [string]$SignatureText)
  $minisign = Get-Command -Name 'minisign.exe' -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $minisign) {
    Write-Host 'ludex: minisign.exe is not on PATH: only the SHA-256 is checked, not the publisher signature.' -ForegroundColor Yellow
    return
  }
  if ([string]::IsNullOrWhiteSpace($SignatureText)) {
    Stop-WithCode -Code 1 -Message 'minisign.exe is installed but SHA256SUMS.sig is missing; refusing.'
  }
  $signaturePath = Join-Path $script:TempDir 'SHA256SUMS.minisig'
  $publicKeyPath = Join-Path $script:TempDir 'ludex.pub'
  try {
    $bytes = [Convert]::FromBase64String(($SignatureText -replace '\s', ''))
  } catch {
    Stop-WithCode -Code 1 -Message 'SHA256SUMS.sig is not valid base64.'
  }
  [IO.File]::WriteAllBytes($signaturePath, $bytes)
  [IO.File]::WriteAllBytes($publicKeyPath, [Convert]::FromBase64String($script:MinisignPublicKey))
  $output = & $minisign.Source -V -m $ChecksumsPath -p $publicKeyPath -x $signaturePath 2>&1
  if ($LASTEXITCODE -ne 0) {
    Stop-WithCode -Code 1 -Message "minisign rejected SHA256SUMS (exit $LASTEXITCODE): $($output -join ' ')"
  }
  Write-Step "signature verified (SHA256SUMS, key $script:MinisignKeyId)"
}

function Assert-Checksum {
  param([string]$Path, [string]$Name, [string]$Expected)
  $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $Expected.ToLowerInvariant()) {
    Stop-WithCode -Code 1 -Message "checksum mismatch for $Name (expected $Expected, got $actual). Nothing was installed."
  }
  Write-Step "sha256 verified ($Name)"
}

# ---------------------------------------------------------------------------
# Record, status, uninstall
# ---------------------------------------------------------------------------

function Get-RecordPath {
  param([string]$Root)
  return (Join-Path $Root 'install.json')
}

function Write-Record {
  param($ConfigValues, [string]$InstalledVersion, [string[]]$Files)
  $record = [ordered]@{
    version     = $InstalledVersion
    mode        = 'user'
    prefix      = $ConfigValues.Root
    env         = $ConfigValues.EnvFile
    bind        = $ConfigValues.Host
    port        = "$($ConfigValues.Port)"
    data        = $ConfigValues.DataDir
    games       = $ConfigValues.GamesDir
    media       = $ConfigValues.MediaDir
    publicUrl   = $ConfigValues.PublicUrl
    service     = [bool]$ConfigValues.Service
    installedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    files       = $Files
  }
  $path = Get-RecordPath -Root $ConfigValues.Root
  if (-not (Test-Path -LiteralPath $ConfigValues.Root)) { New-Item -ItemType Directory -Path $ConfigValues.Root -Force | Out-Null }
  [IO.File]::WriteAllText($path, ($record | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
  Write-Step "recorded $path"
}

function Read-Record {
  param([string]$Root)
  $path = Get-RecordPath -Root $Root
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  try { return (Get-Content -LiteralPath $path -Raw | ConvertFrom-Json) } catch { return $null }
}

function Show-Status {
  param([string]$Root)
  $record = Read-Record -Root $Root
  if (-not $record) {
    Write-Host "ludex-server is not installed (no record at $(Get-RecordPath -Root $Root))"
    if ($script:RunFromFile) { exit 1 }
    return
  }
  $state = 'not registered'
  if (Test-TaskPresent) {
    try { $state = (Get-ScheduledTask -TaskName $script:TaskName).State } catch { $state = 'unknown' }
  }
  Write-Host "ludex-server $($record.version) installed (mode: user)"
  Write-Host "  binary:      $(Join-Path $Root 'bin\ludex-server.exe')"
  $recordBind = if ($record.bind -match ':') { "[$($record.bind)]:$($record.port)" } else { "$($record.bind):$($record.port)" }
  Write-Host "  bind:        $recordBind"
  Write-Host "  url:         http://localhost:$($record.port)"
  Write-Host "  public url:  $(if ($record.publicUrl) { $record.publicUrl } else { 'none' })"
  Write-Host "  data:        $($record.data)"
  Write-Host "  games:       $($record.games)"
  Write-Host "  media:       $($record.media)"
  Write-Host "  service:     $state"
  Write-Host "  setup:       http://localhost:$($record.port)/setup (only while no users exist)"
  if ($script:RunFromFile) { exit 0 }
}

function Invoke-Uninstall {
  param([string]$Root)
  $record = Read-Record -Root $Root
  if (-not $record) { Stop-WithCode -Code 1 -Message "no install recorded at $(Get-RecordPath -Root $Root)" }
  Remove-ServerTask
  foreach ($file in @($record.files)) {
    if (-not $file) { continue }
    if ($file -notlike "$Root*") { Write-Step "skipped (outside $Root): $file"; continue }
    if (Test-Path -LiteralPath $file) {
      Remove-Item -LiteralPath $file -Force
      Write-Step "removed $file"
    }
  }
  Remove-Item -LiteralPath (Get-RecordPath -Root $Root) -Force -ErrorAction SilentlyContinue
  Write-Step "kept your data and configuration in $Root (remove it yourself to start over)"
  Write-Step 'uninstalled ludex-server'
}

# ---------------------------------------------------------------------------
# Main install
# ---------------------------------------------------------------------------

function Invoke-Interactive {
  param($ConfigValues)
  Write-Step 'interactive setup: Enter keeps the default, Ctrl-C cancels'
  $answer = Read-Host "Listen address [$($ConfigValues.Host)]"
  if ($answer) { $ConfigValues.Host = $answer }
  $answer = Read-Host "Port [$($ConfigValues.Port)]"
  if ($answer) { $ConfigValues.Port = [int]$answer }
  $answer = Read-Host "Data directory [$($ConfigValues.DataDir)]"
  if ($answer) { $ConfigValues.DataDir = $answer }
  $answer = Read-Host "Games directory [$($ConfigValues.GamesDir)]"
  if ($answer) { $ConfigValues.GamesDir = $answer }
  $answer = Read-Host "Media directory [$($ConfigValues.MediaDir)]"
  if ($answer) { $ConfigValues.MediaDir = $answer }
  $answer = Read-Host 'Public URL (empty for none)'
  if ($answer) { $ConfigValues.PublicUrl = $answer.TrimEnd('/') }
  $default = if ($ConfigValues.Service) { 'y' } else { 'n' }
  $answer = Read-Host "Register the logon task? [$default]"
  if (-not $answer) { $answer = $default }
  $ConfigValues.Service = ($answer -match '^(?i)y(es)?$')
}

function Invoke-Install {
  param($ConfigValues, [string]$Tag)
  $base = "$script:ReleaseRoot/download/$Tag"
  if ($BaseUri) { $base = Resolve-LocalBaseUri -Root $BaseUri }
  Write-Step "release $Tag"

  $checksums = Get-Checksums -Base $base
  $checksumsPath = Join-Path $script:TempDir 'SHA256SUMS'
  [IO.File]::WriteAllText($checksumsPath, $checksums.Text)
  $signature = Get-ResourceTextOrNull -Uri (Join-ResourceUri -Root $base -Name 'SHA256SUMS.sig')
  Assert-Signature -ChecksumsPath $checksumsPath -SignatureText $signature

  $asset = Get-ServerAsset -Checksums $checksums -Tag $Tag
  $zipPath = Join-Path $script:TempDir $asset.Name
  Write-Step "downloading $($asset.Name)"
  Save-Resource -Uri (Join-ResourceUri -Root $base -Name $asset.Name) -Path $zipPath
  Assert-Checksum -Path $zipPath -Name $asset.Name -Expected $asset.Sha256

  $extract = Join-Path $script:TempDir 'extract'
  if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Recurse -Force }
  Expand-Archive -LiteralPath $zipPath -DestinationPath $extract -Force
  $serverExe = Get-ChildItem -Path $extract -Recurse -Filter 'ludex-server.exe' | Select-Object -First 1
  if (-not $serverExe) { Stop-WithCode -Code 1 -Message "$($asset.Name) does not contain ludex-server.exe" }
  $backupExe = Get-ChildItem -Path $extract -Recurse -Filter 'ludex-backup.exe' | Select-Object -First 1

  Stop-ServerTask
  New-Item -ItemType Directory -Path $ConfigValues.BinDir -Force | Out-Null
  foreach ($pair in @(@('ludex-server.exe', $serverExe), @('ludex-backup.exe', $backupExe))) {
    if (-not $pair[1]) { continue }
    $target = Join-Path $ConfigValues.BinDir $pair[0]
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
    Copy-Item -LiteralPath $pair[1].FullName -Destination $target -Force
    Write-Step "installed $target"
  }

  foreach ($dir in @($ConfigValues.DataDir, $ConfigValues.GamesDir, $ConfigValues.MediaDir)) {
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  }
  Write-EnvFile -ConfigValues $ConfigValues
  $launcher = Write-Launcher -Root $ConfigValues.Root
  $files = @(
    (Join-Path $ConfigValues.BinDir 'ludex-server.exe'),
    $launcher
  )
  if ($backupExe) { $files += (Join-Path $ConfigValues.BinDir 'ludex-backup.exe') }
  if ($ConfigValues.Service) {
    Register-ServerTask -Root $ConfigValues.Root -Launcher $launcher
  } else {
    Write-Step 'logon task not registered (-NoService)'
  }
  return [pscustomobject]@{ Version = $Tag.TrimStart('v'); Files = $files }
}

function Invoke-FromPlan {
  # Everything that runs after argument parsing.
  if ($Help) { Write-Host (Get-Usage); if ($script:RunFromFile) { exit 0 }; return }
  $rootForQuery = if ($Prefix) { $Prefix } else { Get-DefaultPrefix }
  if ($Uninstall) { Invoke-Uninstall -Root $rootForQuery; return }
  if ($Status) { Show-Status -Root $rootForQuery; return }

  $configValues = Resolve-Configuration
  Assert-Configuration -ConfigValues $configValues
  if ($PrintConfig) { Show-Configuration -ConfigValues $configValues; if ($script:RunFromFile) { exit 0 }; return }

  $anyConfig = $script:Given.Bind -or $script:Given.Port -or $script:Given.DataDir -or
    $script:Given.GamesDir -or $script:Given.MediaDir -or $script:Given.PublicUrl -or
    $script:Given.Config -or $script:Given.Service -or $script:Given.NoService
  $interactive = -not $Yes -and -not $anyConfig -and $Upgrade -eq $false
  if ($interactive) {
    $tty = $true
    try {
      if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { $tty = $false }
    } catch { $tty = $false }
    if ($env:LUDEX_ASSUME_TTY -eq '1') { $tty = $true }
    if ($tty) { Invoke-Interactive -ConfigValues $configValues }
  }

  if ($Upgrade) {
    $record = Read-Record -Root $configValues.Root
    if (-not $record) { Stop-WithCode -Code 1 -Message "no install recorded at $(Get-RecordPath -Root $configValues.Root); install first." }
  }

  $tag = Get-ReleaseTag
  $result = Invoke-Install -ConfigValues $configValues -Tag $tag
  Write-Record -ConfigValues $configValues -InstalledVersion $result.Version -Files $result.Files

  $url = Get-DisplayUrl -ConfigValues $configValues
  Write-Host ''
  Write-Host "ludex-server $($result.Version) installed at $(Join-Path $configValues.BinDir 'ludex-server.exe')" -ForegroundColor Green
  Write-Host "  data:    $($configValues.DataDir)"
  Write-Host "  env:     $($configValues.EnvFile)"
  Write-Host "  url:     $url"
  Write-Host '  first run: open /setup to create the first admin account (setup is only'
  Write-Host '             available while no users exist).'
  if ($configValues.Service) {
    Write-Host "  service: the '$script:TaskName' logon task"
  } else {
    Write-Host "  start:   $(Join-Path $configValues.BinDir 'ludex-server.exe')"
  }
}

# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

try {
  $script:TempDir = Join-Path ([IO.Path]::GetTempPath()) ('ludex-server-install-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $script:TempDir -Force | Out-Null
  Invoke-FromPlan
} catch {
  $message = $_.Exception.Message
  if ($message -notmatch '^FAILED: ') {
    Write-Host ''
    Write-Host "FAILED: $message" -ForegroundColor Red
  }
  if ($script:RunFromFile) { exit 1 }
  throw
} finally {
  if ($script:TempDir -and (Test-Path -LiteralPath $script:TempDir)) {
    Remove-Item -LiteralPath $script:TempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
