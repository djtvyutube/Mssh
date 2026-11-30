# MSSH Automated Installer for Windows 10, Windows 11, and Windows Server
$ErrorActionPreference = "Stop"

Write-Host "================================================================"
Write-Host " MSSH // INSTALLER FOR WINDOWS (WIN10 / WIN11 / WINDOWS SERVER)"
Write-Host "================================================================"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RepoRoot

# 1. Check Node.js
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    Write-Host "[ERR] Node.js (>= 18) is not installed or not in PATH." -ForegroundColor Red
    exit 1
}
$NodeVer = & node --version
Write-Host "[OK] Detected Node.js $NodeVer"

# 2. Check OpenSSH Client
$SshCmd = Get-Command ssh -ErrorAction SilentlyContinue
if ($SshCmd) {
    Write-Host "[OK] Detected Native OpenSSH Client: $($SshCmd.Source)"
} else {
    Write-Host "[WARN] Native 'ssh.exe' not found in PATH. Enable OpenSSH Client in Windows Features or install OpenSSH." -ForegroundColor Yellow
}

# 3. Install dependencies & Build TypeScript
$NpmExe = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }
if (-not (Test-Path (Join-Path $RepoRoot "node_modules"))) {
    Write-Host "[INFO] Installing TypeScript build dependencies..."
    & $NpmExe install --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERR] npm install failed." -ForegroundColor Red
        exit $LASTEXITCODE
    }
}

Write-Host "[INFO] Compiling MSSH TypeScript source..."
& $NpmExe run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERR] TypeScript compilation failed." -ForegroundColor Red
    exit $LASTEXITCODE
}

# 4. Install self-contained runtime & zero-residency shims into %LOCALAPPDATA%\Programs\mssh
$InstallRoot = Join-Path $env:LOCALAPPDATA "Programs\mssh"
$InstallBinDir = Join-Path $InstallRoot "bin"
$InstallDistDir = Join-Path $InstallRoot "dist"

if (-not (Test-Path $InstallBinDir)) {
    New-Item -ItemType Directory -Path $InstallBinDir -Force | Out-Null
}
if (Test-Path $InstallDistDir) {
    Remove-Item -Path $InstallDistDir -Recurse -Force
}
New-Item -ItemType Directory -Path $InstallDistDir -Force | Out-Null

Copy-Item -Path (Join-Path $RepoRoot "bin\*") -Destination $InstallBinDir -Recurse -Force
Copy-Item -Path (Join-Path $RepoRoot "dist\*") -Destination $InstallDistDir -Recurse -Force
Copy-Item -Path (Join-Path $RepoRoot "package.json") -Destination (Join-Path $InstallRoot "package.json") -Force

# Remove any .ps1 shim that could trigger PowerShell ExecutionPolicy blocks
$Ps1ShimPath = Join-Path $InstallBinDir "mssh.ps1"
if (Test-Path $Ps1ShimPath) {
    Remove-Item $Ps1ShimPath -Force
}

Write-Host "[OK] Installed self-contained MSSH runtime & shims in: $InstallRoot"

# 5. Ensure $InstallBinDir is in User PATH and Current Session PATH
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not $UserPath) { $UserPath = "" }
$PathParts = $UserPath -split ";" | Where-Object { $_ -ne "" }
$AlreadyInPath = $false
foreach ($Part in $PathParts) {
    if ($Part.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) {
        $AlreadyInPath = $true
        break
    }
}

if (-not $AlreadyInPath) {
    $NewUserPath = if ($UserPath.EndsWith(";") -or $UserPath -eq "") { "$UserPath$InstallBinDir" } else { "$UserPath;$InstallBinDir" }
    [Environment]::SetEnvironmentVariable("Path", $NewUserPath, "User")
    Write-Host "[OK] Registered '$InstallBinDir' in permanent User PATH."
} else {
    Write-Host "[OK] '$InstallBinDir' is already registered in permanent User PATH."
}

if (($env:Path -split ";") -notcontains $InstallBinDir) {
    $env:Path = "$InstallBinDir;$env:Path"
}

# 6. Also install zero-residency forwarder shims into npm global prefix (e.g. C:\nodejs)
# so 'mssh' works immediately in all open terminals via pure-ASCII paths
try {
    $NpmPrefix = (& $NpmExe config get prefix).Trim()
    if ($NpmPrefix -and (Test-Path $NpmPrefix)) {
        $NpmPs1 = Join-Path $NpmPrefix "mssh.ps1"
        if (Test-Path $NpmPs1) { Remove-Item $NpmPs1 -Force -ErrorAction SilentlyContinue }

        $ForwardCmd = "@echo off`r`ncall `"$InstallBinDir\mssh.cmd`" %*`r`n"
        Set-Content -Path (Join-Path $NpmPrefix "mssh.cmd") -Value $ForwardCmd -Encoding ASCII -Force

        $InstallBinPosix = $InstallBinDir -replace '\\', '/'
        $ForwardSh = "#!/usr/bin/env sh`nexec `"$InstallBinPosix/mssh`" `"`$@`"`n"
        [System.IO.File]::WriteAllText((Join-Path $NpmPrefix "mssh"), $ForwardSh)
        Write-Host "[OK] Installed global shim in: $NpmPrefix"
    }
} catch {}

Write-Host "================================================================"
Write-Host " [OK] MSSH INSTALLATION COMPLETE"
Write-Host " Run 'mssh' from any terminal to open the interactive interface."
Write-Host " Run 'mssh --help' for CLI commands or 'mssh mcp-config' for AI."
Write-Host "================================================================"
