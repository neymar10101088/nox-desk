# Convert the two supplied square PNG assets into the app's multi-size icon and web assets.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot

function Get-NoxIconFrame([string] $source, [int] $size) {
  $image = [Drawing.Image]::FromFile((Join-Path $root $source))
  $target = [Drawing.Bitmap]::new($size, $size, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [Drawing.Graphics]::FromImage($target)
  $stream = [IO.MemoryStream]::new()
  try {
    $g.CompositingQuality = [Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($image, 0, 0, $size, $size)
    $target.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    return ,$stream.ToArray()
  } finally {
    $g.Dispose()
    $image.Dispose()
    $target.Dispose()
    $stream.Dispose()
  }
}
$sizes = @(16,20,24,32,40,48,64,96,128,256)
$frames = @{}
foreach ($size in $sizes) { $frames[$size] = Get-NoxIconFrame 'branding/nox-cutout.png' $size }
[IO.File]::WriteAllBytes((Join-Path $root 'public/nox.png'), $frames[256])
[IO.File]::WriteAllBytes((Join-Path $root 'public/noxtiny.png'), $frames[64])
[IO.File]::WriteAllBytes((Join-Path $root 'public/portrait.png'), (Get-NoxIconFrame 'branding/nox-portrait.png' 256))
$writer = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $root 'desktop/NoxDesk.ico')))
try {
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  foreach ($size in $sizes) {
    $writer.Write([byte]($size % 256))
    $writer.Write([byte]($size % 256))
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$frames[$size].Length)
    $writer.Write([uint32]$offset)
    $offset += $frames[$size].Length
  }
  foreach ($size in $sizes) { $writer.Write([byte[]]$frames[$size]) }
} finally { $writer.Dispose() }
