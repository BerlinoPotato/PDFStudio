# Read-only acceptance check for the English Windows Start/Search shell.
param(
    [string]$AppName = 'PDF Studio',
    [string]$AppUserModelId = 'PDFStudio.Desktop'
)
$ErrorActionPreference = 'Stop'
$programs = [Environment]::GetFolderPath('Programs')
$links = New-Object -ComObject WScript.Shell
$appLink = $links.CreateShortcut((Join-Path $programs "$AppName.lnk"))
$removePath = Join-Path $programs "Uninstall $AppName.lnk"
if (Test-Path -LiteralPath $removePath) { throw "Unexpected separate uninstall shortcut: $removePath" }
$entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
    Where-Object { $_.DisplayName -eq $AppName })
if ($entries.Count -ne 1) { throw "Expected one Installed apps entry named $AppName" }
$entry = $entries[0]
if (!(Test-Path -LiteralPath $entry.UninstallString.Trim('"') -PathType Leaf)) {
    throw 'The registered interactive uninstaller is missing.'
}
if ($entry.DisplayIcon -ne $appLink.TargetPath -or !(Test-Path -LiteralPath $appLink.TargetPath)) {
    throw 'The Installed apps entry must identify the installed Start menu executable.'
}
$shell = New-Object -ComObject Shell.Application
$deadline = [DateTime]::UtcNow.AddSeconds(40)
do {
    $apps = @(Get-StartApps)
    $main = $apps | Where-Object { $_.AppID -eq $AppUserModelId }
    $remove = $apps | Where-Object { $_.Name -eq "Uninstall $AppName" }
    if ($main -and !$remove) { break }
    Start-Sleep -Milliseconds 500
} while ([DateTime]::UtcNow -lt $deadline)
if (!$main -or $remove) { throw 'Windows Search must list PDF Studio without a separate uninstall result.' }
$app = $shell.Namespace('shell:AppsFolder').ParseName($AppUserModelId)
if ('Uninstall' -notin @($app.Verbs() | ForEach-Object { $_.Name.Replace('&', '') })) {
    throw 'Windows does not offer Uninstall for the app result.'
}
Write-Output "PASS: Start lists $AppName. The native Uninstall verb and registered interactive uninstaller are available."
