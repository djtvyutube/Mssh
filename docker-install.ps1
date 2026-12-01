# MSSH Docker Installer for Windows 10, Windows 11, and Windows Server
# Builds the MSSH Docker image and installs a host 'mssh' command in PATH.
$ErrorActionPreference = "Stop"

$MsshImage = if ($env:MSSH_DOCKER_IMAGE) { $env:MSSH_DOCKER_IMAGE } else { "mssh:latest" }
$MsshRepoUrl = if ($env:MSSH_DOCKER_REPO) { $env:MSSH_DOCKER_REPO } else { "https://github.com/djtvyutube/Mssh.git#main" }

Write-Host "================================================================"
Write-Host " MSSH // DOCKER INSTALLER FOR WINDOWS"
Write-Host "================================================================"

# 1. Verify Docker CLI and running engine
$DockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $DockerCmd) {
    Write-Host "[ERR] Docker is not installed or not in PATH." -ForegroundColor Red
    Write-Host "      Install Docker Desktop: https://docs.docker.com/desktop/install/windows-install/"
    exit 1
}

$DockerVer = & docker --version
Write-Host "[OK] Detected $DockerVer"

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERR] Docker engine is not running. Start Docker Desktop and try again." -ForegroundColor Red
    exit 1
}

# 2. Build image from local checkout if available, otherwise directly from GitHub
$ScriptDir = if ($MyInvocation.MyCommand.Path) { Split-Path -Parent $MyInvocation.MyCommand.Path } else { "" }
$HasLocalDockerfile = $ScriptDir -and (Test-Path (Join-Path $ScriptDir "Dockerfile")) -and (Test-Path (Join-Path $ScriptDir "package.json"))

if ($HasLocalDockerfile) {
    Write-Host "[INFO] Building Docker image ($MsshImage) from local directory: $ScriptDir"
    & docker build -t $MsshImage $ScriptDir
}
else {
    Write-Host "[INFO] Building Docker image ($MsshImage) from $MsshRepoUrl"
    & docker build -t $MsshImage $MsshRepoUrl
}

if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERR] Docker build failed." -ForegroundColor Red
    exit $LASTEXITCODE
}

# 3. Install host wrapper into %LOCALAPPDATA%\Programs\mssh\bin
$InstallRoot = Join-Path $env:LOCALAPPDATA "Programs\mssh"
$InstallBinDir = Join-Path $InstallRoot "bin"

if (-not (Test-Path $InstallBinDir)) {
    New-Item -ItemType Directory -Path $InstallBinDir -Force | Out-Null
}

$MsshDataDir = Join-Path $env:USERPROFILE ".mssh"
$SshDataDir = Join-Path $env:USERPROFILE ".ssh"
if (-not (Test-Path $MsshDataDir)) { New-Item -ItemType Directory -Path $MsshDataDir -Force | Out-Null }
if (-not (Test-Path $SshDataDir)) { New-Item -ItemType Directory -Path $SshDataDir -Force | Out-Null }

$LocalCmdWrapper = if ($ScriptDir) { Join-Path $ScriptDir "docker\mssh.cmd" } else { "" }
$LocalShWrapper = if ($ScriptDir) { Join-Path $ScriptDir "docker\mssh" } else { "" }

$TargetCmd = Join-Path $InstallBinDir "mssh.cmd"
$TargetSh = Join-Path $InstallBinDir "mssh"

if ($LocalCmdWrapper -and (Test-Path $LocalCmdWrapper)) {
    Copy-Item -Path $LocalCmdWrapper -Destination $TargetCmd -Force
}
else {
    $CmdContent = @'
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
'@
    Set-Content -Path $TargetCmd -Value $CmdContent -Encoding ASCII -Force
}

if ($LocalShWrapper -and (Test-Path $LocalShWrapper)) {
    Copy-Item -Path $LocalShWrapper -Destination $TargetSh -Force
}

