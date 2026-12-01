# MSSH Automated Installer for Windows 10, Windows 11, and Windows Server
param(
    [switch]$Docker
)
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if ($Docker) {
    & (Join-Path $RepoRoot "docker-install.ps1")
    exit $LASTEXITCODE
}

Write-Host "================================================================"
Write-Host " MSSH // INSTALLER FOR WINDOWS (WIN10 / WIN11 / WINDOWS SERVER)"
Write-Host "================================================================"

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
    Write-Host "[OK] OpenSSH client found: $($SshCmd.Source)"
}
else {
    Write-Host "[WARN] 'ssh.exe' not found in PATH. Enable OpenSSH Client in Windows Features or install OpenSSH." -ForegroundColor Yellow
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

# 4. Install runtime and shims into %LOCALAPPDATA%\Programs\mssh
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

# 5. Ensure $InstallBinDir is in User PATH, System PATH (if admin), and Current Session PATH
try {
    # 5a. Registry-level User Environment PATH
    $UserPathReg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
    if ($UserPathReg) {
        $CurrentRegPath = [string]$UserPathReg.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $Parts = $CurrentRegPath -split ";" | Where-Object { $_.Trim() -ne "" }
        $FoundInReg = $false
        foreach ($p in $Parts) {
            if ($p.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) {
                $FoundInReg = $true
                break
            }
        }
        if (-not $FoundInReg) {
            $NewRegPath = if ($CurrentRegPath -and -not $CurrentRegPath.EndsWith(";")) { "$CurrentRegPath;$InstallBinDir" } else { "$CurrentRegPath$InstallBinDir" }
            $UserPathReg.SetValue("Path", $NewRegPath, [Microsoft.Win32.RegistryValueKind]::ExpandString)
            Write-Host "[OK] Registered '$InstallBinDir' in Registry HKCU:\Environment PATH."
        }
        $UserPathReg.Close()
    }
}
catch {
    # Fallback to standard Environment API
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
    }
}

# 5b. If running with Administrator privileges, also register in System PATH
try {
    $IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($IsAdmin) {
        $MachinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
        if ($MachinePath) {
            $MDirParts = $MachinePath -split ";" | Where-Object { $_ -ne "" }
            $InMachine = $false
            foreach ($m in $MDirParts) {
                if ($m.TrimEnd('\') -ieq $InstallBinDir.TrimEnd('\')) {
                    $InMachine = $true
                    break
                }
            }
            if (-not $InMachine) {
                $NewMachinePath = if ($MachinePath.EndsWith(";")) { "$MachinePath$InstallBinDir" } else { "$MachinePath;$InstallBinDir" }
                [Environment]::SetEnvironmentVariable("Path", $NewMachinePath, "Machine")
                Write-Host "[OK] Registered '$InstallBinDir' in permanent Machine (System) PATH."
            }
        }
    }
}
catch {}

# Broadcast WM_SETTINGCHANGE so newly opened shells immediately see the new PATH
try {
    Add-Type -Namespace Win32 -Name NativeMethods -MemberDefinition @"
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
    $HWND_BROADCAST = [System.IntPtr]0xffff
    $WM_SETTINGCHANGE = 0x001a
    $result = [System.UIntPtr]::Zero
    [Win32.NativeMethods]::SendMessageTimeout($HWND_BROADCAST, $WM_SETTINGCHANGE, [System.UIntPtr]::Zero, "Environment", 2, 5000, [ref]$result) | Out-Null
}
catch {}

if (($env:Path -split ";") -notcontains $InstallBinDir) {
    $env:Path = "$InstallBinDir;$env:Path"
}

# 6. Install shims into the npm global prefix (e.g. C:\nodejs)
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
}
catch {}

Write-Host "================================================================"
Write-Host " [OK] MSSH INSTALLATION COMPLETE"
Write-Host " Run 'mssh' from any terminal to open the interactive interface."
Write-Host " Run 'mssh --help' for CLI commands or 'mssh mcp-config' for AI."
Write-Host "================================================================"
