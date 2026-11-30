#requires -Version 5.1
# British Flow Through — 一键启动脚本（Windows PowerShell）
# 用法：右键「使用 PowerShell 运行」，或在项目根目录执行  .\start.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here

Write-Host "== British Flow Through 启动器 ==" -ForegroundColor Cyan

# 1. 定位 Node 与 pnpm（优先系统安装，其次回退到本机内置运行时）
$nodeExe = $null
$pnpmJs = $null
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeExe = $nodeCmd.Source
    Write-Host "使用系统 Node: $nodeExe"
} else {
    $cand = 'C:\Users\21341\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
    $candPnpm = 'C:\Users\21341\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
    if (Test-Path $cand) {
        $nodeExe = $cand; $pnpmJs = $candPnpm
        Write-Host "使用内置 Node: $nodeExe" -ForegroundColor Yellow
    }
}
if (-not $nodeExe) {
    Write-Host "未找到 Node.js。请先安装 Node 20 及以上版本（https://nodejs.org），再运行本脚本。" -ForegroundColor Red
    exit 1
}
$pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue

function Run-Pnpm([string[]]$a) {
    if ($pnpmCmd) { & $pnpmCmd.Source @a }
    elseif ($pnpmJs) { & $nodeExe $pnpmJs @a }
    else { throw '未找到 pnpm，请先 npm i -g pnpm' }
}

# 2. 安装依赖
if (-not (Test-Path (Join-Path $here 'node_modules'))) {
    Write-Host "首次运行，安装依赖中…" -ForegroundColor Cyan
    Run-Pnpm @('install', '--registry', 'https://registry.npmmirror.com')
}

# 3. 构建前端（若未构建）
if (-not (Test-Path (Join-Path $here 'web\dist\index.html'))) {
    Write-Host "构建前端…" -ForegroundColor Cyan
    Run-Pnpm @('-C', 'web', 'build')
}

# 4. 灌入词库（首次）
Write-Host "检查/灌入词库…" -ForegroundColor Cyan
& $nodeExe (Join-Path $here 'scripts\seed_db.mjs')

# 5. 打开浏览器并启动服务
Write-Host "启动学习平台：http://localhost:4000" -ForegroundColor Green
Write-Host "启动后台管理：http://localhost:4100/admin" -ForegroundColor Green
Start-Process $nodeExe "server\src\admin-server.js" -WorkingDirectory $here -WindowStyle Hidden | Out-Null
Start-Process "http://localhost:4000" | Out-Null
& $nodeExe (Join-Path $here 'server\src\index.js')