# Remove any stale .ps1 shim that could trigger ExecutionPolicy prompts
$Ps1Shim = Join-Path $InstallBinDir "mssh.ps1"
if (Test-Path $Ps1Shim) { Remove-Item $Ps1Shim -Force -ErrorAction SilentlyContinue }

Write-Host "[OK] Installed Docker launcher in: $InstallBinDir"

# 4. Register %LOCALAPPDATA%\Programs\mssh\bin in User PATH (and Machine PATH if admin)
try {
    $UserPathReg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
    if ($UserPathReg) {
        $CurrentRegPath = [string]$UserPathReg.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $Parts = $CurrentRegPath -split ";" | Where-Object { $_.Trim() -ne "" }
        $Found = $false
        foreach ($p in $Parts) {
            if ($p.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) { $Found = $true; break }
        }
        if (-not $Found) {
            $NewRegPath = if ($CurrentRegPath -and -not $CurrentRegPath.EndsWith(";")) { "$CurrentRegPath;$InstallBinDir" } else { "$CurrentRegPath$InstallBinDir" }
            $UserPathReg.SetValue("Path", $NewRegPath, [Microsoft.Win32.RegistryValueKind]::ExpandString)
            Write-Host "[OK] Added '$InstallBinDir' to User PATH."
        }
        $UserPathReg.Close()
    }
}
catch {
    $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (-not $UserPath) { $UserPath = "" }
    $Parts = $UserPath -split ";" | Where-Object { $_ -ne "" }
    $Found = $false
    foreach ($p in $Parts) {
        if ($p.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) { $Found = $true; break }
    }
    if (-not $Found) {
        $NewUserPath = if ($UserPath.EndsWith(";") -or $UserPath -eq "") { "$UserPath$InstallBinDir" } else { "$UserPath;$InstallBinDir" }
        [Environment]::SetEnvironmentVariable("Path", $NewUserPath, "User")
        Write-Host "[OK] Added '$InstallBinDir' to User PATH."
    }
}

try {
    $IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($IsAdmin) {
        $MachinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
        if ($MachinePath) {
            $MParts = $MachinePath -split ";" | Where-Object { $_ -ne "" }
            $InMachine = $false
            foreach ($m in $MParts) {
                if ($m.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) { $InMachine = $true; break }
            }
            if (-not $InMachine) {
                $NewMachinePath = if ($MachinePath.EndsWith(";")) { "$MachinePath$InstallBinDir" } else { "$MachinePath;$InstallBinDir" }
                [Environment]::SetEnvironmentVariable("Path", $NewMachinePath, "Machine")
                Write-Host "[OK] Added '$InstallBinDir' to System PATH."
            }
        }
    }
}
catch {}

# Broadcast WM_SETTINGCHANGE so new terminals pick up PATH immediately
try {
    Add-Type -Namespace Win32 -Name NativeMethodsDocker -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Auto)]
public static extern System.IntPtr SendMessageTimeout(
    System.IntPtr hWnd,
    uint Msg,
    System.UIntPtr wParam,
    string lParam,
    uint fuFlags,
    uint uTimeout,
    out System.UIntPtr lpdwResult);
"@
    $result = [System.UIntPtr]::Zero
    [Win32.NativeMethodsDocker]::SendMessageTimeout([System.IntPtr]0xffff, 0x001a, [System.UIntPtr]::Zero, "Environment", 2, 5000, [ref]$result) | Out-Null
}
catch {}

if (($env:Path -split ";") -notcontains $InstallBinDir) {
    $env:Path = "$InstallBinDir;$env:Path"
}

Write-Host "================================================================"
Write-Host " [OK] MSSH DOCKER INSTALLATION COMPLETE"
Write-Host " Open a terminal and run 'mssh' to launch MSSH inside Docker."
Write-Host " Run 'mssh update' anytime to rebuild with the latest version."
Write-Host "================================================================"
