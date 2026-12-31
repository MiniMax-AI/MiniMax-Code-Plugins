<#
.SYNOPSIS
  Visio COM renderer for the visio-research-figures Plugin.
.DESCRIPTION
  Consumes a "render plan" JSON file produced by the Plugin MCP server and draws it
  into a Visio drawing, then saves .vsdx and exports SVG / EMF (+ 300-600 DPI PNG).

  Coordinate system: INCHES, TOP-LEFT ORIGIN (x right, y down), matching SVG/PNG
  conventions. Visio natively uses a bottom-left origin, so Y is mirrored here.

  Everything is driven headlessly. The document is marked Saved before Close so no
  modal "save changes?" dialog can block the process.
#>
param(
  [string]$PlanPath = '',
  [Parameter(Mandatory = $true)][string]$VsdxPath,
  [string]$ResultPath = '',
  [string]$ExportSvg = '',
  [string]$ExportPng = '',
  [int]$PngDpi = 300,
  [string]$Mode = 'render'   # render | export
)

$ErrorActionPreference = 'Stop'
$script:App = $null
$script:Doc = $null

function Write-Result([hashtable]$obj) {
  if ([string]::IsNullOrWhiteSpace($ResultPath)) { return }
  $json = $obj | ConvertTo-Json -Depth 12 -Compress
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($ResultPath, $json, $enc)
}

function Get-ColorFormula([string]$hex, [string]$fallback) {
  if ([string]::IsNullOrWhiteSpace($hex)) { return $fallback }
  $h = $hex.Trim()
  if ($h.StartsWith('#')) { $h = $h.Substring(1) }
  if ($h.Length -ne 6 -or $h -notmatch '^[0-9A-Fa-f]{6}$') { return $fallback }
  $r = [Convert]::ToInt32($h.Substring(0, 2), 16)
  $g = [Convert]::ToInt32($h.Substring(2, 2), 16)
  $b = [Convert]::ToInt32($h.Substring(4, 2), 16)
  return "RGB($r,$g,$b)"
}

function Set-Cell($shape, [string]$cell, [string]$formula) {
  if ([string]::IsNullOrWhiteSpace($formula)) { return }
  try { $shape.CellsU($cell).FormulaU = $formula } catch { }
}

# Style objects arrive as PSCustomObject (ConvertFrom-Json), never as a hashtable.
function Get-StyleValue($style, [string]$key, $default) {
  if ($null -eq $style) { return $default }
  if ($style -is [System.Collections.IDictionary]) {
    if ($style.Contains($key)) {
      $v = $style[$key]
      if ($null -ne $v -and "$v" -ne '') { return $v }
    }
    return $default
  }
  $prop = $style.PSObject.Properties[$key]
  if ($null -ne $prop -and $null -ne $prop.Value -and "$($prop.Value)" -ne '') { return $prop.Value }
  return $default
}

function Set-TextStyle($shape, $style) {
  if ($null -eq $style) { return }
  $font = [string](Get-StyleValue $style 'font_family' 'Times New Roman')
  $sizePt = Get-StyleValue $style 'font_size_pt' 9
  $size = "$sizePt pt"
  $color = Get-ColorFormula ([string](Get-StyleValue $style 'color' '')) 'RGB(20,20,20)'
  $styleBits = 0
  if (Get-StyleValue $style 'bold' $false) { $styleBits = $styleBits + 1 }
  if (Get-StyleValue $style 'italic' $false) { $styleBits = $styleBits + 2 }
  Set-Cell $shape 'Char.Size' $size
  # Visio only honours a literal font name when it is wrapped in FONT(...).
  # A bare '"Times New Roman"' formula is stored but silently ignored on export.
  Set-Cell $shape 'Char.Font' ('FONT("' + $font.Replace('"', '') + '")')
  Set-Cell $shape 'Char.Color' $color
  Set-Cell $shape 'Char.Style' "$styleBits"
  $align = [string](Get-StyleValue $style 'align' 'center')
  $hMap = @{ 'left' = 0; 'center' = 1; 'right' = 2 }
  $vMap = @{ 'top' = 0; 'middle' = 1; 'bottom' = 2 }
  if ($hMap.ContainsKey($align)) { Set-Cell $shape 'Para.HorzAlign' "$($hMap[$align])" }
  $valign = [string](Get-StyleValue $style 'valign' '')
  if ($vMap.ContainsKey($valign)) { Set-Cell $shape 'VerticalAlign' "$($vMap[$valign])" }
}

