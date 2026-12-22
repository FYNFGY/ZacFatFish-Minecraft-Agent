@echo off
rem ZFF MC Windows shim (M0). stdout is JSON; logs go to stderr.
rem Node resolution order: ZFF_MC_NODE -> <plugin>\node.exe -> PATH.
setlocal EnableExtensions
chcp 65001 >nul 2>nul
set "ROOT=%~dp0.."
set "NODE="
if defined ZFF_MC_NODE if exist "%ZFF_MC_NODE%" set "NODE=%ZFF_MC_NODE%"
if not defined NODE if exist "%ROOT%\node.exe" set "NODE=%ROOT%\node.exe"
if not defined NODE (
  where node.exe >nul 2>nul
  if not errorlevel 1 set "NODE=node.exe"
)
if not defined NODE (
  echo {"ok":false,"error":"node_not_found","message":"node.exe not found; set ZFF_MC_NODE or install Node.js 22+","code":3}
  exit /b 3
)
"%NODE%" "%ROOT%\src\cli.mjs" %*
exit /b %ERRORLEVEL%
