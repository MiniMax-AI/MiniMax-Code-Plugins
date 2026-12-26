# enable-frames.ps1 — 启用抽帧：安装 Pillow 并写入 config.json {"frames": true}
# ⚠️ 使用前请先征得用户同意（要下载 Pillow 依赖并启用抽帧功能）
# 用法: powershell -ExecutionPolicy Bypass -File scripts\enable-frames.ps1
$ErrorActionPreference = "Stop"
$data = if ($env:BILI_SCROLL_DATA) { $env:BILI_SCROLL_DATA } else { Join-Path $env:USERPROFILE ".minimax\bili-scroll" }
$venvPy = Join-Path $data "venv\Scripts\python.exe"
$cfgPath = Join-Path $data "config.json"
New-Item -ItemType Directory -Force -Path $data | Out-Null
if (-not (Test-Path $venvPy)) { throw "缺少插件 venv: $venvPy（先运行 scripts\setup-env.ps1）" }
Write-Host "[enable-frames] 安装 Pillow ..."
& $venvPy -m pip install --disable-pip-version-check --no-warn-script-location pillow
if ($LASTEXITCODE -ne 0) { throw "pip install pillow 失败" }
$cfg = @{}
if (Test-Path $cfgPath) { try { $c = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $c.PSObject.Properties) { $cfg[$p.Name] = $p.Value } } catch {} }
$cfg["frames"] = $true
$cfg | ConvertTo-Json -Depth 5 | Set-Content -Path $cfgPath -Encoding UTF8
Write-Host "[enable-frames] 已启用：$cfgPath 写入 frames=true"
Write-Host "[enable-frames] 重启/重载插件（或开新会话）后 bili_video_frames 才会出现"
