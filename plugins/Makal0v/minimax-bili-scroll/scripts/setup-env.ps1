# setup-env.ps1 — 给 bili-scroll 插件准备独立的 Python 环境（venv + faster-whisper + Whisper small 模型（不含抽帧用的 Pillow））
# 用法:  powershell -ExecutionPolicy Bypass -File scripts\setup-env.ps1
# 可选环境变量: BILI_SCROLL_DATA (默认 $env:USERPROFILE\.minimax\bili-scroll)
#               BILI_SETUP_PYTHON (指定一个现成的 python.exe，跳过自动查找/下载)
#               BILI_SETUP_FORCE_DOWNLOAD=1 (跳过本机 Python 检测，强制直连下载官方安装包)
$ErrorActionPreference = "Stop"
$data = if ($env:BILI_SCROLL_DATA) { $env:BILI_SCROLL_DATA } else { Join-Path $env:USERPROFILE ".minimax\bili-scroll" }
$venv = Join-Path $data "venv"
$venvPy = Join-Path $venv "Scripts\python.exe"
$modelDir = Join-Path $data "models\faster-whisper-small"
$pyDir = Join-Path $data "python"
$py = Join-Path $pyDir "python.exe"
New-Item -ItemType Directory -Force -Path $data, $modelDir | Out-Null

if (-not (Test-Path $venvPy)) {
  # 1) 找现成的 Python 3.10 - 3.12
  $found = $null
  if ($env:BILI_SETUP_PYTHON -and (Test-Path $env:BILI_SETUP_PYTHON)) { $found = $env:BILI_SETUP_PYTHON }
  if ($env:BILI_SETUP_FORCE_DOWNLOAD -eq "1") { $found = "" }
  if (-not $found -and $env:BILI_SETUP_FORCE_DOWNLOAD -ne "1") {
    $cands = @()
    foreach ($p in @("py -3.12", "py -3.11", "py -3", "python")) {
      if ($p.StartsWith("py ")) {
        $v = $p.Substring(3)
        try { $c = & py $v -c "import sys; print(sys.executable)" 2>$null; if ($LASTEXITCODE -eq 0 -and $c) { $cands += (($c | Select-Object -First 1).Trim()) } } catch {}
      } else {
        try { $c = & python -c "import sys; print(sys.executable)" 2>$null; if ($LASTEXITCODE -eq 0 -and $c) { $cands += (($c | Select-Object -First 1).Trim()) } } catch {}
      }
    }
    foreach ($c in ($cands | Select-Object -Unique)) {
      if (-not (Test-Path $c)) { continue }
      try {
        $ver = & $c -c "import sys; print(sys.version_info[0]*100+sys.version_info[1])" 2>$null
        if ($LASTEXITCODE -eq 0 -and $ver -and [int]$ver -ge 310 -and [int]$ver -le 312) { $found = $c; break }
      } catch {}
    }
  }
  # 2) 没有可用的 Python ⇒ 直连下载官方安装包（Python 3.12.10，按用户安装，不需要管理员）
  if (-not $found) {
    $url = "https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe"
    $exe = Join-Path $env:TEMP "python-3.12.10-amd64.exe"
    Write-Host "[setup] 未找到 Python，直连下载: $url"
    Invoke-WebRequest -Uri $url -OutFile $exe -UseBasicParsing
    Write-Host "[setup] 静默安装到: $pyDir"
    Start-Process -FilePath $exe -ArgumentList "/quiet", "InstallAllUsers=0", "PrependPath=0", "Include_test=0", "Include_launcher=0", "TargetDir=$pyDir" -Wait
    if (-not (Test-Path $py)) {
      # 本机可能已经装过同版本 Python：官方安装器会跳过（WixBundleInstalled=1）⇒ 兜底找现成的
      $alt = @()
      try { $c = & py -3.12 -c "import sys; print(sys.executable)" 2>$null; if ($c) { $alt += ($c | Select-Object -First 1).Trim() } } catch {}
      try { $c = & python -c "import sys; print(sys.executable)" 2>$null; if ($c) { $alt += ($c | Select-Object -First 1).Trim() } } catch {}
      $alt += (Join-Path $env:LOCALAPPDATA "Programs\Python\Python312\python.exe")
      $alt += (Join-Path $env:LOCALAPPDATA "Python\Python312\python.exe")
      foreach ($c in ($alt | Select-Object -Unique)) { if ($c -and (Test-Path $c)) { $found = $c; break } }
      if (-not $found) { throw "Python 安装后未找到: $py（本机可能已装过同版本；可设 BILI_SETUP_PYTHON 指向现成的 python.exe）" }
    } else { $found = $py }
  }
  Write-Host "[setup] 创建 venv: $venv"
  & $found -m venv $venv
  if (-not (Test-Path $venvPy)) { throw "venv 创建失败: $venvPy" }
  Write-Host "[setup] 安装依赖: faster-whisper qrcode av==16.1.0（不含抽帧用的 Pillow；抽帧默认关闭，需要时运行 enable-frames.ps1）"
  & $venvPy -m pip install --disable-pip-version-check --no-warn-script-location faster-whisper qrcode "av==16.1.0"
  if ($LASTEXITCODE -ne 0) { throw "pip 安装失败" }
} else {
  Write-Host "[setup] venv 已存在: $venv"
}

# 3) 下载 Whisper small 模型（缺哪个下哪个；先 HuggingFace 官方，失败再试 hf-mirror）
$files = @("config.json", "tokenizer.json", "vocabulary.txt", "model.bin")
foreach ($f in $files) {
  $out = Join-Path $modelDir $f
  if ((Test-Path $out) -and ((Get-Item $out).Length -gt 0)) { continue }
  $ok = $false
  foreach ($hostUrl in @("https://huggingface.co", "https://hf-mirror.com")) {
    $u = "$hostUrl/Systran/faster-whisper-small/resolve/main/$f"
    try {
      Write-Host "[setup] 下载模型文件: $u"
      Invoke-WebRequest -Uri $u -OutFile $out -UseBasicParsing
      if ((Get-Item $out).Length -gt 0) { $ok = $true; break }
    } catch { Write-Host "[setup] 失败，换下一个源: $($_.Exception.Message)" }
  }
  if (-not $ok) { throw "模型文件下载失败: $f" }
}
Write-Host "[setup] 完成。venv: $venv"
Write-Host "[setup] model: $modelDir"
