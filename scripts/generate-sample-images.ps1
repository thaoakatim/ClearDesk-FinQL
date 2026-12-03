#Requires -Version 5.1
<#
.SYNOPSIS
  Renders the five synthetic OCR sample images of task O7 into public/samples/.

.DESCRIPTION
  PB2 bills    : fake-bill-edited.png, napas-timeout-bill.png
  PB4 documents: death-certificate-sample.png, notarized-estate-sample.png, notarized-estate-short-notice.png

  Every value drawn here must match the ground truth in src/server/ai/sample-registry.ts character for
  character (HM-8 review). All data is 100% synthetic. Each page carries a light, repeated, diagonal
  "DỮ LIỆU GIẢ LẬP DEMO" watermark that is clipped away from every text block, so it never covers a value.

  Encoding: keep this file UTF-8 WITH BOM. Windows PowerShell 5.1 reads a BOM-less script as ANSI, which
  garbles the Vietnamese literals (usually as a parse error; the guard below catches the other cases).

.PARAMETER OutDir
  Output folder. Defaults to <repo>/public/samples.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-sample-images.ps1
#>
[CmdletBinding()]
param(
  [string]$OutDir = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ('Ữ'.Length -ne 1 -or [int][char]'Ữ' -ne 0x1EEE) {
  throw 'generate-sample-images.ps1 must be saved as UTF-8 with BOM: its Vietnamese text was decoded as ANSI.'
}

Add-Type -AssemblyName System.Drawing

if (-not $OutDir) { $OutDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'public\samples' }
if (-not (Test-Path -LiteralPath $OutDir -PathType Container)) { throw "Output folder not found: $OutDir" }
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path

$WATERMARK = 'DỮ LIỆU GIẢ LẬP DEMO'
$FOOTER = 'Ảnh mẫu tổng hợp 100% — ClearDesk FinQL Demo — không phải giấy tờ thật'

#region Fonts: each face must be installed and have a glyph for every character it draws ------------

$installedFamilies = @((New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name })

function Select-FontFamily([string[]]$Preferred) {
  foreach ($name in $Preferred) {
    if ($installedFamilies -contains $name) { return $name }
  }
  if ($installedFamilies -contains 'Arial') {
    Write-Warning "None of [$($Preferred -join ', ')] is installed; falling back to Arial."
    return 'Arial'
  }
  throw "No usable font: install one of [$($Preferred -join ', ')] or Arial."
}

# Arial ships with Windows and covers the whole Vietnamese alphabet (checked below, glyph by glyph).
$SANS = Select-FontFamily @('Arial', 'Segoe UI', 'Tahoma')
# The fake bill re-types its amount digits and its transaction id in other faces (tampering cues).
$EDITED_DIGITS_FONT = Select-FontFamily @('Tahoma', 'Verdana', 'Segoe UI')
$EDITED_TXN_FONT = Select-FontFamily @('Segoe UI Semibold', 'Segoe UI', 'Verdana')

$glyphMaps = @{}
$canCheckGlyphs = $true
try {
  Add-Type -AssemblyName PresentationCore
} catch {
  $canCheckGlyphs = $false
  Write-Warning 'PresentationCore is unavailable: glyph coverage is not checked.'
}

# GDI+ silently substitutes missing glyphs, so check the font's character map instead.
function Assert-GlyphCoverage([string]$Family, [string]$Text) {
  if (-not $script:canCheckGlyphs -or $Text -notmatch '[^\x20-\x7E]') { return }
  if (-not $script:glyphMaps.ContainsKey($Family)) {
    $glyphTypeface = $null
    $typeface = New-Object System.Windows.Media.Typeface($Family)
    if (-not $typeface.TryGetGlyphTypeface([ref]$glyphTypeface)) { throw "Cannot read the glyph table of font '$Family'." }
    $script:glyphMaps[$Family] = $glyphTypeface.CharacterToGlyphMap
  }
  $map = $script:glyphMaps[$Family]
  foreach ($ch in $Text.ToCharArray()) {
    if (-not $map.ContainsKey([int]$ch)) {
      throw ("Font '{0}' has no glyph for U+{1:X4} in: {2}" -f $Family, [int]$ch, $Text)
    }
  }
}

$fontCache = @{}
function Get-Font([string]$Family, [float]$Px, [string]$Style = 'Regular') {
  $key = '{0}|{1}|{2}' -f $Family, $Px, $Style
  if (-not $script:fontCache.ContainsKey($key)) {
    $script:fontCache[$key] = New-Object System.Drawing.Font($Family, $Px, [System.Drawing.FontStyle]$Style, [System.Drawing.GraphicsUnit]::Pixel)
  }
  return $script:fontCache[$key]
}

function Get-Ascent($Font) { $Font.Size * $Font.FontFamily.GetCellAscent($Font.Style) / $Font.FontFamily.GetEmHeight($Font.Style) }
function Get-Descent($Font) { $Font.Size * $Font.FontFamily.GetCellDescent($Font.Style) / $Font.FontFamily.GetEmHeight($Font.Style) }

#endregion

#region Drawing primitives -------------------------------------------------------------------------

$TYPO = [System.Drawing.StringFormat]::GenericTypographic.Clone()
$TYPO.FormatFlags = [System.Drawing.StringFormatFlags]($TYPO.FormatFlags -bor [System.Drawing.StringFormatFlags]::MeasureTrailingSpaces -bor [System.Drawing.StringFormatFlags]::NoWrap)

function Rgb([int]$Red, [int]$Green, [int]$Blue, [int]$Alpha = 255) { [System.Drawing.Color]::FromArgb($Alpha, $Red, $Green, $Blue) }

$INK = Rgb 17 17 17
$LABEL_COLOR = Rgb 52 58 68
$MUTED = Rgb 85 90 98

function New-Canvas([int]$Width, [int]$Height, [System.Drawing.Color]$Background) {
  $bitmap = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $bitmap.SetResolution(150, 150)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.PageUnit = [System.Drawing.GraphicsUnit]::Pixel
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.Clear($Background)
  [pscustomobject]@{
    Bitmap    = $bitmap
    G         = $graphics
    Width     = $Width
    Height    = $Height
    # Areas the watermark must not touch (every text run registers itself here).
    Protected = New-Object 'System.Collections.Generic.List[System.Drawing.RectangleF]'
  }
}

function Protect-Area($Canvas, [float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Pad = 0) {
  $Canvas.Protected.Add((New-Object System.Drawing.RectangleF(($X - $Pad), ($Y - $Pad), ($Width + 2 * $Pad), ($Height + 2 * $Pad))))
}

# A run is a piece of text in one font and colour; Dy moves it off the shared baseline (positive = down).
function New-Run([string]$Text, $Font, [System.Drawing.Color]$Color, [float]$Dy = 0) {
  @{ Text = $Text.Normalize([System.Text.NormalizationForm]::FormC); Font = $Font; Color = $Color; Dy = $Dy; Width = 0.0 }
}

function Measure-Runs($Canvas, [object[]]$Runs) {
  $total = 0.0; $ascent = 0.0; $descent = 0.0
  foreach ($run in $Runs) {
    $size = $Canvas.G.MeasureString($run.Text, $run.Font, (New-Object System.Drawing.PointF(0, 0)), $script:TYPO)
    $run.Width = [double]$size.Width
    $total += $size.Width
    $ascent = [Math]::Max($ascent, (Get-Ascent $run.Font))
    $descent = [Math]::Max($descent, (Get-Descent $run.Font))
  }
  [pscustomobject]@{ Width = $total; Ascent = $ascent; Descent = $descent; Height = $ascent + $descent }
}

# Draws the runs left to right on one shared baseline and returns the line metrics (+ Left, Bottom).
# Align: Left (X = left edge), Center (X = centre) or Right (X = right edge). Top = top of the line box.
function Add-Runs($Canvas, [object[]]$Runs, [float]$X, [float]$Top, [string]$Align = 'Left') {
  $metrics = Measure-Runs $Canvas $Runs
  $penX = switch ($Align) {
    'Left' { $X }
    'Center' { $X - $metrics.Width / 2 }
    'Right' { $X - $metrics.Width }
    default { throw "Unknown alignment '$Align'." }
  }
  $left = $penX
  $baseline = $Top + $metrics.Ascent
  foreach ($run in $Runs) {
    Assert-GlyphCoverage $run.Font.FontFamily.Name $run.Text
    $runAscent = Get-Ascent $run.Font
    $runTop = $baseline - $runAscent + $run.Dy
    $brush = New-Object System.Drawing.SolidBrush($run.Color)
    $Canvas.G.DrawString($run.Text, $run.Font, $brush, [float]$penX, [float]$runTop, $script:TYPO)
    $brush.Dispose()
    # Generous padding: stacked Vietnamese diacritics (Ấ, Ữ, Ộ...) rise above the font's cell ascent.
    Protect-Area $Canvas $penX $runTop $run.Width ($runAscent + (Get-Descent $run.Font)) ([Math]::Max(8, $run.Font.Size * 0.25))
    $penX += $run.Width
  }
  $metrics | Add-Member -NotePropertyName Left -NotePropertyValue $left -PassThru |
    Add-Member -NotePropertyName Bottom -NotePropertyValue ($Top + $metrics.Height) -PassThru
}

# Builds a line with the largest font size (StartPx down to MinPx) that fits in MaxWidth.
function Get-FittedRuns($Canvas, [scriptblock]$Build, [float]$StartPx, [float]$MinPx, [float]$MaxWidth) {
  for ($px = $StartPx; $px -ge $MinPx; $px -= 1) {
    $runs = @(& $Build $px)
    if ((Measure-Runs $Canvas $runs).Width -le $MaxWidth) { return , $runs }
  }
  throw ('Line does not fit in {0}px even at {1}px: {2}' -f $MaxWidth, $MinPx, ((@(& $Build $MinPx) | ForEach-Object { $_.Text }) -join ''))
}

function New-RoundedPath([float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = [float](2 * $Radius)
  $path.AddArc($X, $Y, $d, $d, [float]180, [float]90)
  $path.AddArc([float]($X + $Width - $d), $Y, $d, $d, [float]270, [float]90)
  $path.AddArc([float]($X + $Width - $d), [float]($Y + $Height - $d), $d, $d, [float]0, [float]90)
  $path.AddArc($X, [float]($Y + $Height - $d), $d, $d, [float]90, [float]90)
  $path.CloseFigure()
  return $path
}

function Add-Box($Canvas, [float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius, $Fill, $Border, [float]$BorderWidth = 2) {
  $path = New-RoundedPath $X $Y $Width $Height $Radius
  if ($null -ne $Fill) {
    $brush = New-Object System.Drawing.SolidBrush($Fill)
    $Canvas.G.FillPath($brush, $path)
    $brush.Dispose()
  }
  if ($null -ne $Border) {
    $pen = New-Object System.Drawing.Pen($Border, $BorderWidth)
    $Canvas.G.DrawPath($pen, $path)
    $pen.Dispose()
  }
  $path.Dispose()
}

function Add-Rect($Canvas, [float]$X, [float]$Y, [float]$Width, [float]$Height, [System.Drawing.Color]$Fill) {
  $brush = New-Object System.Drawing.SolidBrush($Fill)
  $Canvas.G.FillRectangle($brush, $X, $Y, $Width, $Height)
  $brush.Dispose()
}

function Add-Line($Canvas, [float]$X1, [float]$Y1, [float]$X2, [float]$Y2, [System.Drawing.Color]$Color, [float]$Width = 2, [string]$Dash = 'Solid') {
  $pen = New-Object System.Drawing.Pen($Color, $Width)
  $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]$Dash
  $Canvas.G.DrawLine($pen, $X1, $Y1, $X2, $Y2)
  $pen.Dispose()
}

# Red seal with "GIẢ LẬP" in the middle, slightly rotated like a hand stamp.
function Add-Stamp($Canvas, [float]$Cx, [float]$Cy, [float]$Radius) {
  $g = $Canvas.G
  $sealInk = Rgb 200 18 30 235
  $state = $g.Save()
  $g.TranslateTransform($Cx, $Cy)
  $g.RotateTransform([float]-12)
  $pen = New-Object System.Drawing.Pen($sealInk, [float]7)
  $g.DrawEllipse($pen, [float](-$Radius), [float](-$Radius), [float](2 * $Radius), [float](2 * $Radius))
  $pen.Width = 2.5
  $inner = $Radius - 16
  $g.DrawEllipse($pen, [float](-$inner), [float](-$inner), [float](2 * $inner), [float](2 * $inner))
  $brush = New-Object System.Drawing.SolidBrush($sealInk)
  $star = New-Object 'System.Collections.Generic.List[System.Drawing.PointF]'
  for ($i = 0; $i -lt 10; $i++) {
    $spoke = if ($i % 2 -eq 0) { $Radius * 0.17 } else { $Radius * 0.07 }
    $angle = (-90 + 36 * $i) * [Math]::PI / 180
    $star.Add((New-Object System.Drawing.PointF(($spoke * [Math]::Cos($angle)), (-$Radius * 0.52 + $spoke * [Math]::Sin($angle)))))
  }
  $g.FillPolygon($brush, $star.ToArray())
  $origin = New-Object System.Drawing.PointF(0, 0)
  foreach ($caption in @(
      @{ Text = 'GIẢ LẬP'; Px = $Radius * 0.3; Top = -$Radius * 0.2 },
      @{ Text = 'MẪU DEMO'; Px = $Radius * 0.21; Top = $Radius * 0.23 })) {
    $font = Get-Font $script:SANS ([Math]::Round($caption.Px)) 'Bold'
    Assert-GlyphCoverage $script:SANS $caption.Text
    $size = $g.MeasureString($caption.Text, $font, $origin, $script:TYPO)
    $g.DrawString($caption.Text, $font, $brush, [float](-$size.Width / 2), [float]$caption.Top, $script:TYPO)
  }
  $pen.Dispose()
  $brush.Dispose()
  $g.Restore($state)
  Protect-Area $Canvas ($Cx - $Radius) ($Cy - $Radius) (2 * $Radius) (2 * $Radius) 6
}

# Light, repeated, diagonal watermark, clipped away from every protected (text) area.
function Add-Watermark($Canvas) {
  $g = $Canvas.G
  $region = New-Object System.Drawing.Region((New-Object System.Drawing.RectangleF(0, 0, $Canvas.Width, $Canvas.Height)))
  foreach ($area in $Canvas.Protected) { $region.Exclude($area) }
  $g.SetClip($region, [System.Drawing.Drawing2D.CombineMode]::Replace)
  $state = $g.Save()
  $g.TranslateTransform([float]($Canvas.Width / 2), [float]($Canvas.Height / 2))
  $g.RotateTransform([float]-32)
  $font = Get-Font $script:SANS 60 'Bold'
  Assert-GlyphCoverage $script:SANS $script:WATERMARK
  $brush = New-Object System.Drawing.SolidBrush((Rgb 190 30 45 34))
  $size = $g.MeasureString($script:WATERMARK, $font, (New-Object System.Drawing.PointF(0, 0)), $script:TYPO)
  $stepX = $size.Width + 170
  $stepY = 240
  $reach = [Math]::Sqrt($Canvas.Width * $Canvas.Width + $Canvas.Height * $Canvas.Height) / 2 + $stepX
  $rowIndex = 0
  for ($rowY = -$reach; $rowY -le $reach; $rowY += $stepY) {
    $shift = if ($rowIndex % 2 -eq 1) { $stepX / 2 } else { 0 }
    for ($colX = -$reach - $shift; $colX -le $reach; $colX += $stepX) {
      $g.DrawString($script:WATERMARK, $font, $brush, [float]$colX, [float]$rowY, $script:TYPO)
    }
    $rowIndex++
  }
  $brush.Dispose()
  $g.Restore($state)
  $g.ResetClip()
  $region.Dispose()
}

function Add-Footer($Canvas, [float]$Top) {
  $null = Add-Runs $Canvas @(New-Run $script:FOOTER (Get-Font $script:SANS 24) $script:MUTED) ($Canvas.Width / 2) $Top 'Center'
}

function Save-Canvas($Canvas, [string]$Id) {
  Add-Watermark $Canvas
  $path = Join-Path $script:OutDir "$Id.png"
  $Canvas.Bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $Canvas.G.Dispose()
  $Canvas.Bitmap.Dispose()
  $file = Get-Item -LiteralPath $path
  Write-Host ('{0,-36} {1}x{2} px {3,10:N0} bytes' -f $file.Name, $Canvas.Width, $Canvas.Height, $file.Length)
}

#endregion

#region PB2: e-wallet transfer receipts ------------------------------------------------------------

# Rows: @{ Label; Value; Edited }. With -Edited, the amount digits and the Edited rows are re-typed in
# another face, size and baseline over faint off-white patches (visual anomaly ~84), yet stay legible.
function New-BillImage {
  param(
    [string]$Id,
    [string]$Status,
    [System.Drawing.Color]$StatusColor,
    [ValidateSet('check', 'clock')][string]$Icon,
    [string]$AmountDigits,
    [object[]]$Rows,
    [switch]$Edited
  )
  $canvas = New-Canvas 1200 1700 (Rgb 243 245 248)
  $g = $canvas.G
  $cardX = 50; $cardW = 1100; $cardTop = 60
  $left = 105; $right = 1095; $center = 600
  $rowTop = 744; $rowPitch = 128
  $cardH = $rowTop + $Rows.Count * $rowPitch + 30 - $cardTop

  # White card with a coloured band on top.
  Add-Box $canvas $cardX $cardTop $cardW $cardH 28 (Rgb 255 255 255) (Rgb 214 219 227) 2
  $cardPath = New-RoundedPath $cardX $cardTop $cardW $cardH 28
  $g.SetClip($cardPath)
  Add-Rect $canvas $cardX $cardTop $cardW 18 (Rgb 36 78 140)
  $g.ResetClip()
  $cardPath.Dispose()

  # Status icon: green check (success) or amber clock (pending).
  $iconY = 196; $iconR = 64
  $iconColor = if ($Icon -eq 'check') { Rgb 30 158 80 } else { Rgb 224 138 0 }
  $brush = New-Object System.Drawing.SolidBrush($iconColor)
  $g.FillEllipse($brush, [float]($center - $iconR), [float]($iconY - $iconR), [float](2 * $iconR), [float](2 * $iconR))
  $brush.Dispose()
  $pen = New-Object System.Drawing.Pen((Rgb 255 255 255), [float]11)
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  if ($Icon -eq 'check') {
    $points = [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF(($center - 27), ($iconY + 2))),
      (New-Object System.Drawing.PointF(($center - 8), ($iconY + 22))),
      (New-Object System.Drawing.PointF(($center + 29), ($iconY - 20)))
    )
    $g.DrawLines($pen, $points)
  } else {
    $pen.Width = 7
    $g.DrawEllipse($pen, [float]($center - 40), [float]($iconY - 40), [float]80, [float]80)
    $pen.Width = 8
    $g.DrawLine($pen, [float]$center, [float]$iconY, [float]$center, [float]($iconY - 26))
    $g.DrawLine($pen, [float]$center, [float]$iconY, [float]($center + 20), [float]($iconY + 10))
  }
  $pen.Dispose()
  Protect-Area $canvas ($center - $iconR) ($iconY - $iconR) (2 * $iconR) (2 * $iconR) 10

  $null = Add-Runs $canvas @(New-Run 'BIÊN LAI CHUYỂN TIỀN' (Get-Font $SANS 58 'Bold') $INK) $center 296 'Center'
  $statusRuns = Get-FittedRuns $canvas {
    param($px)
    New-Run 'Trạng thái: ' (Get-Font $SANS $px) $LABEL_COLOR
    New-Run $Status (Get-Font $SANS $px 'Bold') $StatusColor
  } 36 28 ($right - $left)
  $null = Add-Runs $canvas $statusRuns $center 394 'Center'
  Add-Line $canvas $left 482 $right 482 (Rgb 200 206 216) 2 'Dash'

  # Amount: "Số tiền:" above the big figure.
  $null = Add-Runs $canvas @(New-Run 'Số tiền:' (Get-Font $SANS 36) $LABEL_COLOR) $center 512 'Center'
  $amountTop = 568
  $currency = New-Run 'đ' (Get-Font $SANS 112 'Bold') $INK
  if ($Edited) {
    # Digits re-typed in another face, a little larger and sitting 6px below the original "đ".
    $digits = New-Run $AmountDigits (Get-Font $EDITED_DIGITS_FONT 116 'Bold') (Rgb 34 36 40) 6
  } else {
    $digits = New-Run $AmountDigits (Get-Font $SANS 112 'Bold') $INK
  }
  $amountRuns = @($digits, $currency)
  $amount = Measure-Runs $canvas $amountRuns
  if ($Edited) {
    # Hard-edged warm patch behind the digits only (stops right at the "đ"), like a pasted block.
    $patchX = $center - $amount.Width / 2 - 22
    $patchY = $amountTop - 6
    $patchW = $digits.Width + 22
    $patchH = $amount.Height + 22
    Add-Rect $canvas $patchX $patchY $patchW $patchH (Rgb 250 246 233)
    Add-Line $canvas $patchX $patchY ($patchX + $patchW) $patchY (Rgb 236 230 214) 1
    Add-Line $canvas ($patchX + $patchW) $patchY ($patchX + $patchW) ($patchY + $patchH) (Rgb 236 230 214) 1
    Protect-Area $canvas $patchX $patchY $patchW $patchH 4
  }
  $null = Add-Runs $canvas $amountRuns $center $amountTop 'Center'
  Add-Line $canvas $left 740 $right 740 (Rgb 228 232 238) 2

  # Detail rows: label on the left, value right-aligned, on one baseline.
  for ($i = 0; $i -lt $Rows.Count; $i++) {
    $row = $Rows[$i]
    $top = $rowTop + $i * $rowPitch
    $isEdited = $Edited -and $row.Edited
    $labelRuns = @(New-Run $row.Label (Get-Font $SANS 34) $LABEL_COLOR)
    if ($isEdited) {
      $valueRuns = @(New-Run $row.Value (Get-Font $EDITED_TXN_FONT 38) (Rgb 30 32 36) -3)
      $valueRight = $right - 8
    } else {
      $valueRuns = @(New-Run $row.Value (Get-Font $SANS 36 'Bold') $INK)
      $valueRight = $right
    }
    $labelLine = Measure-Runs $canvas $labelRuns
    $valueLine = Measure-Runs $canvas $valueRuns
    $ascent = [Math]::Max($labelLine.Ascent, $valueLine.Ascent)
    $textTop = $top + 42
    if ($isEdited) {
      # Cool-grey patch behind the re-typed value, with a visible top/left seam.
      $patchX = $valueRight - $valueLine.Width - 18
      $patchY = $textTop - 12
      $patchW = $valueLine.Width + 30
      $patchH = $valueLine.Height + 24
      Add-Rect $canvas $patchX $patchY $patchW $patchH (Rgb 244 246 250)
      Add-Line $canvas $patchX $patchY ($patchX + $patchW) $patchY (Rgb 226 230 238) 1
      Add-Line $canvas $patchX $patchY $patchX ($patchY + $patchH) (Rgb 226 230 238) 1
      Protect-Area $canvas $patchX $patchY $patchW $patchH 4
    }
    $null = Add-Runs $canvas $labelRuns $left ($textTop + $ascent - $labelLine.Ascent) 'Left'
    $null = Add-Runs $canvas $valueRuns $valueRight ($textTop + $ascent - $valueLine.Ascent) 'Right'
    if ($i -lt $Rows.Count - 1) {
      Add-Line $canvas $left ($top + $rowPitch) $right ($top + $rowPitch) (Rgb 228 232 238) 2
    }
  }

  Add-Footer $canvas 1626
  Save-Canvas $canvas $Id
}

#endregion

#region PB4: civil-status and notarial documents ---------------------------------------------------

$DOC_W = 1240; $DOC_H = 1754; $DOC_LEFT = 110; $DOC_RIGHT = 1130

function New-DocumentCanvas {
  $canvas = New-Canvas $DOC_W $DOC_H (Rgb 253 252 248)
  $pen = New-Object System.Drawing.Pen((Rgb 112 118 128), [float]3)
  $canvas.G.DrawRectangle($pen, [float]34, [float]34, [float]($DOC_W - 68), [float]($DOC_H - 68))
  $pen.Width = 1.5
  $canvas.G.DrawRectangle($pen, [float]44, [float]44, [float]($DOC_W - 88), [float]($DOC_H - 88))
  $pen.Dispose()
  return $canvas
}

# National header and motto; returns the y of the rule under the motto.
function Add-NationalHeader($Canvas, [float]$Top) {
  $cx = $Canvas.Width / 2
  $first = Add-Runs $Canvas @(New-Run 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM' (Get-Font $SANS 36 'Bold') $INK) $cx $Top 'Center'
  $motto = Add-Runs $Canvas @(New-Run 'Độc lập - Tự do - Hạnh phúc' (Get-Font $SANS 32 'Bold') $INK) $cx ($first.Bottom + 16) 'Center'
  $ruleY = $motto.Bottom + 10
  Add-Line $Canvas ($cx - $motto.Width / 2) $ruleY ($cx + $motto.Width / 2) $ruleY $INK 2
  return $ruleY
}

# One "Nhãn: Giá trị" line: regular label, bold value.
function Add-Field($Canvas, [string]$Label, [string]$Value, [float]$Top, [float]$X = $DOC_LEFT, [float]$LabelPx = 32, [float]$ValuePx = 34) {
  Add-Runs $Canvas @(
    (New-Run "$Label " (Get-Font $SANS $LabelPx) $LABEL_COLOR),
    (New-Run $Value (Get-Font $SANS $ValuePx 'Bold') $INK)
  ) $X $Top 'Left'
}

function New-DeathCertificate {
  $canvas = New-DocumentCanvas
  $y = Add-NationalHeader $canvas 96
  $title = Add-Runs $canvas @(New-Run 'TRÍCH LỤC KHAI TỬ' (Get-Font $SANS 66 'Bold') $INK) ($DOC_W / 2) ($y + 80) 'Center'
  $y = $title.Bottom + 92
  foreach ($field in @(
      @{ Label = 'Họ, chữ đệm, tên người đã chết:'; Value = 'VÕ VĂN THỊNH' },
      @{ Label = 'Ngày, tháng, năm sinh:'; Value = '14/05/1960' },
      @{ Label = 'Số định danh cá nhân:'; Value = '079160009001' },
      @{ Label = 'Quê quán:'; Value = 'Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh' },
      @{ Label = 'Ngày, tháng, năm chết:'; Value = '18/11/2026' },
      @{ Label = 'Nơi chết:'; Value = 'Thành phố Hồ Chí Minh' })) {
    $line = Add-Field $canvas $field.Label $field.Value $y $DOC_LEFT 34 36
    $y = $line.Bottom + 44
  }

  # Machine-readable box: the values the OCR maps to subjectRef and deathDate.
  $boxTop = $y + 6
  $boxH = 204
  Add-Box $canvas $DOC_LEFT $boxTop ($DOC_RIGHT - $DOC_LEFT) $boxH 16 (Rgb 236 243 252) (Rgb 40 80 150) 3
  $line = Add-Field $canvas 'Mã hồ sơ MoMo (CIF):' 'CIF-ESTATE-001' ($boxTop + 42) ($DOC_LEFT + 36) 34 36
  $null = Add-Field $canvas 'Ngày mất (ISO):' '2026-11-18' ($line.Bottom + 40) ($DOC_LEFT + 36) 34 36
  $y = $boxTop + $boxH

  # Issuing office and seal.
  $signX = 850
  $office = Add-Runs $canvas @(New-Run 'UBND Phường Bến Thành (giả lập)' (Get-Font $SANS 34 'Bold') $INK) $signX ($y + 110) 'Center'
  Add-Stamp $canvas $signX ($office.Bottom + 160) 118

  Add-Footer $canvas ($DOC_H - 108)
  Save-Canvas $canvas 'death-certificate-sample'
}

function New-NotarizedAgreement([string]$Id, [string]$NotarizedDate, [string]$NoticeDays, [string]$NotaryNumber) {
  $canvas = New-DocumentCanvas
  $y = Add-NationalHeader $canvas 96
  $titleRuns = Get-FittedRuns $canvas {
    param($px)
    New-Run 'VĂN BẢN THỎA THUẬN PHÂN CHIA DI SẢN' (Get-Font $SANS $px 'Bold') $INK
  } 54 40 ($DOC_RIGHT - $DOC_LEFT)
  $title = Add-Runs $canvas $titleRuns ($DOC_W / 2) ($y + 70) 'Center'
  $office = Add-Runs $canvas @(New-Run 'Văn phòng công chứng Sài Gòn Demo (giả lập)' (Get-Font $SANS 32) $INK) ($DOC_W / 2) ($title.Bottom + 22) 'Center'
  $y = $office.Bottom + 30
  Add-Line $canvas $DOC_LEFT $y $DOC_RIGHT $y (Rgb 150 156 166) 2
  $y += 44
  foreach ($field in @(
      @{ Label = 'Người để lại di sản:'; Value = 'VÕ VĂN THỊNH' },
      @{ Label = 'Mã hồ sơ MoMo (CIF):'; Value = 'CIF-ESTATE-001' },
      @{ Label = 'Ngày mất:'; Value = '18/11/2026' },
      @{ Label = 'Ngày bắt đầu niêm yết:'; Value = '19/11/2026 (2026-11-19)' },
      @{ Label = 'Ngày công chứng:'; Value = $NotarizedDate },
      @{ Label = 'Thời gian niêm yết:'; Value = $NoticeDays })) {
    $line = Add-Field $canvas $field.Label $field.Value $y
    $y = $line.Bottom + 30
  }

  # Heirs table: header, one row per heir, total row.
  $heirs = @(
    @{ No = '1.'; Name = 'Võ Thị Lan'; NationalId = '079165001201'; Share = '60%' },
    @{ No = '2.'; Name = 'Võ Minh Khôi'; NationalId = '079192001202'; Share = '40%' }
  )
  $tableTop = $y + 12
  $tableW = $DOC_RIGHT - $DOC_LEFT
  $headerH = 64; $rowH = 72
  $tableH = $headerH + ($heirs.Count + 1) * $rowH
  $totalTop = $tableTop + $headerH + $heirs.Count * $rowH
  Add-Rect $canvas $DOC_LEFT $tableTop $tableW $headerH (Rgb 230 236 245)
  Add-Rect $canvas $DOC_LEFT $totalTop $tableW $rowH (Rgb 245 247 250)

  $headerRuns = @(New-Run 'DANH SÁCH NGƯỜI THỪA KẾ' (Get-Font $SANS 30 'Bold') $INK)
  $headerLine = Measure-Runs $canvas $headerRuns
  $null = Add-Runs $canvas $headerRuns ($DOC_LEFT + 24) ($tableTop + ($headerH - $headerLine.Height) / 2) 'Left'
  for ($i = 0; $i -lt $heirs.Count; $i++) {
    $heir = $heirs[$i]
    $heirRuns = Get-FittedRuns $canvas {
      param($px)
      New-Run "$($heir.No) " (Get-Font $SANS $px) $INK
      New-Run $heir.Name (Get-Font $SANS $px 'Bold') $INK
      New-Run ' — CCCD ' (Get-Font $SANS $px) $INK
      New-Run $heir.NationalId (Get-Font $SANS $px 'Bold') $INK
      New-Run ' — Tỷ lệ hưởng ' (Get-Font $SANS $px) $INK
      New-Run $heir.Share (Get-Font $SANS $px 'Bold') $INK
    } 32 28 ($tableW - 48)
    $heirLine = Measure-Runs $canvas $heirRuns
    $null = Add-Runs $canvas $heirRuns ($DOC_LEFT + 24) ($tableTop + $headerH + $i * $rowH + ($rowH - $heirLine.Height) / 2) 'Left'
  }
  $totalRuns = @(
    (New-Run 'Tổng tỷ lệ: ' (Get-Font $SANS 32) $INK),
    (New-Run '100%' (Get-Font $SANS 32 'Bold') $INK)
  )
  $totalLine = Measure-Runs $canvas $totalRuns
  $null = Add-Runs $canvas $totalRuns ($DOC_LEFT + 24) ($totalTop + ($rowH - $totalLine.Height) / 2) 'Left'

  $pen = New-Object System.Drawing.Pen((Rgb 70 80 95), [float]2)
  $canvas.G.DrawRectangle($pen, [float]$DOC_LEFT, [float]$tableTop, [float]$tableW, [float]$tableH)
  $pen.Color = (Rgb 150 158 170)
  $pen.Width = 1.5
  for ($k = 0; $k -le $heirs.Count; $k++) {
    $ruleY = [float]($tableTop + $headerH + $k * $rowH)
    $canvas.G.DrawLine($pen, [float]$DOC_LEFT, $ruleY, [float]($DOC_LEFT + $tableW), $ruleY)
  }
  $pen.Dispose()
  $y = $tableTop + $tableH + 46

  $line = Add-Field $canvas 'Số công chứng:' $NotaryNumber $y

  # Notary signature block; the seal sits below the hint and overlaps the left of the signature line.
  $signX = 850
  $signTitle = Add-Runs $canvas @(New-Run 'CÔNG CHỨNG VIÊN' (Get-Font $SANS 32 'Bold') $INK) $signX ($line.Bottom + 44) 'Center'
  $signHint = Add-Runs $canvas @(New-Run '(Ký, ghi rõ họ tên và đóng dấu)' (Get-Font $SANS 28 'Italic') $LABEL_COLOR) $signX ($signTitle.Bottom + 10) 'Center'
  $stampR = 96
  $stampY = $signHint.Bottom + 22 + $stampR
  $signLineY = $stampY + 52
  Add-Line $canvas ($signX - 190) $signLineY ($signX + 190) $signLineY (Rgb 60 60 60) 2
  Add-Stamp $canvas ($signX - 80) $stampY $stampR

  Add-Footer $canvas ($DOC_H - 108)
  Save-Canvas $canvas $Id
}

#endregion

Write-Host "Rendering synthetic OCR samples into $OutDir"

New-BillImage -Id 'fake-bill-edited' -Status 'Giao dịch thành công' -StatusColor (Rgb 11 107 47) -Icon check -AmountDigits '500.000' -Edited -Rows @(
  @{ Label = 'Mã giao dịch:'; Value = 'TXN-FAKE-999999'; Edited = $true },
  @{ Label = 'Người nhận:'; Value = 'Quán Phở 24'; Edited = $false },
  @{ Label = 'Nội dung:'; Value = 'Thanh toan pho'; Edited = $false },
  @{ Label = 'Thời gian:'; Value = '14:32 26/11/2026'; Edited = $false }
)

New-BillImage -Id 'napas-timeout-bill' -Status 'Đang xử lý — NAPAS phản hồi chậm (mã 68)' -StatusColor (Rgb 138 75 0) -Icon clock -AmountDigits '320.000' -Rows @(
  @{ Label = 'Mã giao dịch:'; Value = 'TXN-NAPAS-TIMEOUT-881'; Edited = $false },
  @{ Label = 'Mã tham chiếu NAPAS:'; Value = 'NPS-881002'; Edited = $false },
  @{ Label = 'Người nhận:'; Value = 'Quán Phở 24'; Edited = $false },
  @{ Label = 'Thời gian:'; Value = '09:15 26/11/2026'; Edited = $false }
)

New-DeathCertificate

# 2026-11-19 -> 2026-12-07 = 18 days of public notice (>= 15, Điều 59 Luật Công chứng 2024).
New-NotarizedAgreement -Id 'notarized-estate-sample' -NotarizedDate '07/12/2026 (2026-12-07)' -NoticeDays '18 ngày' -NotaryNumber '1207/2026/VBTT'
# 2026-11-19 -> 2026-11-27 = 8 days: Phase 2 must be blocked (ERR_LEGAL_NOTICE_UNDER_15D).
New-NotarizedAgreement -Id 'notarized-estate-short-notice' -NotarizedDate '27/11/2026 (2026-11-27)' -NoticeDays '8 ngày' -NotaryNumber '2711/2026/VBTT'

foreach ($font in $fontCache.Values) { $font.Dispose() }
$TYPO.Dispose()
