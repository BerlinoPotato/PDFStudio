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
if (!(Test-Path -LiteralPath $removePath)) { throw "Missing searchable shortcut: $removePath" }
$removeLink = $links.CreateShortcut($removePath)
$entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
    Where-Object { $_.DisplayName -eq $AppName })
if ($entries.Count -ne 1) { throw "Expected one Installed apps entry named $AppName" }
$entry = $entries[0]
if ($entry.UninstallString.Trim('"') -ne $removeLink.TargetPath -or $removeLink.Arguments -or
    !(Test-Path -LiteralPath $removeLink.TargetPath)) {
    throw 'The searchable uninstall shortcut must open the registered interactive uninstaller.'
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
    if ($main -and $remove) { break }
    Start-Sleep -Milliseconds 500
} while ([DateTime]::UtcNow -lt $deadline)
if (!$main -or !$remove) { throw 'Start has not indexed both application shortcuts.' }
$app = $shell.Namespace('shell:AppsFolder').ParseName($AppUserModelId)
if ('Uninstall' -notin @($app.Verbs() | ForEach-Object { $_.Name.Replace('&', '') })) {
    throw 'Windows does not offer Uninstall for the app result.'
}
Write-Output "PASS: Start lists $AppName and Uninstall $AppName. The native Uninstall verb and registered interactive uninstaller are available."
