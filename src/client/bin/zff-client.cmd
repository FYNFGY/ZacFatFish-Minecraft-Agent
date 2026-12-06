@echo off
setlocal
set SCRIPT=%~dp0zff-client.mjs
if exist "%~dp0zff-client.exe" (
  "%~dp0zff-client.exe" %*
  exit /b %ERRORLEVEL%
)
node "%SCRIPT%" %*
