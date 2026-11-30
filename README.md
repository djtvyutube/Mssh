# MSSH // Zero-Residency Cross-Platform SSH Orchestrator, TUI & MCP Server

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗   |  MSSH // v1.0.0 - ZERO-RESIDENCY SSH ORCHESTRATOR
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║   |  PLATFORM : WINDOWS 10/11/SERVER & ALL LINUX DISTROS
  ██╔████╔██║ ███████╗ ███████╗ ███████║   |  ENGINE   : Native OpenSSH Client Handoff
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║   |  PROTOCOL : Model Context Protocol (MCP) Ready
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║   |  HANDOFF  : Direct Process Exec [0 MB RAM Overhead]
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝   +--========================================================
```

**[English](#english-documentation) | [Türkçe](#türkçe-dokümantasyon)**

---

## English Documentation

**Mssh** (`https://github.com/djtvyutube/Mssh`) is a cross-platform command-line library, interactive terminal interface (TUI), SSH key manager, and Model Context Protocol (MCP) server for **Windows 10, Windows 11, Windows Server, and Linux**.

It eliminates ad-hoc `.bat` / `.sh` scripts and repetitive manual `ssh` flags while maintaining a strict **Zero-Residency** boundary: `mssh` never acts as a middleman proxy during your active SSH session. Once you select a host, `mssh` hands terminal control directly to the operating system's native OpenSSH client (`ssh` / `ssh.exe`) and terminates completely (`0 MB` RAM overhead, zero signal/keystroke interference).

### Core Capabilities

1. **Zero-Residency Native OpenSSH Handoff**:
   - **Inline Mode (Default)**: The OS wrapper (`bin/mssh` on Linux/POSIX, `bin/mssh.cmd` on Windows) runs the Mssh interface, receives the resolved argument vector, terminates the Node.js process completely, and invokes native `ssh` (`exec ssh "$@"` on POSIX; direct console execution on Windows).
   - **Detached Window Mode (`-w` / `--window` or `[W]` in TUI)**: Spawns a dedicated OS terminal window/tab (`wt.exe`, `cmd.exe`, `gnome-terminal`, `konsole`, `kitty`, `alacritty`, `xfce4-terminal`, `xterm`, `tmux`) connected to the target server and immediately closes `mssh`.
2. **Full-Screen Interactive TUI (`mssh`)**:
   - Instant fuzzy search (`/`), group filtering (`ALL`, `PROD`, `STAGING`, `DEV`), live host inspector, interactive host creation/editing wizards, TCP socket latency probes (`[T]`), and bilingual runtime switch (`TR` / `EN`).
3. **Complete SSH Key Lifecycle & Automatic Permission Repair**:
   - Discovers keys in `~/.ssh/`, generates new `ed25519` / `rsa-4096` / `ecdsa` keys via `ssh-keygen`, repairs overly open key permissions automatically on **Windows (`icacls` SID-safe ACL lockdown)** and **Linux (`chmod 700/600`)**, and deploys public keys (`ssh-copy-id` equivalent that works natively on Windows and Linux).
4. **Non-Destructive `~/.ssh/config` Synchronization**:
   - Synchronizes all registered hosts inside `# --- BEGIN MSSH MANAGED BLOCK ---` in `~/.ssh/config` so native `ssh <alias>`, `scp`, `sftp`, and VS Code Remote-SSH work seamlessly alongside `mssh`.
   - Imports existing unmanaged hosts from `~/.ssh/config` with a single command (`mssh sync --import`).
5. **Model Context Protocol (MCP) Server (`mssh mcp`)**:
   - Allows AI assistants (Claude Desktop, Cursor, Antigravity, Windsurf) to list servers, inspect configurations, test TCP/SSH connectivity, launch terminal sessions for the user, and execute commands on authorized hosts under strict security policies.

---

### Installation (Global `mssh` Command)

#### Windows 10, Windows 11, and Windows Server
Clone the repository and run the automated installer in PowerShell or CMD:

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

The installer compiles the TypeScript source, places the zero-residency `mssh.cmd` and POSIX `mssh` shims into `%LOCALAPPDATA%\Programs\mssh\bin` (bypassing PowerShell `.ps1` ExecutionPolicy blocks), and registers it permanently in your User `PATH`.

