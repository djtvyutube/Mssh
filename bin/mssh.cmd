@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "ROOT_DIR=%%~fI"

set "HANDOFF_FILE=%TEMP%\mssh-handoff-%RANDOM%-%RANDOM%.txt"
if exist "%HANDOFF_FILE%" del /f /q "%HANDOFF_FILE%" >nul 2>&1

set "MSSH_HANDOFF_FILE=%HANDOFF_FILE%"
set "MSSH_HANDOFF_FORMAT=cmd"

node "%ROOT_DIR%\dist\cli.js" %*
set "EXIT_CODE=%ERRORLEVEL%"

if not exist "%HANDOFF_FILE%" goto :done

set "MSSH_EXEC_CMD="
set /p MSSH_EXEC_CMD=<"%HANDOFF_FILE%"
del /f /q "%HANDOFF_FILE%" >nul 2>&1
set "MSSH_HANDOFF_FILE="
set "MSSH_HANDOFF_FORMAT="
if not defined MSSH_EXEC_CMD goto :done

endlocal & %MSSH_EXEC_CMD%
exit /b %ERRORLEVEL%

:done
endlocal & exit /b %EXIT_CODE%
