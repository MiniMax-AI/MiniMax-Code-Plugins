# login-qr.ps1 — 弹窗显示 B 站登录二维码；扫码确认后弹窗自动关闭并保存凭证（供 Agent 在一轮内等待/自动继续）
# 用法: pwsh -NoProfile -ExecutionPolicy Bypass -File "<插件目录>\scripts\login-qr.ps1" [-TimeoutSec 300]
#   成功: 退出码 0，stdout 输出 LOGIN_SUCCESS；超时: LOGIN_TIMEOUT（二维码过期会自动刷新，不会提前退出）
param([int]$TimeoutSec = 300)
$ErrorActionPreference = "Stop"
$data = if ($env:BILI_SCROLL_DATA) { $env:BILI_SCROLL_DATA } else { Join-Path $env:USERPROFILE ".minimax\bili-scroll" }
$scriptRoot = $PSScriptRoot
$py = Join-Path $data "venv\Scripts\python.exe"
$UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
$hdr = @{ "User-Agent" = $UA; "Referer" = "https://www.bilibili.com/" }

$gen = Invoke-RestMethod -Uri "https://passport.bilibili.com/x/passport-login/web/qrcode/generate" -Headers $hdr -TimeoutSec 20
if ($gen.code -ne 0) { Write-Output ("LOGIN_ERROR 生成二维码失败: " + $gen.message); exit 1 }
$key = [string]$gen.data.qrcode_key
$url = [string]$gen.data.url

$loginDir = Join-Path $data "login"
New-Item -ItemType Directory -Force -Path $loginDir | Out-Null
Get-ChildItem $loginDir -Filter "qr_*.png" -ErrorAction SilentlyContinue | ForEach-Object { try { [IO.File]::Delete($_.FullName) } catch {} }
$png = Join-Path $loginDir ("qr_" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ".png")
& $py (Join-Path $scriptRoot "qr_png.py") $url $png
if (-not (Test-Path $png)) { Write-Output "LOGIN_ERROR 二维码图片生成失败"; exit 1 }

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
$script:win = New-Object System.Windows.Window
$script:win.Title = "B 站扫码登录"
$script:win.Width = 400; $script:win.Height = 480
$script:win.WindowStartupLocation = "CenterScreen"; $script:win.Topmost = $true; $script:win.ResizeMode = "NoResize"
$sp = New-Object System.Windows.Controls.StackPanel; $sp.Margin = "16"
$img = New-Object System.Windows.Controls.Image; $img.Width = 340; $img.Height = 340; $img.Stretch = "Uniform"
$bi = New-Object System.Windows.Media.Imaging.BitmapImage; $bi.BeginInit(); $bi.CacheOption = "OnLoad"; $bi.UriSource = [Uri]$png; $bi.EndInit()
$img.Source = $bi; [void]$sp.Children.Add($img)
$script:img = $img; $script:curPng = $png; $script:loginDir = $loginDir; $script:py = $py; $script:scriptRoot = $scriptRoot
$script:tb = New-Object System.Windows.Controls.TextBlock
$script:tb.Text = "请用 B 站 App 扫码，并在手机上确认登录"; $script:tb.TextAlignment = "Center"; $script:tb.Margin = "10,8,0,0"; $script:tb.FontSize = 14; $script:tb.TextWrapping = "Wrap"
[void]$sp.Children.Add($script:tb)
$script:win.Content = $sp

