# Creates the app icon and "DailyLanguages" shortcuts (in this folder and on the Desktop).
# Re-run any time if you move this folder.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$name = 'DailyLanguages'

# ---- icon (PNG inside ICO)
Add-Type -AssemblyName System.Drawing
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
$r = 56; $path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($size - $r - 1, 0, $r, $r, 270, 90)
$path.AddArc($size - $r - 1, $size - $r - 1, $r, $r, 0, 90); $path.AddArc(0, $size - $r - 1, $r, $r, 90, 90); $path.CloseFigure()
$g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(43, 42, 39))), $path)
$font = New-Object System.Drawing.Font 'Georgia', 150, ([System.Drawing.FontStyle]::Italic), ([System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
$g.DrawString('D', $font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(245, 239, 230))), (New-Object System.Drawing.RectangleF 0, 14, $size, $size), $fmt)
$g.Dispose()
$ms = New-Object System.IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $png = $ms.ToArray()
$ico = New-Object System.IO.MemoryStream; $bw = New-Object System.IO.BinaryWriter $ico
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]1)
$bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0)
$bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$png.Length); $bw.Write([UInt32]22); $bw.Write($png)
$iconPath = Join-Path $root 'public\app.ico'
[System.IO.File]::WriteAllBytes($iconPath, $ico.ToArray())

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
