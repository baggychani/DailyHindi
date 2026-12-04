# Build the lab shortcut independently of the study shortcut.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$icon = Join-Path $root 'public\lab.ico'
$name = 'DailyLanguages ' + [char]0xAC1C + [char]0xBC1C + [char]0xC2E4
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @($root, [Environment]::GetFolderPath('Desktop'))) {
  $file = Join-Path $dir "$name.lnk"
  $link = $ws.CreateShortcut($file)
  if (!(Test-Path -LiteralPath $file)) {
    $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$root\launch.ps1`" -Lab"
    $link.WorkingDirectory = $root
    $link.Description = "$name - Sandbox"
    $link.WindowStyle = 7
  } elseif ($link.Arguments -notmatch ' -Lab$' -or $link.WorkingDirectory -ne $root) {
    Write-Warning "Skipped unrelated shortcut: $file"
    continue
  }
  $link.IconLocation = "$icon,0"
  $link.Save()
  $ws.CreateShortcut($file).IconLocation
}
