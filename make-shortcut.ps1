# Creates the "DailyLanguages" shortcuts (in this folder and on the Desktop).
# Re-run any time if you move this folder.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$name = 'DailyLanguages'

# ---- icon: public\app.ico (16-256 px, drawn from public\icon.svg; kept in the repo, not generated here)
$iconPath = Join-Path $root 'public\app.ico'

# ---- shortcuts (remove the old "DailyHindi" shortcuts first)
foreach ($dir in @($root, [Environment]::GetFolderPath('Desktop'))) { Remove-Item -LiteralPath (Join-Path $dir 'DailyHindi.lnk') -ErrorAction SilentlyContinue }
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @($root, [Environment]::GetFolderPath('Desktop'))) {
  $lnk = $ws.CreateShortcut((Join-Path $dir "$name.lnk"))
  $lnk.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\launch.ps1`""
  $lnk.WorkingDirectory = $root
  $lnk.WindowStyle = 7
  $lnk.IconLocation = "$iconPath,0"
  $lnk.Description = 'DailyLanguages - 5 sentences a day'
  $lnk.Save()
  Write-Output "shortcut: $($lnk.FullName)"
}