#### Linux (Debian/Ubuntu, RHEL/Fedora/Rocky, Arch, Alpine) & macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x install.sh
./install.sh
```

---

### Quick Start & CLI Reference

```bash
# 1. Open the interactive TUI dashboard (default when run with no arguments)
mssh

# 2. Connect directly to a saved host (closes mssh and hands off to native ssh)
mssh prod-api

# 3. Open the SSH session in a new terminal window/tab and exit mssh
mssh prod-api -w

# 4. Add a host via CLI flags (or run 'mssh add' with no flags for the interactive wizard)
mssh add prod-api --host 203.0.113.10 --user ubuntu --port 22 --key ~/.ssh/id_ed25519 --group PROD --tags api,web

# 5. Add a host with ProxyJump (Bastion) and Local/Dynamic Port Forwarding
mssh add internal-db --host 10.10.0.50 --user postgres --jump prod-api -L 5432:localhost:5432 -D 1080 --group PROD

# 6. List all hosts in a formatted ASCII table or JSON
mssh ls
mssh ls --group PROD
mssh ls --json

# 7. Run pre-flight diagnostics (DNS, TCP latency in ms, key permissions, resolved ssh command)
mssh test prod-api

# 8. Manage SSH Keys & Repair OS Permissions (Windows icacls / Linux chmod 600)
mssh key ls
mssh key gen --name id_ed25519_prod --type ed25519
mssh key fix
mssh key deploy prod-api --key id_ed25519_prod

# 9. Synchronize or import ~/.ssh/config
mssh sync
mssh sync --import

# 10. Encrypted Profile Backup & Restore (AES-256-GCM)
mssh export backup.json --passphrase "MyStrongPassword"
mssh import backup.json --passphrase "MyStrongPassword"

# 11. System Diagnostics & Configuration
mssh doctor
mssh config set lang en          # or 'tr'
mssh config set animations fast  # 'on' | 'fast' | 'off'
mssh config set handoffMode inline # 'inline' | 'window'
```

---

### AI Integration (Model Context Protocol - MCP)

Run `mssh mcp-config` to print the ready-to-use configuration block for your AI client (`claude_desktop_config.json`, Cursor, Antigravity, etc.):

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

#### Exposed MCP Tools
| Tool | Purpose |
| :--- | :--- |
| `mssh_list_hosts` | List registered SSH hosts, groups, tags, and resolved native `ssh` commands. |
| `mssh_get_host` | Inspect full configuration details for a specific host alias. |
| `mssh_add_host` | Register or update an SSH host profile and synchronize `~/.ssh/config`. |
| `mssh_remove_host` | Delete an SSH host profile by alias. |
| `mssh_test_host` | Run DNS lookup, TCP socket latency test, and SSH key permission checks. |
| `mssh_launch_session` | Launch a visible OS terminal window connected to the target host for the user. |
| `mssh_exec_command` | Execute a non-interactive remote command via native `ssh -o BatchMode=yes` (governed by `allowMcpExec` per host and global `mcpPolicy`). |
| `mssh_list_keys` | List discovered SSH public keys, fingerprints, and permission states (never reads private keys). |
| `mssh_generate_key` | Generate a new SSH key pair via `ssh-keygen` and lock down file permissions. |

---

## Türkçe Dokümantasyon

**Mssh** (`https://github.com/djtvyutube/Mssh`), birden fazla sunucu yöneten ve her seferinde ayrı `.bat` / `.sh` dosyaları yazmak veya uzun `ssh` komutları girmek istemeyen sistem yöneticileri ve geliştiriciler için tasarlanmış; **Windows 10, Windows 11, Windows Server ve tüm Linux dağıtımlarında** çalışan bir CLI kütüphanesi, etkileşimli terminal arayüzü (TUI), SSH anahtar yöneticisi ve Model Context Protocol (MCP) sunucusudur.

### Temel Mimari Prensipler

