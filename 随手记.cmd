@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
where node.exe >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 24.18 或更高版本。
  pause
  exit /b 1
)
node scripts/launch.mjs --note
if errorlevel 1 pause
endlocal