function Set-Fill($shape, $style, [bool]$noFill) {
  if ($noFill) {
    Set-Cell $shape 'FillPattern' '0'
    return
  }
  $fill = Get-ColorFormula ([string](Get-StyleValue $style 'fill' '')) ''
  if ($fill) {
    Set-Cell $shape 'FillForegnd' $fill
    Set-Cell $shape 'FillPattern' '1'
    $trans = Get-StyleValue $style 'fill_transparency_pct' $null
    if ($null -ne $trans) { Set-Cell $shape 'FillForegndTrans' "$trans%" }
  }
}

function Set-Stroke($shape, $style, [bool]$noStroke) {
  if ($noStroke) {
    Set-Cell $shape 'LinePattern' '0'
    return
  }
  $stroke = Get-ColorFormula ([string](Get-StyleValue $style 'stroke' '')) ''
  if ($stroke) { Set-Cell $shape 'LineColor' $stroke }
  $weightPt = Get-StyleValue $style 'stroke_width_pt' 1
  Set-Cell $shape 'LineWeight' "$weightPt pt"
  Set-Cell $shape 'LinePattern' '1'
}

function Set-Label($shape, [string]$text, $style) {
  if ([string]::IsNullOrWhiteSpace($text)) { return }
  # Visio expects CRLF line breaks inside a shape's text.
  $normalized = $text -replace "`r`n", "`n"
  $normalized = $normalized -replace "`n", "`r`n"
  $shape.Text = $normalized
  Set-TextStyle $shape $style
}

