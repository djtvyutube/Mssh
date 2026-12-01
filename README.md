# MSSH - Cross-Platform SSH Connection Menu, Key Manager & MCP Server

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.3 - SSH CONNECTION MENU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SYSTEM    : Windows 10 / 11 / Server & All Linux Distros
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [READY]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  SAVED     : Hosts & SSH Keys
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MODE      : Current Terminal / New Window
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Language / Dil:** **English (Current)** | **[Türkçe Dokümantasyon (README.tr.md)](README.tr.md)**

---

## Overview

MSSH is a command-line tool and terminal menu for managing SSH servers on Windows and Linux. It replaces per-host `.bat`/`.sh` files and long `ssh` commands.

### Features

- **Exits after connecting**: MSSH hands the connection to the native OpenSSH client (`ssh` / `ssh.exe`) and exits. It does not stay in the background.
- **Import on first launch**: Checks for updates and offers to import existing connections from `~/.ssh/config`, `~/.ssh/known_hosts`, shell history (PowerShell, Bash, Zsh, Fish), and PuTTY sessions.
- **LAN scanner**: Scans the local `/24` subnet for open SSH ports, reads banner and hostname, and adds hosts to the list (`N` in the menu or `mssh scan --add`).
- **Self-update**: `U` in `4:SETTINGS` or `mssh update`.
- **Language (`EN` / `TR`)**: Detected from the OS. Change with `L` in Settings or `mssh config set lang en|tr`.
- **SSH keys**: List keys, generate `ed25519` / `rsa` / `ecdsa` keys, fix permissions (`icacls` / `chmod 600`), deploy public keys (`mssh key deploy`).
- **MCP server** (`mssh mcp`): Lets AI tools list hosts, scan the network, test connections, open sessions, and run commands.

---

## 1. Prerequisites (Install Git and Node.js First)

Install **Git** and **Node.js (v18+)** first.

### Installing Git and Node.js on Windows (Windows 10 / 11 / Windows Server)

Using `winget`:

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

Restart the terminal, then verify:

```powershell
git --version
node --version
```

### Installing Git and Node.js on Linux

- **Ubuntu / Debian / Kali / Linux Mint**:
  ```bash
  sudo apt update
  sudo apt install -y git nodejs npm
  ```
- **Fedora / RHEL / CentOS / Rocky Linux / AlmaLinux**:
  ```bash
  sudo dnf install -y git nodejs npm
  ```
- **Arch Linux / Manjaro**:
  ```bash
  sudo pacman -S --noconfirm git nodejs npm
  ```
- **Alpine Linux**:
  ```bash
  sudo apk add git nodejs npm
  ```

---

## 2. Enabling SSH on Windows and Linux

MSSH needs the OpenSSH client locally and an OpenSSH server (`sshd`) on the target.

### A. Enabling SSH on Windows (Windows 10, Windows 11, and Windows Server)

#### 1. Enable OpenSSH Client (required where `mssh` runs)
In an administrator PowerShell:

```powershell
Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'
```

If `State` is `NotPresent`:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
```

GUI: **Settings > System > Optional features > Add a feature > OpenSSH Client**.

#### 2. Enable OpenSSH Server (`sshd`) on a Windows target
Run in an administrator PowerShell on the target:

```powershell
# Install OpenSSH Server
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0

# Start sshd
Start-Service sshd

# Start sshd at boot
Set-Service -Name sshd -StartupType 'Automatic'

# (Optional) ssh-agent
Set-Service -Name ssh-agent -StartupType 'Automatic'
Start-Service ssh-agent

