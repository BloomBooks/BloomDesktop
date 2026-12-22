# Writes a copyright, creator and licence into JPEG and PNG files, with the library that Bloom itself uses
# to read them, and prints what each file then says. In PowerShell 7:
#
#   & ./writePictureCredit.ps1 -Files 'a.jpg','b.png' -Copyright 'Copyright © 2024, FUDIPES' `
#        -LicenseUrl 'http://creativecommons.org/licenses/by/4.0/' [-Creator 'Name']
#
# It needs a built Bloom in this worktree (output/Debug/AnyCPU). Credit a picture only on the word of the
# book or its author. Leave a stock face or icon without one, and list it in your report.
param(
    [Parameter(Mandatory)][string[]]$Files,
    [Parameter(Mandatory)][string]$Copyright,
    [Parameter(Mandatory)][string]$LicenseUrl,
    [string]$Creator
)
$ErrorActionPreference = 'Stop'
$built = Join-Path $PSScriptRoot '../../../output/Debug/AnyCPU'
# Load copies, so that a build of Bloom can still replace the originals.
$copies = Join-Path ([IO.Path]::GetTempPath()) "picture-credit-$PID"
New-Item -ItemType Directory $copies | Out-Null
Copy-Item "$built/SIL.*.dll", "$built/TagLibSharp.dll", "$built/L10NSharp*.dll", "$built/Newtonsoft.Json.dll" $copies
$resolve = {
    param($sender, $request)
    $dll = Join-Path $copies "$(($request.Name -split ',')[0]).dll"
    if (Test-Path $dll) { [Reflection.Assembly]::LoadFrom($dll) }
}
[AppDomain]::CurrentDomain.add_AssemblyResolve($resolve)
$types = Get-ChildItem $copies -Filter 'SIL.*.dll' | ForEach-Object {
    try { [Reflection.Assembly]::LoadFrom($_.FullName).GetExportedTypes() } catch { }
}
$metadata = $types | Where-Object Name -EQ 'Metadata' | Select-Object -First 1
$license = $types | Where-Object Name -In 'CreativeCommonsLicense', 'CreativeCommonsLicenseWithImage' |
    Select-Object -First 1
if (-not $metadata -or -not $license) { throw "The libraries in $built do not have the classes this needs" }
foreach ($file in Get-Item -LiteralPath $Files) {
    $credit = $metadata::FromFile($file.FullName)
    $credit.CopyrightNotice = $Copyright
    if ($Creator) { $credit.Creator = $Creator }
    $credit.License = $license::FromLicenseUrl($LicenseUrl)
    $credit.WriteIntellectualPropertyOnly($file.FullName)
    $now = $metadata::FromFile($file.FullName)
    "$($file.Name): $($now.CopyrightNotice) | $($now.Creator) | $($now.License.Url)"
}
