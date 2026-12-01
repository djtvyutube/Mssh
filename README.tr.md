# MSSH - SSH Bağlantı Menüsü, Anahtar Yöneticisi ve MCP Sunucusu

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.3 - SSH BAGLANTI MENUSU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SISTEM    : Windows 10 / 11 / Server & Tum Linux Dagitimlari
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [HAZIR]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  KAYITLAR  : Sunucular & SSH Anahtarlari
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MOD       : Mevcut Terminal / Yeni Pencere
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Dil / Language:** **[English Documentation (README.md)](README.md)** | **Türkçe (Mevcut)**

---

## Genel Bakış

MSSH, Windows ve Linux'ta SSH sunucularını yönetmek için komut satırı aracı ve terminal menüsüdür. Sunucu başına `.bat`/`.sh` dosyası ve uzun `ssh` komutları gerektirmez.

### Özellikler

- **Bağlanınca kapanır**: Bağlantıyı yerel OpenSSH istemcisine (`ssh` / `ssh.exe`) devredip çıkar. Arka planda çalışmaz.
- **İlk açılışta içe aktarma**: Güncelleme kontrolü yapar ve `~/.ssh/config`, `~/.ssh/known_hosts`, terminal geçmişi (PowerShell, Bash, Zsh, Fish) ve PuTTY kayıtlarındaki bağlantıları eklemeyi önerir.
- **LAN tarama**: Yerel `/24` ağındaki açık SSH portlarını tarar, banner ve cihaz adını okur, listeye ekler (menüde `N` veya `mssh scan --add`).
- **Kendini güncelleme**: `4:AYARLAR` sekmesinde `U` veya `mssh update`.
- **Dil (`TR` / `EN`)**: İşletim sisteminden algılanır. Ayarlarda `L` veya `mssh config set lang tr|en` ile değişir.
- **SSH anahtarları**: Anahtarları listeler, üretir, izinleri onarır (`icacls` / `chmod 600`) ve public key'i sunucuya yükler (`mssh key deploy`).
- **MCP sunucusu** (`mssh mcp`): Yapay zeka araçları sunucuları listeleyebilir, ağ tarayabilir, bağlantı açabilir ve komut çalıştırabilir.

---

## 1. Kurulum Öncesi Gereksinimler (Git ve Node.js Kurulumu)

Önce **Git** ve **Node.js (v18+)** kurun.

### Windows'ta Git ve Node.js Kurulumu (Windows 10 / 11 / Windows Server)

`winget` ile:

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

Terminali yeniden açıp doğrulayın:

```powershell
git --version
node --version
```

### Linux'ta Git ve Node.js Kurulumu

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

## 2. Windows ve Linux'ta SSH Açma

MSSH yerelde OpenSSH istemcisine, hedefte OpenSSH sunucusuna (`sshd`) ihtiyaç duyar.

### A. Windows'ta SSH Açma (Windows 10, Windows 11 ve Windows Server)

#### 1. OpenSSH İstemcisini (Client) Açma (`mssh` çalışan bilgisayarda)
Yönetici PowerShell'de:

```powershell
Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'
```

`State` değeri `NotPresent` ise:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
```

Arayüz: **Ayarlar > Sistem > İsteğe bağlı özellikler > Özellik ekle > OpenSSH İstemcisi**.

#### 2. Windows hedefte OpenSSH Sunucusunu (`sshd`) Açma
Hedef makinede yönetici PowerShell'de çalıştırın:

```powershell
# OpenSSH Server'ı yükle
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0

# sshd'yi başlat
Start-Service sshd

# sshd açılışta başlasın
Set-Service -Name sshd -StartupType 'Automatic'

# (İsteğe bağlı) ssh-agent
Set-Service -Name ssh-agent -StartupType 'Automatic'
Start-Service ssh-agent

