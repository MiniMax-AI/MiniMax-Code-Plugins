# 安装 7×24 采集器的 Windows 计划任务（开机启动、SYSTEM 账户、无需登录桌面）。
# 需要以“管理员身份”运行 PowerShell：
#   powershell -ExecutionPolicy Bypass -File .\install-task.ps1
# 可选参数：
#   -NodePath "C:\Program Files\nodejs\node.exe"   指定启动采集器的 node.exe
#   -TaskName "MiniMaxLinuxServerMonitor"           计划任务名称
param(
  [string]$NodePath = "",
  [string]$TaskName = "MiniMaxLinuxServerMonitor"
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Error "请用“以管理员身份运行”的 PowerShell 执行本脚本。"
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$collector = Join-Path $here "collector.mjs"
if (-not (Test-Path $collector)) { Write-Error "找不到 $collector" }

function Find-Node {
  if ($NodePath -and (Test-Path $NodePath)) { return $NodePath }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return $cmd.Source }
  $candidates = @(
    "$env:ProgramFiles\nodejs\node.exe",
    "${env:ProgramFiles(x86)}\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
  )
  if (Test-Path "$env:LOCALAPPDATA\nvm") {
    $latest = Get-ChildItem "$env:LOCALAPPDATA\nvm" -Directory -Filter "v*" -ErrorAction SilentlyContinue |
      Sort-Object Name -Descending | Select-Object -First 1
    if ($latest) { $candidates += (Join-Path $latest.FullName "node.exe") }
  }
  foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
  return $null
}

$node = Find-Node
if (-not $node) { Write-Error "未找到 node.exe，请用 -NodePath 指定（需要 Node.js 22 或更高版本）。" }
Write-Host "使用 Node: $node"
$ver = & $node --version
Write-Host "Node 版本: $ver"

$dataDir = Join-Path $env:ProgramData "MiniMaxLinuxMonitor"
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

# 收紧数据目录权限：只有 SYSTEM、管理员、当前用户可读写（数据库里存有加密后的登录口令）。
$grantUsers = @("SYSTEM", "Administrators", "$env:USERDOMAIN\$env:USERNAME")
$aclArgs = @($dataDir, "/inheritance:r", "/grant:r", "SYSTEM:(OI)(CI)F", "Administrators:(OI)(CI)F")
if ($env:USERNAME) { $aclArgs += @("/grant:r", "$($env:USERNAME):(OI)(CI)F") }
& icacls.exe @aclArgs | Out-Null

$tr = '"' + $node + '" "' + $collector + '"'
Write-Host "计划任务命令: $tr"
& schtasks.exe /Create /TN $TaskName /TR $tr /SC ONSTART /RU SYSTEM /RL HIGHEST /F | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Error "创建计划任务失败（schtasks 退出码 $LASTEXITCODE）。" }

# 立即启动一次（若没有正在运行的采集器）。
& schtasks.exe /Run /TN $TaskName | Out-Null
Write-Host ""
Write-Host "已安装并启动计划任务：$TaskName"
Write-Host "  - 触发：Windows 启动时（SYSTEM 账户，无需登录）"
Write-Host "  - 数据目录：$dataDir"
Write-Host "  - 采集间隔在插件面板设置（默认 300 秒）"
Write-Host "  - 日志：$dataDir\collector.log"
Write-Host ""
Write-Host "查看状态： schtasks /Query /TN $TaskName /V /FO LIST"
Write-Host "卸载：     powershell -ExecutionPolicy Bypass -File .\uninstall-task.ps1"
