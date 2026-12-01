@echo off
if /i "%~1"=="--docker" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0docker-install.ps1"
    exit /b %ERRORLEVEL%
)
if /i "%~1"=="-docker" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0docker-install.ps1"
    exit /b %ERRORLEVEL%
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
exit /b %ERRORLEVEL%
