# 卸载 7×24 采集器的计划任务并结束正在运行的采集器进程（保留数据目录）。
# 需要以“管理员身份”运行 PowerShell：
#   powershell -ExecutionPolicy Bypass -File .\uninstall-task.ps1
param(
  [string]$TaskName = "MiniMaxLinuxServerMonitor"
)
$ErrorActionPreference = "Continue"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Error "请用“以管理员身份运行”的 PowerShell 执行本脚本。"
}

& schtasks.exe /End /TN $TaskName 2>$null | Out-Null
& schtasks.exe /Delete /TN $TaskName /F 2>$null | Out-Null
Write-Host "已删除计划任务：$TaskName"

$lock = Join-Path $env:ProgramData "MiniMaxLinuxMonitor\collector.lock"
if (Test-Path $lock) {
  try {
    $info = Get-Content $lock -Raw | ConvertFrom-Json
    if ($info.pid) {
      Stop-Process -Id ([int]$info.pid) -Force -ErrorAction SilentlyContinue
      Write-Host "已结束采集器进程 pid=$($info.pid)"
    }
  } catch {
    Write-Host "未能读取 $lock（可能采集器未在运行）。"
  }
}
Write-Host "历史数据仍保留在 $env:ProgramData\MiniMaxLinuxMonitor，如需删除请手动删除该目录。"