# Güvenlik duvarında TCP 22'ye izin ver
if (!(Get-NetFirewallRule -Name "OpenSSH-Server-In-TCP" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
} else {
    Enable-NetFirewallRule -Name "OpenSSH-Server-In-TCP"
}
```

Kullanıcı adı ve IP:
```powershell
whoami
ipconfig
```

---

### B. Linux'ta SSH Açma ve Yapılandırma

#### 1. OpenSSH İstemci ve Sunucu Paketlerini Kurma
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

#### 2. SSH Servisini (`sshd`) Başlatma ve Başlangıca Ekleme
- **Systemd kullanan dağıtımlar (Ubuntu, Debian, Fedora, RHEL, Arch)**:
  ```bash
  # Servis adı Debian/Ubuntu'da 'ssh', diğerlerinde 'sshd'
  sudo systemctl enable --now ssh 2>/dev/null || sudo systemctl enable --now sshd
  sudo systemctl status ssh 2>/dev/null || sudo systemctl status sshd
  ```
- **Alpine Linux (OpenRC)**:
  ```bash
  sudo rc-update add sshd default
  sudo rc-service sshd start
  ```

#### 3. `/etc/ssh/sshd_config` Ayarları (isteğe bağlı)
`/etc/ssh/sshd_config` dosyasını düzenleyin:

```bash
sudo nano /etc/ssh/sshd_config
```

Temel ayarlar:
```text
Port 22
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
PasswordAuthentication yes
PermitRootLogin prohibit-password
```

Servisi yeniden başlatın:
```bash
sudo systemctl restart ssh 2>/dev/null || sudo systemctl restart sshd
```

#### 4. Linux Güvenlik Duvarında (Firewall) SSH Portunu Açma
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

IP adresi:
```bash
ip -4 addr show | grep inet
# veya
hostname -I
```

---

## 3. MSSH Kurulumu

Git, Node.js ve OpenSSH istemcisi gerekir.

### Windows (Windows 10, Windows 11, Windows Server)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

Projeyi derler, başlatıcıyı `%LOCALAPPDATA%\Programs\mssh\bin` içine kurar ve `PATH`'e ekler. Sonra herhangi bir terminalde `mssh` çalıştırın.

### Linux Dağıtımları ve macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x install.sh
./install.sh
```

---

## 4. MSSH Kullanımı (Etkileşimli Menü ve Komutlar)

### Etkileşimli Terminal Menüsü (`mssh`)

Argümansız çalıştırın:

```bash
mssh
```

- **İlk açılış**: Önceki bağlantıların içe aktarılmasını önerir. `Enter` veya `E` ile `~/.ssh/config`, `~/.ssh/known_hosts`, terminal geçmişi ve PuTTY içe aktarılır.
- **Kısayollar**:
  - `Enter`: Mevcut terminalde bağlanır ve çıkar.
  - `W`: Yeni terminal penceresinde bağlanır ve çıkar.
  - `N`: LAN'ı (`/24`) SSH sunucuları için tarar.
  - `I`: Önceki bağlantıları içe aktarır.
  - `A` / `E` / `D`: Ekle (`A`), düzenle (`E`), sil (`D`).
  - `T`: DNS, TCP gecikmesi ve anahtar izni testi.
  - `/`: Ad, IP, kullanıcı, grup ve etiketlerde arar.
  - `G`: Grupları değiştirir (`ALL`, `PROD`, `STAGING`, `DEV`, `LAN`, `IMPORTED`).
  - `1` - `4` / `Tab`: `1:SUNUCULAR`, `2:SSH ANAHTARLARI`, `3:TARAMA & SENK` ve `4:AYARLAR` sekmeleri arasında geçer.
  - `U` (`4:AYARLAR` sekmesinde): Kendini günceller.
  - `L` (`4:AYARLAR` sekmesinde): Dili değiştirir.
  - `Q` / `Esc`: Çıkar.

---

### Doğrudan CLI Komutları

```bash
# Adla bağlan
mssh prod-api

# Yeni terminal penceresi
mssh prod-api -w

# LAN'ı tara ve ekle
mssh scan --add
mssh scan --subnet 192.168.1.0/24 --port 22 --add

# Önceki bağlantıları içe aktar
mssh discover

# Güncelle
mssh update

# Sunucu ekle (argümansız: etkileşimli)
mssh add prod-api --host 203.0.113.10 --user ubuntu --port 22 --key ~/.ssh/id_ed25519 --group PROD

# ProxyJump ve port yönlendirme
mssh add internal-db --host 10.10.0.50 --user postgres --jump prod-api -L 5432:localhost:5432 -D 1080

# Listele
mssh ls
mssh ls --group PROD
mssh ls --json

# Sunucuyu test et
mssh test prod-api

# Anahtarlar
mssh key ls
mssh key gen --name id_ed25519_prod --type ed25519
mssh key fix
mssh key deploy prod-api --key id_ed25519_prod

# ~/.ssh/config eşitle, şifreli yedek (AES-256-GCM)
mssh sync
mssh export yedek.json --passphrase "parola"
mssh import yedek.json --passphrase "parola"

# OpenSSH durumunu kontrol et
mssh doctor
```

---

## 5. MCP

MSSH, `stdio` üzerinden MCP sunucusu içerir. `mssh mcp-config` istemci yapılandırmasını yazdırır:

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

---

## Lisans

GNU General Public License v3.0 (GPL-3.0) - [LICENSE](LICENSE).
