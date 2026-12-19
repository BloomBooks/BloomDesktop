<#
.SYNOPSIS
    Installs a published alpha of Bloom silently, for tests that need an installed Bloom.

.DESCRIPTION
    Used by installPublishedAlpha in src/BloomE2E/helpers/installedBloom.ts. Finds the versions on the alpha channel in the
    update feed, downloads the installer of the one asked for, and runs it with --silent, which
    shows no dialog, needs no admin rights and does not start Bloom. Then checks that the installed
    exe is that version.

    It installs into %LocalAppData%\BloomAlpha, replacing any alpha already there, older or newer, so
    do not run it on a machine whose Bloom alpha someone uses.
#>
param(
    # How many versions before the newest to install: 0 for the newest.
    [int] $VersionsBeforeNewest = 1,
    # A folder for the installer's log, created if missing.
    [Parameter(Mandatory = $true)] [string] $LogFolder
)

$ErrorActionPreference = "Stop"

$kFeed = "https://bloomlibrary.org/deltasAlpha/releases.win.json"
$kInstallers = "https://s3.amazonaws.com/bloomlibrary.org/installersAlpha"
$kInstallerMinutes = 10

$versions = @(
    (Invoke-RestMethod $kFeed).Assets.Version |
        Sort-Object -Unique { [version] $_ } -Descending
)
if ($versions.Count -le $VersionsBeforeNewest) {
    throw "$kFeed lists only $($versions.Count) version(s): $($versions -join ', ')."
}
$version = $versions[$VersionsBeforeNewest]
Write-Host "The newest alpha is $($versions[0]); installing $version."

New-Item -ItemType Directory -Force -Path $LogFolder | Out-Null
$log = Join-Path (Resolve-Path $LogFolder) "setup.log"
$installer = "BloomInstaller.$version.Alpha.x64.exe"
$setup = Join-Path ([IO.Path]::GetTempPath()) $installer
Invoke-WebRequest "$kInstallers/$installer" -OutFile $setup

# Not Start-Process -Wait, which would also wait for anything that the installer left running.
$process = Start-Process $setup -ArgumentList "--silent", "--log", "`"$log`"" -PassThru
# Reading the handle now is what makes ExitCode available later.
$null = $process.Handle
if (-not $process.WaitForExit($kInstallerMinutes * 60 * 1000)) {
    $process.Kill()
    throw "The installer had not finished after $kInstallerMinutes minutes. See $log."
}
if ($process.ExitCode -ne 0) {
    throw "The installer failed with exit code $($process.ExitCode). See $log."
}

$exe = Join-Path $env:LOCALAPPDATA "BloomAlpha\current\BloomAlpha.exe"
if (-not (Test-Path -LiteralPath $exe)) {
    throw "The installer reported success, but there is no $exe. See $log."
}
$installed = (Get-Item -LiteralPath $exe).VersionInfo.FileVersion
if (-not "$installed.".StartsWith("$version.", [StringComparison]::Ordinal)) {
    throw "Installed $version, but $exe is version $installed."
}
Write-Host "Installed $exe, version $installed."
