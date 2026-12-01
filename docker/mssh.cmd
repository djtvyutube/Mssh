@echo off
setlocal EnableExtensions

set "MSSH_IMAGE=%MSSH_DOCKER_IMAGE%"
if not defined MSSH_IMAGE set "MSSH_IMAGE=mssh:latest"

set "MSSH_REPO_URL=%MSSH_DOCKER_REPO%"
if not defined MSSH_REPO_URL set "MSSH_REPO_URL=https://github.com/djtvyutube/Mssh.git#main"

where docker >nul 2>&1
if errorlevel 1 (
    echo [ERR] Docker is not installed or not in PATH.
    exit /b 1
)

if /i "%~1"=="update" goto :do_update_exit
if /i "%~1"=="upgrade" goto :do_update_exit
if /i "%~1"=="self-update" goto :do_update_exit

if not exist "%USERPROFILE%\.mssh" mkdir "%USERPROFILE%\.mssh" >nul 2>&1
if not exist "%USERPROFILE%\.ssh" mkdir "%USERPROFILE%\.ssh" >nul 2>&1

:run_loop
set "TTY_FLAGS=-it"
if /i "%~1"=="mcp" set "TTY_FLAGS=-i"
if /i "%~1"=="mcp-server" set "TTY_FLAGS=-i"

docker run --rm %TTY_FLAGS% ^
    --add-host=host.docker.internal:host-gateway ^
    -e "MSSH_DOCKER=1" ^
    -e "MSSH_DOCKER_WRAPPER=1" ^
    -e "MSSH_DOCKER_IMAGE=%MSSH_IMAGE%" ^
    -e "TERM=xterm-256color" ^
    -e "COLORTERM=truecolor" ^
    -v "%USERPROFILE%\.mssh:/root/.mssh" ^
    -v "%USERPROFILE%\.ssh:/root/.ssh" ^
    "%MSSH_IMAGE%" %*
set "EXIT_CODE=%ERRORLEVEL%"

if "%EXIT_CODE%"=="75" (
    call :rebuild_image
    if errorlevel 1 exit /b 1
    goto :run_loop
)

endlocal & exit /b %EXIT_CODE%

:do_update_exit
call :rebuild_image
endlocal & exit /b %ERRORLEVEL%

:rebuild_image
echo [INFO] Updating MSSH Docker image (%MSSH_IMAGE%) from %MSSH_REPO_URL%...
if "%MSSH_DOCKER_PULL%"=="1" (
    docker pull "%MSSH_IMAGE%"
) else (
    docker build --no-cache -t "%MSSH_IMAGE%" "%MSSH_REPO_URL%"
)
if errorlevel 1 (
    echo [ERR] Failed to update MSSH Docker image.
    exit /b 1
)
for /f "delims=" %%V in ('docker run --rm -e MSSH_DOCKER=1 "%MSSH_IMAGE%" --version 2^>nul') do set "NEW_VER=%%V"
if defined NEW_VER (
    echo [OK] MSSH Docker image updated: %NEW_VER%
) else (
    echo [OK] MSSH Docker image updated.
)
exit /b 0
