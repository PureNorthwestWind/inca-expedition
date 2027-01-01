@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title 印加秘境 - 游戏服务器
set "PORT=5173"
set "HOST=0.0.0.0"

where.exe node.exe >nul 2>nul
if errorlevel 1 goto neednode
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||major===22&&minor>=18 ? 0 : 1)"
if errorlevel 1 goto neednode

node.exe -e "fetch('http://127.0.0.1:5173/',{signal:AbortSignal.timeout(1500)}).then(r=>r.text()).then(t=>process.exit(t.includes('INCA EXPEDITION')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 goto running

if not exist "node_modules\socket.io\package.json" (
  echo 正在安装游戏依赖，请稍候。
  call npm.cmd ci
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
echo 游戏运行时请保持此窗口开启。按 Ctrl+C 可停止服务。
node.exe server/index.ts --open
if errorlevel 1 goto failed
exit /b 0

:running
start "" "http://localhost:5173/"
exit /b 0

:neednode
echo 请先安装 Node.js 22.18 或更高版本，推荐 Node.js 24。
goto failed

:failed
echo 启动未完成。请检查上面的错误信息。
pause
exit /b 1
