<#
.SYNOPSIS
  Lists Microsoft Visio stencil files installed on this machine, and optionally the
  master shapes inside selected stencils.
.DESCRIPTION
  Used by the visio-figures MCP server. Stencils are .vssx files under
  "<Office root>\Visio Content\<locale>\". Master names follow the Visio UI
  language of this installation (Chinese on a zh-CN system).

  -StencilNames  optional comma-separated stencil file names to expand into masters
  -Filter        optional case-insensitive substring applied to stencil file names
#>
param(
  [Parameter(Mandatory = $true)][string]$ResultPath,
  [string]$StencilNames = '',
  [string]$Filter = ''
)

$ErrorActionPreference = 'Continue'
$app = $null

function Find-OfficeRoot {
  $candidates = @(
    (Join-Path $env:ProgramFiles 'Microsoft Office\root\Office16'),
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Office\root\Office16')
  )
  foreach ($c in $candidates) {
    if (Test-Path -LiteralPath (Join-Path $c 'Visio Content')) { return $c }
  }
  return $null
}

try {
  $officeRoot = Find-OfficeRoot
  if (-not $officeRoot) { throw 'Microsoft Office Visio content directory not found.' }
  $contentRoot = Join-Path $officeRoot 'Visio Content'

  $allFiles = @(Get-ChildItem -LiteralPath $contentRoot -Recurse -Filter '*.vssx' -ErrorAction SilentlyContinue)
  $stencilFiles = @()
  foreach ($f in $allFiles) {
    $stencilFiles += [pscustomobject]@{
      stencil = $f.BaseName
      file    = $f.FullName
      locale  = $f.Directory.Name
    }
  }

  $filter = if ($Filter) { $Filter.ToLowerInvariant() } else { '' }
  $selected = @($stencilFiles)
  if ($filter) {
    $selected = @($stencilFiles | Where-Object { $_.stencil.ToLowerInvariant().Contains($filter) })
  }

  $expand = @()
  if (-not [string]::IsNullOrWhiteSpace($StencilNames)) {
    $wanted = @($StencilNames -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $expand = @($stencilFiles | Where-Object { $wanted -contains $_.stencil })
  }

  $masters = @()
  if ($expand.Count -gt 0) {
    $app = New-Object -ComObject Visio.Application
    $app.Visible = $false
    foreach ($s in $expand) {
      try {
        $st = $app.Documents.Open($s.file)
        foreach ($m in $st.Masters) {
          $masters += [pscustomobject]@{
            stencil = $s.stencil
            master  = [string]$m.Name
          }
        }
        $st.Saved = $true
        $st.Close()
      } catch {
        # A single unreadable stencil must not fail the whole listing.
      }
    }
  }

  $payload = @{
    ok        = $true
    total     = $stencilFiles.Count
    count     = $selected.Count
    stencils  = @($selected | ForEach-Object { @{ stencil = $_.stencil; locale = $_.locale } })
    masters   = $masters
  }
  $json = $payload | ConvertTo-Json -Depth 8 -Compress
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($ResultPath, $json, $enc)
  Write-Output $json
}
catch {
  $payload = @{ ok = $false; error = $_.Exception.Message }
  $json = $payload | ConvertTo-Json -Depth 6 -Compress
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($ResultPath, $json, $enc)
  Write-Output $json
  exit 1
}
finally {
  if ($app) { try { $app.Quit() } catch { } }
}
