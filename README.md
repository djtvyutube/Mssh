# MSSH - Cross-Platform SSH Connection Menu, Key Manager & MCP Server

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.0 - SSH CONNECTION MENU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SYSTEM    : Windows 10 / 11 / Server & All Linux Distros
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [READY]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  SAVED     : Hosts & SSH Keys
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MODE      : Current Terminal / New Window
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Language / Dil:** **English (Current)** | **[Türkçe Dokümantasyon (README.tr.md)](README.tr.md)**

---

## Overview

**Mssh** (`https://github.com/djtvyutube/Mssh`) is a command-line tool and interactive terminal menu for **Windows 10, Windows 11, Windows Server, and Linux**. It is built for anyone managing multiple SSH servers who does not want to maintain separate `.bat` or `.sh` files or type long `ssh` commands manually every time.

### Key Features

- **Closes Completely After Connecting**: `mssh` does not implement a custom SSH protocol proxy and does not stay open in the background during your SSH session. As soon as you choose a server, `mssh` hands the connection over to the operating system's native OpenSSH client (`ssh` / `ssh.exe`) and closes itself completely.
- **First-Launch Automatic SSH Import**: When opened for the first time, `mssh` checks the GitHub repository for updates and asks if you want to import your previous SSH connections. If confirmed, it automatically scans `~/.ssh/config`, `~/.ssh/known_hosts`, shell histories (PowerShell, Bash, Zsh, Fish), and Windows PuTTY sessions, and adds them to your list.
- **Automatic Local Network (LAN) SSH Scanner**: Scans your active local network subnet (`/24`) in parallel to find machines with an open SSH port (`22` or custom port), reads their SSH service banner and hostname, and adds them to your server list (`[N]` in menu or `mssh scan --add`).
- **Self-Update from Settings or CLI**: Updates itself directly from `https://github.com/djtvyutube/Mssh` by pressing `[U]` in the Settings tab (`4:SETTINGS`) or running `mssh update`.
- **Automatic OS Language Detection (`EN` / `TR`)**: Automatically detects your operating system's language at startup and switches between English and Turkish. You can also toggle the language anytime with `[L]` in Settings or `mssh config set lang en|tr`.
- **SSH Key Management & Permission Repair**: Lists keys in `~/.ssh/`, generates new `ed25519` / `rsa` / `ecdsa` keys via `ssh-keygen`, fixes file permission errors on Windows (`icacls`) and Linux (`chmod 600`), and uploads public keys to remote servers (`mssh key deploy`).
- **Model Context Protocol (MCP) Support**: Includes a built-in MCP server (`mssh mcp`) so AI tools can list hosts, scan the network, test connections, open SSH terminal windows for you, and run commands on permitted servers.

---

## 1. Prerequisites (Install Git and Node.js First)

Before installing `mssh`, make sure **Git** and **Node.js (v18 or newer)** are installed on your computer.

### Installing Git and Node.js on Windows (Windows 10 / 11 / Windows Server)

Open **PowerShell** or **Command Prompt (CMD)** and install both using Windows Package Manager (`winget`):

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

