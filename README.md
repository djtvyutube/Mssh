# MSSH - Cross-Platform SSH Connection Menu, Key Manager & MCP Server

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.4 - SSH CONNECTION MENU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SYSTEM    : Windows 10 / 11 / Server, Linux & Docker
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [READY]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  SAVED     : Hosts & SSH Keys
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MODE      : Current Terminal / New Window / Docker
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Language / Dil:** **English (Current)** | **[Türkçe Dokümantasyon (README.tr.md)](README.tr.md)**

[![Docker Hub](https://img.shields.io/badge/Docker%20Hub-djtvyutube%2Fmssh-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://hub.docker.com/r/djtvyutube/mssh)
[![Docker Version](https://img.shields.io/badge/Image-v1.0.4%20%7C%20latest-1D63ED?style=for-the-badge)](https://hub.docker.com/r/djtvyutube/mssh/tags)
[![GitHub Release](https://img.shields.io/badge/Release-v1.0.4-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/djtvyutube/Mssh/releases/tag/v1.0.4)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-444444?style=for-the-badge)](LICENSE)

---

## Overview

MSSH is a command-line tool and terminal menu for managing SSH servers on Windows and Linux. It replaces per-host `.bat`/`.sh` files and long `ssh` commands.

### Features

- **Exits after connecting**: MSSH hands the connection to the native OpenSSH client (`ssh` / `ssh.exe`) and exits. It does not stay in the background.
- **Import on first launch**: Checks for updates and offers to import existing connections from `~/.ssh/config`, `~/.ssh/known_hosts`, shell history (PowerShell, Bash, Zsh, Fish), and PuTTY sessions.
- **LAN scanner**: Scans the local `/24` subnet for open SSH ports, reads banner and hostname, and adds hosts to the list (`N` in the menu or `mssh scan --add`).
- **Self-update**: Settings tab `[6]` or `mssh update` (works both natively and in Docker when installed via the Docker host launcher).
- **Docker mode**: Run MSSH inside a container without installing Node.js or Git on the host, while still launching it with `mssh` from any terminal.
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

## 3B. Running MSSH with Docker (No Host Node.js or Git Required)

```text
+----------------------------------------------------------------------+
|  OFFICIAL DOCKER HUB IMAGE                                           |
|  Registry : https://hub.docker.com/r/djtvyutube/mssh                 |
|  Pull     : docker pull djtvyutube/mssh:latest                       |
|  Tags     : latest, 1.0.4                                            |
+----------------------------------------------------------------------+
```

If you do not want to install Node.js, Git, or MSSH directly on your machine, you can pull the prebuilt image from Docker Hub or build it locally. The Docker installer also places a small `mssh` launcher in your `PATH`, so typing `mssh` in any terminal opens MSSH inside the container.

### Quick Run from Docker Hub (No Build Needed)

#### Linux & macOS

```bash
docker pull djtvyutube/mssh:latest
docker run --rm -it --network host \
  -e TERM=xterm-256color \
  -v "$HOME/.mssh:/root/.mssh" \
  -v "$HOME/.ssh:/root/.ssh" \
  djtvyutube/mssh:latest
```

#### Windows (PowerShell)

```powershell
docker pull djtvyutube/mssh:latest
docker run --rm -it --add-host=host.docker.internal:host-gateway `
  -e TERM=xterm-256color `
  -v "${env:USERPROFILE}\.mssh:/root/.mssh" `
  -v "${env:USERPROFILE}\.ssh:/root/.ssh" `
  djtvyutube/mssh:latest
```

### Option A: One-Command Docker Install (No Git or Node.js Needed)

#### Linux & macOS

```bash
curl -fsSL https://raw.githubusercontent.com/djtvyutube/Mssh/main/docker-install.sh | sh
```

#### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/djtvyutube/Mssh/main/docker-install.ps1 | iex
```

### Option B: Install from a Cloned Repository

#### Linux & macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x docker-install.sh
./docker-install.sh
# or: ./install.sh --docker
```

#### Windows (CMD / PowerShell)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\docker-install.cmd
# or: .\install.cmd --docker
```

After installation, open a terminal and run `mssh`, `mssh prod-api`, `mssh ls`, `mssh doctor`, or `mssh mcp` as usual.

### Option C: Using Docker Compose or Manual `docker run`

With `docker compose`:

```bash
docker compose build
docker compose run --rm mssh
```

Manual `docker run` (Linux):

```bash
docker build -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
docker run --rm -it --network host \
  -e TERM=xterm-256color \
  -v "$HOME/.mssh:/root/.mssh" \
  -v "$HOME/.ssh:/root/.ssh" \
  mssh:latest
```

Manual `docker run` (Windows PowerShell):

```powershell
docker build -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
docker run --rm -it --add-host=host.docker.internal:host-gateway `
  -e TERM=xterm-256color `
  -v "${env:USERPROFILE}\.mssh:/root/.mssh" `
  -v "${env:USERPROFILE}\.ssh:/root/.ssh" `
  mssh:latest
```

### How Data Persistence, SSH Keys, and Networking Work in Docker

- **Saved hosts and config**: Host `~/.mssh` (Windows: `%USERPROFILE%\.mssh`) is mounted to `/root/.mssh`. Your host list and settings persist across container runs and updates.
- **SSH keys and `~/.ssh/config`**: Host `~/.ssh` (Windows: `%USERPROFILE%\.ssh`) is mounted to `/root/.ssh`. On Windows Docker Desktop where NTFS mounts can expose keys with `0777` permissions, MSSH automatically stages a `0600` copy in `/tmp` before invoking `ssh` or `sftp`, so OpenSSH does not reject the key.
- **SSH agent forwarding**: On Linux, if `SSH_AUTH_SOCK` is active, the host launcher mounts the socket automatically. On macOS Docker Desktop, `/run/host-services/ssh-auth.sock` is mounted automatically.
- **Networking**: On Linux, the host launcher uses `--network host`, so LAN scanning (`mssh scan`) and `localhost` targets work directly. On Windows and macOS, bridge networking is used with `host.docker.internal` mapped to the host; use `host.docker.internal` to reach services on your host machine.
- **Window handoff (`-w`)**: Opening a separate host terminal window is not available inside a container; MSSH automatically falls back to inline mode in the current terminal.

### Updating MSSH in Docker

A container filesystem is ephemeral, so updating files inside a `--rm` container would be lost on exit. MSSH handles Docker updates in two ways:

1. **With the Docker host launcher (`docker-install.sh` / `docker-install.cmd`)**:
   - Run `mssh update` from your host terminal, **or**
   - Inside the MSSH menu, open **Settings & Update** and select **`[6]`**. MSSH exits with a signal to the host launcher, which rebuilds `mssh:latest` with `--no-cache` from GitHub and automatically restarts MSSH with the new version.
2. **With manual `docker run` or `docker compose` (no host launcher)**:
   ```bash
   docker build --no-cache -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
   # or with docker compose:
   docker compose build --no-cache
   ```

### Environment Variables for the Docker Launcher

- `MSSH_DOCKER_IMAGE`: Override image name/tag (default: `mssh:latest`).
- `MSSH_DOCKER_REPO`: Override Git build URL/branch (default: `https://github.com/djtvyutube/Mssh.git#main`).
- `MSSH_DOCKER_PULL=1`: Run `docker pull $MSSH_DOCKER_IMAGE` instead of `docker build` during `mssh update` (for private/custom registries).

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