try {
  $script:App = New-Object -ComObject Visio.Application
  $script:App.Visible = $false
  $script:App.ScreenUpdating = $false

  if ($Mode -eq 'export') {
    # --- export an existing .vsdx -------------------------------------------
    if (-not (Test-Path -LiteralPath $VsdxPath)) { throw "vsdx not found: $VsdxPath" }
    $script:Doc = $script:App.Documents.Open($VsdxPath)
    $page = $script:Doc.Pages.Item(1)
  } else {
    # --- render a plan ------------------------------------------------------
    if ([string]::IsNullOrWhiteSpace($PlanPath) -or -not (Test-Path -LiteralPath $PlanPath)) {
      throw "render plan not found: $PlanPath"
    }
    $plan = Get-Content -LiteralPath $PlanPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $script:Doc = $script:App.Documents.Add('')
    $page = $script:Doc.Pages.Item(1)

    $canvas = $plan.canvas
    $cw = 7.0; $ch = 4.0
    if ($null -ne $canvas) {
      if ($canvas.PSObject.Properties.Name -contains 'width_in' -and $canvas.width_in) { $cw = [double]$canvas.width_in }
      if ($canvas.PSObject.Properties.Name -contains 'height_in' -and $canvas.height_in) { $ch = [double]$canvas.height_in }
    }
    Set-Cell $page.PageSheet 'PageWidth' "$cw in"
    Set-Cell $page.PageSheet 'PageHeight' "$ch in"

    $shapeCount = 0
    foreach ($p in $plan.primitives) {
      $type = $p.type
      $style = $p.style
      switch ($type) {
        'rect' {
          $x = [double]$p.x; $y = [double]$p.y; $w = [double]$p.w; $h = [double]$p.h
          $vy1 = $ch - $y - $h; $vy2 = $ch - $y
          $shape = $page.DrawRectangle($x, $vy1, ($x + $w), $vy2)
          Set-Fill $shape $style ($false)
          Set-Stroke $shape $style ($false)
          $radius = [double](Get-StyleValue $style 'radius_in' 0)
          if ($radius -gt 0) {
            $maxR = [Math]::Min($w, $h) / 2.0
            $r = [Math]::Min($radius, $maxR)
            Set-Cell $shape 'Rounding' "$r in"
          }
          if ($p.PSObject.Properties.Name -contains 'name' -and $p.name) { try { $shape.NameU = [string]$p.name } catch { } }
          Set-Label $shape ([string]$p.label) $style
          $shapeCount++
        }
        'ellipse' {
          $x = [double]$p.x; $y = [double]$p.y; $w = [double]$p.w; $h = [double]$p.h
          $vy1 = $ch - $y - $h; $vy2 = $ch - $y
          $shape = $page.DrawOval($x, $vy1, ($x + $w), $vy2)
          Set-Fill $shape $style ($false)
          Set-Stroke $shape $style ($false)
          if ($p.PSObject.Properties.Name -contains 'name' -and $p.name) { try { $shape.NameU = [string]$p.name } catch { } }
          Set-Label $shape ([string]$p.label) $style
          $shapeCount++
        }
        'diamond' {
          $x = [double]$p.x; $y = [double]$p.y; $w = [double]$p.w; $h = [double]$p.h
          $pts = [double[]]@(($x + $w / 2), $y, ($x + $w), ($y + $h / 2), ($x + $w / 2), ($y + $h), $x, ($y + $h / 2))
          $vis = [double[]]::new($pts.Length)
          for ($i = 0; $i -lt $pts.Length; $i += 2) {
            $vis[$i] = $pts[$i]
            $vis[$i + 1] = $ch - $pts[$i + 1]
          }
          $shape = $page.DrawPolyline($vis, 1)
          Set-Fill $shape $style ($false)
          Set-Stroke $shape $style ($false)
          Set-Label $shape ([string]$p.label) $style
          $shapeCount++
        }
        'text' {
          $x = [double]$p.x; $y = [double]$p.y; $w = [double]$p.w; $h = [double]$p.h
          $vy1 = $ch - $y - $h; $vy2 = $ch - $y
          $shape = $page.DrawRectangle($x, $vy1, ($x + $w), $vy2)
          Set-Cell $shape 'FillPattern' '0'
          Set-Cell $shape 'LinePattern' '0'
          if ($p.PSObject.Properties.Name -contains 'name' -and $p.name) { try { $shape.NameU = [string]$p.name } catch { } }
          Set-Label $shape ([string]$p.label) $style
          $shapeCount++
        }
        'polyline' {
          $raw = @($p.points)
          $pts = [double[]]::new($raw.Count)
          for ($i = 0; $i -lt $raw.Count; $i++) { $pts[$i] = [double]$raw[$i] }
          $vis = [double[]]::new($pts.Length)
          for ($i = 0; $i -lt $pts.Count; $i += 2) {
            $vis[$i] = $pts[$i]
            $vis[$i + 1] = $ch - $pts[$i + 1]
          }
          $shape = $page.DrawPolyline($vis, 0)
          $stroke = Get-ColorFormula ([string](Get-StyleValue $style 'stroke' '')) 'RGB(60,60,60)'
          Set-Cell $shape 'LineColor' $stroke
          $weightPt = Get-StyleValue $style 'stroke_width_pt' 1
          Set-Cell $shape 'LineWeight' "$weightPt pt"
          $dash = if (Get-StyleValue $style 'dashed' $false) { '2' } else { '1' }
          Set-Cell $shape 'LinePattern' $dash
          if ((Get-StyleValue $style 'arrow' $true) -ne $false) {
            Set-Cell $shape 'EndArrow' '13'
          }
          if ($p.PSObject.Properties.Name -contains 'name' -and $p.name) { try { $shape.NameU = [string]$p.name } catch { } }
          $shapeCount++
        }
        'line' {
          $raw = @($p.points)
          $pts = [double[]]::new($raw.Count)
          for ($i = 0; $i -lt $raw.Count; $i++) { $pts[$i] = [double]$raw[$i] }
          $x1 = $pts[0]; $y1 = $ch - $pts[1]; $x2 = $pts[2]; $y2 = $ch - $pts[3]
          $shape = $page.DrawLine($x1, $y1, $x2, $y2)
          $stroke = Get-ColorFormula ([string](Get-StyleValue $style 'stroke' '')) 'RGB(60,60,60)'
          Set-Cell $shape 'LineColor' $stroke
          $weightPt = Get-StyleValue $style 'stroke_width_pt' 1
          Set-Cell $shape 'LineWeight' "$weightPt pt"
          $dash = if (Get-StyleValue $style 'dashed' $false) { '2' } else { '1' }
          Set-Cell $shape 'LinePattern' $dash
          if ((Get-StyleValue $style 'arrow' $true) -ne $false) {
            Set-Cell $shape 'EndArrow' '13'
          }
          $shapeCount++
        }
        default { }
      }
    }

    $vsdxDir = Split-Path -Parent $VsdxPath
    if ($vsdxDir -and -not (Test-Path -LiteralPath $vsdxDir)) { New-Item -ItemType Directory -Path $vsdxDir -Force | Out-Null }
    $script:Doc.SaveAs($VsdxPath)
  }

  # --- exports ---------------------------------------------------------------
  $emfPath = ''
  if ($ExportSvg -or $ExportPng) {
    $emfPath = [System.IO.Path]::GetTempFileName() + '.emf'
    $page.Export($emfPath)
  }
  if ($ExportSvg) {
    $svgDir = Split-Path -Parent $ExportSvg
    if ($svgDir -and -not (Test-Path -LiteralPath $svgDir)) { New-Item -ItemType Directory -Path $svgDir -Force | Out-Null }
    $page.Export($ExportSvg)
  }
  if ($ExportPng) {
    $pngDir = Split-Path -Parent $ExportPng
    if ($pngDir -and -not (Test-Path -LiteralPath $pngDir)) { New-Item -ItemType Directory -Path $pngDir -Force | Out-Null }
    Add-Type -AssemblyName System.Drawing
    $pageW = [double]$page.PageSheet.CellsU('PageWidth').ResultIU
    $pageH = [double]$page.PageSheet.CellsU('PageHeight').ResultIU
    $pxW = [int][Math]::Round($pageW * $PngDpi)
    $pxH = [int][Math]::Round($pageH * $PngDpi)
    if ($pxW -lt 1) { $pxW = 1 }
    if ($pxH -lt 1) { $pxH = 1 }
    $emf = [System.Drawing.Imaging.Metafile]::FromFile($emfPath)
    $bmp = New-Object System.Drawing.Bitmap($pxW, $pxH)
    $bmp.SetResolution($PngDpi, $PngDpi)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::White)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($emf, (New-Object System.Drawing.Rectangle(0, 0, $pxW, $pxH)))
    $g.Dispose()
    $bmp.Save($ExportPng, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    $emf.Dispose()
  }
  if ($emfPath -and (Test-Path -LiteralPath $emfPath)) { Remove-Item -LiteralPath $emfPath -Force -ErrorAction SilentlyContinue }

  $result = @{ ok = $true; vsdx = $VsdxPath; svg = $ExportSvg; png = $ExportPng; png_dpi = $PngDpi }
  Write-Result $result
  Write-Output ($result | ConvertTo-Json -Depth 6 -Compress)
}
catch {
  $err = @{ ok = $false; error = $_.Exception.Message }
  Write-Result $err
  Write-Output ($err | ConvertTo-Json -Depth 6 -Compress)
  exit 1
}
finally {
  if ($script:Doc) { try { $script:Doc.Saved = $true; $script:Doc.Close() } catch { } }
  if ($script:App) { try { $script:App.Quit() } catch { } }
}