# Allow TCP 22 in the firewall
if (!(Get-NetFirewallRule -Name "OpenSSH-Server-In-TCP" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
} else {
    Enable-NetFirewallRule -Name "OpenSSH-Server-In-TCP"
}
```

Username and IP:
```powershell
whoami
ipconfig
```

---

### B. Enabling and Configuring SSH on Linux

#### 1. Install OpenSSH Client and Server
- **Ubuntu / Debian**:
  ```bash
  sudo apt update
  sudo apt install -y openssh-client openssh-server
  ```
- **Fedora / RHEL / CentOS / Rocky / AlmaLinux**:
  ```bash
  sudo dnf install -y openssh-clients openssh-server
  ```
- **Arch Linux**:
  ```bash
  sudo pacman -S --noconfirm openssh
  ```
- **Alpine Linux**:
  ```bash
  sudo apk add openssh
  ```

#### 2. Start and Enable the SSH Service (`sshd`)
- **Systemd distributions (Ubuntu, Debian, Fedora, RHEL, Arch)**:
  ```bash
  # Service is 'ssh' on Debian/Ubuntu, 'sshd' elsewhere
  sudo systemctl enable --now ssh 2>/dev/null || sudo systemctl enable --now sshd
  sudo systemctl status ssh 2>/dev/null || sudo systemctl status sshd
  ```
- **Alpine Linux (OpenRC)**:
  ```bash
  sudo rc-update add sshd default
  sudo rc-service sshd start
  ```

#### 3. Configure `/etc/ssh/sshd_config` (optional)
Edit `/etc/ssh/sshd_config`:

```bash
sudo nano /etc/ssh/sshd_config
```

Common settings:
```text
Port 22
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
PasswordAuthentication yes
PermitRootLogin prohibit-password
```

Restart the service:
```bash
sudo systemctl restart ssh 2>/dev/null || sudo systemctl restart sshd
```

#### 4. Allow SSH Through the Linux Firewall
- **UFW (Ubuntu / Debian)**:
  ```bash
  sudo ufw allow 22/tcp
  sudo ufw reload
  ```
- **Firewalld (RHEL / CentOS / Fedora / Rocky)**:
  ```bash
  sudo firewall-cmd --permanent --add-service=ssh
  sudo firewall-cmd --reload
  ```

IP address:
```bash
ip -4 addr show | grep inet
# or
hostname -I
```

---

## 3. Installing MSSH

Requires Git, Node.js, and the OpenSSH client.

### Windows (Windows 10, Windows 11, Windows Server)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

Builds the project, installs the launcher into `%LOCALAPPDATA%\Programs\mssh\bin`, and adds it to `PATH`.

### Linux & macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x install.sh
./install.sh
```

Then run `mssh` in any terminal.

---

## 4. Using MSSH (Interactive Menu & CLI Commands)

### Interactive Terminal Menu (`mssh`)

Run `mssh` with no arguments:

```bash
mssh
```

- **First launch**: Offers to import existing connections. `Enter` or `Y` imports from `~/.ssh/config`, `~/.ssh/known_hosts`, shell history, and PuTTY.
- **Shortcuts**:
  - `Enter`: Connect in the current terminal and exit.
  - `W`: Connect in a new terminal window and exit.
  - `N`: Scan the LAN (`/24`) for SSH servers.
  - `I`: Import previous connections.
  - `A` / `E` / `D`: Add (`A`), edit (`E`), delete (`D`).
  - `T`: Test DNS, TCP latency, and key permissions.
  - `/`: Search hosts, IPs, users, groups, tags.
  - `G`: Cycle groups (`ALL`, `PROD`, `STAGING`, `DEV`, `LAN`, `IMPORTED`).
  - `1` - `4` / `Tab`: switch between `1:HOSTS`, `2:SSH KEYS`, `3:SCAN & SYNC`, `4:SETTINGS`.
  - `U` (inside `4:SETTINGS`): Self-update.
  - `L` (inside `4:SETTINGS`): Switch language.
  - `Q` / `Esc`: Exit.

---

### Direct CLI Commands

```bash
# Connect by name
mssh prod-api

# New terminal window
mssh prod-api -w

# Scan LAN and add hosts
mssh scan --add
mssh scan --subnet 192.168.1.0/24 --port 22 --add

# Import previous connections
mssh discover

# Update
mssh update

# Add a host (no arguments: interactive prompt)
mssh add prod-api --host 203.0.113.10 --user ubuntu --port 22 --key ~/.ssh/id_ed25519 --group PROD

# ProxyJump and port forwarding
mssh add internal-db --host 10.10.0.50 --user postgres --jump prod-api -L 5432:localhost:5432 -D 1080

# List hosts
mssh ls
mssh ls --group PROD
mssh ls --json

# Test a host
mssh test prod-api

# Keys
mssh key ls
mssh key gen --name id_ed25519_prod --type ed25519
mssh key fix
mssh key deploy prod-api --key id_ed25519_prod

# Sync ~/.ssh/config, encrypted backup (AES-256-GCM)
mssh sync
mssh export backup.json --passphrase "password"
mssh import backup.json --passphrase "password"

# Check OpenSSH status
mssh doctor
```

---

## 5. MCP

MSSH includes an MCP server over `stdio`. `mssh mcp-config` prints the client configuration:

```json
{
  "mcpServers": {
    "mssh": {
      "command": "mssh",
      "args": ["mcp"]
    }
  }
}
```

### Tools
- `mssh_list_hosts`: List hosts.
- `mssh_get_host`: Host details and `ssh` command.
- `mssh_add_host` / `mssh_remove_host`: Add, update, remove hosts.
- `mssh_scan_network`: Scan the LAN.
- `mssh_import_previous_connections`: Import previous connections.
- `mssh_test_host`: Test DNS, TCP latency, key permissions.
- `mssh_launch_session`: Open a terminal session.
- `mssh_exec_command`: Run a non-interactive command.
- `mssh_list_keys` / `mssh_generate_key`: List or generate keys.

---

## License

GNU General Public License v3.0 (GPL-3.0) - see [LICENSE](LICENSE).