1. **Sıfır Bellek İzi ve Bağlantı Sonrası Tam Kapanma (`Zero-Residency Handoff`)**:
   - `mssh` kendi içinde özel bir SSH protokol sarmalayıcısı çalıştırmaz ve aktif SSH oturumunuzun arasına girmez.
   - Sunucuyu seçip bağlandığınız anda `mssh` Node.js sürecini tamamen kapatır (`0 MB` RAM kullanımı) ve terminali işletim sisteminin doğal OpenSSH istemcisine (`ssh` / `ssh.exe`) devreder.
   - İsterseniz `[Enter]` ile mevcut terminal içinde, isterseniz `[W]` (`--window`) ile yeni bir terminal penceresinde bağlantı açıp `mssh`'in anında kapanmasını sağlayabilirsiniz.
2. **Etkileşimli Terminal Arayüzü (TUI) + Doğrudan CLI**:
   - Terminalde sadece `mssh` yazdığınızda özel ASCII amblemi, hızlı tarama animasyonu ve klavye kısayollarıyla çalışan kontrol paneli açılır.
   - `mssh <alias>` yazdığınızda arayüze girmeden doğrudan hedef sunucuya bağlanır ve kapanır.
3. **Kapsamlı SSH Anahtar (`Key`) Yönetimi ve İzin Onarımı**:
   - `~/.ssh/` altındaki tüm anahtarları otomatik keşfeder, `ssh-keygen` üzerinden yeni `ed25519` / `rsa` anahtarları üretir.
   - Windows'ta sık karşılaşılan `UNPROTECTED PRIVATE KEY FILE` hatasını `icacls` (dil bağımsız SID tabanlı ACL kilitleme) ile, Linux'ta ise `chmod 600` ile tek tuşla (`[F]` veya `mssh key fix`) onarır.
   - Windows'ta bulunmayan `ssh-copy-id` aracının işlevini tüm platformlarda doğal olarak yerine getirir (`mssh key deploy <alias>`).
4. **Yapay Zeka (MCP) Desteği (`mssh mcp`)**:
   - Yapay zeka araçlarının sunucu envanterinizi listelemesini, yeni sunucu eklemesini, bağlantı testi yapmasını, sizin için yeni pencerede SSH oturumu açmasını ve izin verdiğiniz sunucularda güvenli şekilde komut çalıştırmasını sağlar.

### Kurulum

#### Windows 10 / Windows 11 / Windows Server

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

Kurulum scripti projeyi derler, PowerShell `ExecutionPolicy` kısıtlamalarına takılmayan `mssh.cmd` başlatıcısını `%LOCALAPPDATA%\Programs\mssh\bin` dizinine kurar ve kullanıcı `PATH` değişkenine kalıcı olarak ekler. Herhangi bir terminalde `mssh` yazarak doğrudan başlatabilirsiniz.

#### Linux Dağıtımları

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x install.sh
./install.sh
```

### TUI Klavye Kısayolları

| Tuş | İşlev |
| :--- | :--- |
| `Enter` | Seçili sunucuya doğal OpenSSH ile bağlan ve `mssh`'i bellekten tamamen kapat (`0 MB RAM`). |
| `W` | Bağlantıyı yeni bir terminal penceresinde/sekmesinde başlat ve `mssh`'i kapat. |
| `/` | Sunucu takma adı, IP, kullanıcı adı, grup veya etiketlerde anlık arama yap. |
| `G` | Gruplar arasında geçiş yap (`ALL`, `PROD`, `STAGING`, `DEV`). |
| `A` / `E` / `D` | Yeni sunucu ekle (`A`), seçili sunucuyu düzenle (`E`), seçili sunucuyu sil (`D`). |
| `T` | Seçili sunucu için DNS, TCP port gecikmesi (`ms`) ve SSH anahtar izni testi çalıştır. |
| `1` - `4` / `Tab` | `Sunucular`, `SSH Anahtarları`, `SSH Config Senkronizasyonu` ve `Ayarlar & MCP` sekmeleri arasında geç. |
| `Q` / `Esc` | Arayüzden temiz şekilde çık. |

---

## License

GNU General Public License v3.0 (GPL-3.0) - see [LICENSE](LICENSE).
