# MSSH - SSH Bağlantı Menüsü, Anahtar Yöneticisi ve MCP Sunucusu

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.4 - SSH BAGLANTI MENUSU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SISTEM    : Windows 10 / 11 / Server, Linux & Docker
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [HAZIR]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  KAYITLAR  : Sunucular & SSH Anahtarlari
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MOD       : Mevcut Terminal / Yeni Pencere / Docker
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Dil / Language:** **[English Documentation (README.md)](README.md)** | **Türkçe (Mevcut)**

[![Docker Hub](https://img.shields.io/badge/Docker%20Hub-djtvyutube%2Fmssh-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://hub.docker.com/r/djtvyutube/mssh)
[![Docker Surumu](https://img.shields.io/badge/Imaj-v1.0.4%20%7C%20latest-1D63ED?style=for-the-badge)](https://hub.docker.com/r/djtvyutube/mssh/tags)
[![GitHub Release](https://img.shields.io/badge/Surum-v1.0.4-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/djtvyutube/Mssh/releases/tag/v1.0.4)
[![Lisans: GPL-3.0](https://img.shields.io/badge/Lisans-GPL--3.0-444444?style=for-the-badge)](LICENSE)

---

## Genel Bakış

MSSH, Windows ve Linux'ta SSH sunucularını yönetmek için komut satırı aracı ve terminal menüsüdür. Sunucu başına `.bat`/`.sh` dosyası ve uzun `ssh` komutları gerektirmez.

### Özellikler

- **Bağlanınca kapanır**: Bağlantıyı yerel OpenSSH istemcisine (`ssh` / `ssh.exe`) devredip çıkar. Arka planda çalışmaz.
- **İlk açılışta içe aktarma**: Güncelleme kontrolü yapar ve `~/.ssh/config`, `~/.ssh/known_hosts`, terminal geçmişi (PowerShell, Bash, Zsh, Fish) ve PuTTY kayıtlarındaki bağlantıları eklemeyi önerir.
- **LAN tarama**: Yerel `/24` ağındaki açık SSH portlarını tarar, banner ve cihaz adını okur, listeye ekler (menüde `N` veya `mssh scan --add`).
- **Kendini güncelleme**: Ayarlar sekmesinde `[6]` veya `mssh update` (hem yerel kurulumda hem de Docker başlatıcısı ile kurulumda çalışır).
- **Docker modu**: Bilgisayara Node.js veya Git kurmadan MSSH'yi Docker içinde çalıştırır; herhangi bir terminalde `mssh` yazınca doğrudan açılır.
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

## 3B. Docker ile Kurulum (Bilgisayara Node.js veya Git Kurmadan)

```text
+----------------------------------------------------------------------+
|  RESMI DOCKER HUB IMAJI                                              |
|  Adres    : https://hub.docker.com/r/djtvyutube/mssh                 |
|  Indir    : docker pull djtvyutube/mssh:latest                       |
|  Etiket   : latest, 1.0.4                                            |
+----------------------------------------------------------------------+
```

Aracı doğrudan bilgisayarınıza kurmak istemiyorsanız Docker Hub'daki hazır imajı çekebilir veya yerelde derleyebilirsiniz. Docker kurulum scripti ayrıca `PATH` içine hafif bir `mssh` başlatıcısı yerleştirir; böylece herhangi bir terminalde `mssh` yazdığınızda doğrudan container içinde açılır.

### Docker Hub'dan Hızlı Çalıştırma (Derleme Gerekmez)

#### Linux ve macOS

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

### Seçenek A: Tek Komutla Docker Kurulumu (Git ve Node.js Gerekmez)

#### Linux ve macOS

```bash
curl -fsSL https://raw.githubusercontent.com/djtvyutube/Mssh/main/docker-install.sh | sh
```

#### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/djtvyutube/Mssh/main/docker-install.ps1 | iex
```

### Seçenek B: Depoyu Klonlayarak Docker Kurulumu

#### Linux ve macOS

```bash
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
chmod +x docker-install.sh
./docker-install.sh
# veya: ./install.sh --docker
```

#### Windows (CMD / PowerShell)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\docker-install.cmd
# veya: .\install.cmd --docker
```

Kurulumdan sonra yeni bir terminal açıp `mssh`, `mssh prod-api`, `mssh ls`, `mssh doctor` veya `mssh mcp` komutlarını yerel kurulumdaki gibi kullanabilirsiniz.

### Seçenek C: Docker Compose veya Manuel `docker run`

`docker compose` ile:

```bash
docker compose build
docker compose run --rm mssh
```

Manuel `docker run` (Linux):

```bash
docker build -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
docker run --rm -it --network host \
  -e TERM=xterm-256color \
  -v "$HOME/.mssh:/root/.mssh" \
  -v "$HOME/.ssh:/root/.ssh" \
  mssh:latest
```

Manuel `docker run` (Windows PowerShell):

```powershell
docker build -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
docker run --rm -it --add-host=host.docker.internal:host-gateway `
  -e TERM=xterm-256color `
  -v "${env:USERPROFILE}\.mssh:/root/.mssh" `
  -v "${env:USERPROFILE}\.ssh:/root/.ssh" `
  mssh:latest
```

### Docker Modunda Kalıcı Veriler, SSH Anahtarları ve Ağ Davranışı

- **Kayıtlı sunucular ve ayarlar**: Ana makinedeki `~/.mssh` (Windows: `%USERPROFILE%\.mssh`) klasörü container içinde `/root/.mssh` olarak bağlanır. Container kapansa veya güncellense de veriler korunur.
- **SSH anahtarları ve `~/.ssh/config`**: Ana makinedeki `~/.ssh` (Windows: `%USERPROFILE%\.ssh`) klasörü `/root/.ssh` olarak bağlanır. Windows Docker Desktop üzerinde NTFS bağlantısı anahtar izinlerini `0777` gösterse bile MSSH, `ssh` veya `sftp` başlatmadan önce anahtarın `0600` izinli bir kopyasını `/tmp` içine alır; OpenSSH izin hatası vermez.
- **SSH agent yönlendirme**: Linux'ta `SSH_AUTH_SOCK` aktifse başlatıcı soketi otomatik bağlar. macOS Docker Desktop'ta `/run/host-services/ssh-auth.sock` otomatik bağlanır.
- **Ağ erişimi**: Linux'ta başlatıcı `--network host` kullanır; bu sayede LAN tarama (`mssh scan`) ve `localhost` bağlantıları doğrudan çalışır. Windows ve macOS'ta bridge ağı kullanılır ve `host.docker.internal` otomatik eklenir; ana makinedeki servislere erişmek için `host.docker.internal` adresini kullanabilirsiniz.
- **Yeni pencere modu (`-w`)**: Container içinden ana makinede yeni terminal penceresi açılamadığı için MSSH otomatik olarak mevcut terminalde bağlanır.

### Docker İçindeyken MSSH Nasıl Güncellenir?

`--rm` ile çalışan container dosya sistemi geçicidir; container içindeki dosyaları değiştirmek çıkışta kaybolur. Bu yüzden Docker güncellemesi iki şekilde yapılır:

1. **Docker başlatıcısı (`docker-install.sh` / `docker-install.cmd`) ile kurulduysa**:
   - Ana makine terminalinde `mssh update` çalıştırın, **veya**
   - MSSH menüsü içinden **Ayarlar & Guncelle** sekmesine girip **`[6]`** seçeneğini çalıştırın. MSSH ana makinedeki başlatıcıya güncelleme sinyali vererek çıkar; başlatıcı `mssh:latest` imajını GitHub'dan `--no-cache` ile yeniden derler ve MSSH'yi yeni sürümle otomatik yeniden açar.
2. **Manuel `docker run` veya `docker compose` ile kullanılıyorsa**:
   ```bash
   docker build --no-cache -t mssh:latest https://github.com/djtvyutube/Mssh.git#main
   # veya docker compose ile:
   docker compose build --no-cache
   ```

### Docker Başlatıcısı Ortam Değişkenleri

- `MSSH_DOCKER_IMAGE`: İmaj adını/etiketini değiştirir (varsayılan: `mssh:latest`).
- `MSSH_DOCKER_REPO`: Güncelleme sırasında kullanılan Git adresini değiştirir (varsayılan: `https://github.com/djtvyutube/Mssh.git#main`).
- `MSSH_DOCKER_PULL=1`: `mssh update` sırasında `docker build` yerine `docker pull $MSSH_DOCKER_IMAGE` çalıştırır (özel registry kullananlar için).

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