*(Alternatively, download the installers directly from https://git-scm.com/download/win and https://nodejs.org/)*

After installing, close and reopen your terminal, then verify both are available:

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

## 2. Complete Guide: Enabling and Configuring SSH on Windows & Linux

Because `mssh` uses your operating system's native OpenSSH client (`ssh`) to connect, and connects to remote OpenSSH servers (`sshd`), follow the steps below if SSH is not yet enabled on your client or server machines.

### A. Enabling SSH on Windows (Windows 10, Windows 11, and Windows Server)

#### 1. Enable OpenSSH Client (Required on the machine where you run `mssh`)
Open **PowerShell as Administrator** and check if OpenSSH Client is installed:

```powershell
Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'
```

If `State` is `NotPresent`, install it with:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
```

*(Via Windows GUI: Go to **Settings > System > Optional features** (or **Apps > Optional features** on Windows 10), click **View features / Add a feature**, search for **OpenSSH Client**, and install it.)*

#### 2. Enable OpenSSH Server (`sshd`) on a Windows Machine You Want to Connect To
If you want to connect **to** a Windows 10, Windows 11, or Windows Server machine via SSH, run these commands in **PowerShell as Administrator** on that target Windows machine:

```powershell
# 1. Install the OpenSSH Server feature
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0

# 2. Start the SSH server service (sshd)
Start-Service sshd

# 3. Configure sshd to start automatically when Windows boots
Set-Service -Name sshd -StartupType 'Automatic'

# 4. (Optional) Enable and start ssh-agent for key management
Set-Service -Name ssh-agent -StartupType 'Automatic'
Start-Service ssh-agent

# 5. Ensure Windows Firewall allows incoming TCP traffic on port 22
if (!(Get-NetFirewallRule -Name "OpenSSH-Server-In-TCP" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
} else {
    Enable-NetFirewallRule -Name "OpenSSH-Server-In-TCP"
}
```

To find the username and IP address of that Windows machine:
```powershell
whoami
ipconfig
```

---

### B. Enabling and Configuring SSH on Linux

#### 1. Install OpenSSH Client and Server
Run the command matching your Linux distribution:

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
  # Debian / Ubuntu service name is 'ssh'; RHEL / Fedora / Arch is 'sshd'
  sudo systemctl enable --now ssh 2>/dev/null || sudo systemctl enable --now sshd
  sudo systemctl status ssh 2>/dev/null || sudo systemctl status sshd
  ```
- **Alpine Linux (OpenRC)**:
  ```bash
  sudo rc-update add sshd default
  sudo rc-service sshd start
  ```

#### 3. Configure `/etc/ssh/sshd_config` (Optional Customizations)
To customize the SSH port, enable public key authentication, or permit root login on your Linux server, edit `/etc/ssh/sshd_config`:

```bash
sudo nano /etc/ssh/sshd_config
```

Common settings inside `/etc/ssh/sshd_config`:
```text
Port 22
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
PasswordAuthentication yes
PermitRootLogin prohibit-password
```

After saving changes, restart the SSH service:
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

To check your Linux server's IP address:
```bash
ip -4 addr show | grep inet
# or
hostname -I
```

---

## 3. Installing MSSH

Once **Git**, **Node.js**, and **OpenSSH Client** are ready, install `mssh`:

### Windows (Windows 10, Windows 11, Windows Server)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

This compiles the TypeScript code, installs the `mssh` launcher into `%LOCALAPPDATA%\Programs\mssh\bin` (and your global Node binary directory), and registers `mssh` permanently in your `PATH`.

### Linux & macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x install.sh
./install.sh
```

Now type `mssh` in any terminal window to launch it.

---

## 4. Using MSSH (Interactive Menu & CLI Commands)

### Interactive Terminal Menu (`mssh`)

Run `mssh` with no arguments:

```bash
mssh
```

- **First Launch**: `mssh` checks the GitHub repo for updates and asks if you want to import your previous SSH connections. Pressing `Enter` or `Y` scans `~/.ssh/config`, `~/.ssh/known_hosts`, PowerShell/Bash/Zsh history, and PuTTY sessions and adds all found servers automatically.
- **Menu Keyboard Shortcuts**:
  - `Enter`: Connect to the selected host in the current terminal and close `mssh` completely.
  - `W`: Open the SSH connection in a new terminal window and close `mssh`.
  - `N`: Automatically scan your local network (LAN `/24`) for active SSH servers and add them.
  - `I`: Scan and import previous SSH connections from your computer's shell history and config files.
  - `A` / `E` / `D`: Add a new server (`A`), edit the selected server (`E`), or delete it (`D`).
  - `T`: Test the selected server's DNS, TCP port latency (`ms`), and SSH key permissions.
  - `/`: Live search across host names, IP addresses, usernames, groups, and tags.
  - `G`: Cycle through groups (`ALL`, `PROD`, `STAGING`, `DEV`, `LAN`, `IMPORTED`).
  - `1` - `4` / `Tab`: Switch between `1:HOSTS`, `2:SSH KEYS`, `3:SCAN & SYNC`, and `4:SETTINGS`.
  - `U` (inside `4:SETTINGS`): Self-update `mssh` directly from the GitHub repository.
  - `L` (inside `4:SETTINGS`): Switch language between English (`EN`) and Turkish (`TR`).
  - `Q` / `Esc`: Exit the menu.

---

### Direct CLI Commands

```bash
# Connect directly to a saved server by name (closes mssh once ssh starts)
mssh prod-api

# Open the SSH session in a new terminal window
mssh prod-api -w

# Scan your local network (LAN) for SSH servers and add them automatically
mssh scan --add
mssh scan --subnet 192.168.1.0/24 --port 22 --add

# Scan and import previous SSH connections from history, config, known_hosts, and PuTTY
mssh discover

# Update MSSH to the latest version from GitHub
mssh update

# Add a server via CLI flags (or run 'mssh add' with no arguments for the step-by-step prompt)
mssh add prod-api --host 203.0.113.10 --user ubuntu --port 22 --key ~/.ssh/id_ed25519 --group PROD

# Add a server with ProxyJump (Bastion) and Port Forwarding (-L / -R / -D)
mssh add internal-db --host 10.10.0.50 --user postgres --jump prod-api -L 5432:localhost:5432 -D 1080

# List all saved servers
mssh ls
mssh ls --group PROD
mssh ls --json

# Test server connectivity and key permissions
mssh test prod-api

# Manage SSH keys & repair permission errors (Windows icacls / Linux chmod 600)
mssh key ls
mssh key gen --name id_ed25519_prod --type ed25519
mssh key fix
mssh key deploy prod-api --key id_ed25519_prod

# Synchronize with ~/.ssh/config or create an encrypted backup (AES-256-GCM)
mssh sync
mssh export backup.json --passphrase "MySecretPassword"
mssh import backup.json --passphrase "MySecretPassword"

# Check system & OpenSSH status
mssh doctor
```

---

## 5. AI Integration (Model Context Protocol - MCP)

`mssh` includes a built-in MCP server over `stdio`. Run `mssh mcp-config` to print the JSON configuration for Claude Desktop, Cursor, Antigravity, or Windsurf:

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

### Available MCP Tools
- `mssh_list_hosts`: List saved SSH hosts and connection parameters.
- `mssh_get_host`: Get full details and the native `ssh` command for a specific host.
- `mssh_add_host` / `mssh_remove_host`: Add, update, or remove host profiles.
- `mssh_scan_network`: Scan the local network subnet for active SSH servers.
- `mssh_import_previous_connections`: Discover and import previous SSH connections on the machine.
- `mssh_test_host`: Test DNS resolution, TCP port latency, and SSH key permissions.
- `mssh_launch_session`: Open a new terminal window connected to the target host for the user.
- `mssh_exec_command`: Execute a non-interactive command on an authorized host via native `ssh`.
- `mssh_list_keys` / `mssh_generate_key`: Inspect public keys or generate new SSH key pairs.

---

## License

GNU General Public License v3.0 (GPL-3.0) - see [LICENSE](LICENSE).