$script:key = $key; $script:dataDir = $data; $script:hdr = $hdr
$script:result = "timeout"; $script:done = $false
$script:deadline = (Get-Date).AddSeconds($TimeoutSec)
$script:timer = New-Object System.Windows.Threading.DispatcherTimer
$script:timer.Interval = [TimeSpan]::FromSeconds(2)
$script:timer.Add_Tick({
  if ($script:done) { return }
  try {
    $resp = Invoke-WebRequest -Uri ("https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=" + $script:key + "&source=main-fe-header") -Headers $script:hdr -TimeoutSec 10
    $r = $resp.Content | ConvertFrom-Json
    $code = $r.data.code
    if ($code -eq 0) {
      $u = [string]$r.data.url
      $sc = ""
      try { $sc = ($resp.Headers["Set-Cookie"] -join "; ") } catch {}
      $sess = ""; $jct = ""; $uid = ""
      if ($u -match 'SESSDATA=([^&]+)') { $sess = [Uri]::UnescapeDataString($Matches[1]) }
      if ($u -match 'bili_jct=([^&]+)') { $jct = [Uri]::UnescapeDataString($Matches[1]) }
      if ($u -match 'DedeUserID=([^&]+)') { $uid = [Uri]::UnescapeDataString($Matches[1]) }
      if (-not $sess -and $sc -match 'SESSDATA=([^;]+)') { $sess = [Uri]::UnescapeDataString($Matches[1].Trim()) }
      if (-not $jct -and $sc -match 'bili_jct=([^;]+)') { $jct = [Uri]::UnescapeDataString($Matches[1].Trim()) }
      if (-not $uid -and $sc -match 'DedeUserID=([^;]+)') { $uid = [Uri]::UnescapeDataString($Matches[1].Trim()) }
      if (-not $sess -or -not $jct) { try { Add-Content -Path (Join-Path $script:dataDir "login\popup.log") -Value ((Get-Date).ToString("HH:mm:ss") + " ERR no cookie parsed scLen=" + $sc.Length) } catch {}; throw "解析登录结果失败" }
      $buvid3 = ""
      try { $spi = Invoke-RestMethod -Uri "https://api.bilibili.com/x/frontend/finger/spi" -Headers $script:hdr -TimeoutSec 10; $buvid3 = [string]$spi.data.b_3 } catch {}
      $obj = [ordered]@{ sessdata = $sess; bili_jct = $jct; buvid3 = $buvid3; dedeuserid = $uid }
      $outFile = Join-Path $script:dataDir "bili_credential.json"
      ($obj | ConvertTo-Json) | Set-Content -Path $outFile -Encoding UTF8
      $script:result = "success"; $script:done = $true; $script:timer.Stop(); $script:win.Close()
    } elseif ($code -eq 86090) { $script:tb.Text = "已扫码，请在手机上确认登录…" }
    elseif ($code -eq 86038) {
      try {
        $g2 = Invoke-RestMethod -Uri "https://passport.bilibili.com/x/passport-login/web/qrcode/generate" -Headers $script:hdr -TimeoutSec 10
        if ($g2.code -eq 0) {
          $newKey = [string]$g2.data.qrcode_key
          $newPng = Join-Path $script:loginDir ("qr_" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ".png")
          & $script:py (Join-Path $script:scriptRoot "qr_png.py") ([string]$g2.data.url) $newPng
          if (Test-Path $newPng) {
            $nb = New-Object System.Windows.Media.Imaging.BitmapImage; $nb.BeginInit(); $nb.CacheOption = "OnLoad"; $nb.UriSource = [Uri]$newPng; $nb.EndInit()
            $script:img.Source = $nb
            try { [IO.File]::Delete($script:curPng) } catch {}
            $script:curPng = $newPng
            $script:key = $newKey
            $script:tb.Text = "二维码已刷新，请用 B 站 App 扫码并确认登录"
          }
        }
      } catch {}
    }
  } catch { try { Add-Content -Path (Join-Path $script:dataDir "login\popup.log") -Value ((Get-Date).ToString("HH:mm:ss") + " ERR " + $_.Exception.Message) } catch {} }
  if (-not $script:done -and (Get-Date) -gt $script:deadline) { $script:result = "timeout"; $script:done = $true; $script:timer.Stop(); $script:win.Close() }
})
$script:timer.Start()
[void]$script:win.ShowDialog()
$script:timer.Stop()
Write-Output ("LOGIN_" + $script:result.ToUpper())
if ($script:result -eq "success") { exit 0 } else { exit 1 }
