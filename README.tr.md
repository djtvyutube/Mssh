a# MSSH - SSH Bağlantı Menüsü, Anahtar Yöneticisi ve MCP Sunucusu

```text
  ███╗   ███╗ ███████╗ ███████╗ ██╗  ██╗  |  MSSH // v1.0.2 - SSH BAGLANTI MENUSU
  ████╗ ████║ ██╔════╝ ██╔════╝ ██║  ██║  |  SISTEM    : Windows 10 / 11 / Server & Tum Linux Dagitimlari
  ██╔████╔██║ ███████╗ ███████╗ ███████║  |  SSH       : OpenSSH [HAZIR]
  ██║╚██╔╝██║ ╚════██║ ╚════██║ ██╔══██║  |  KAYITLAR  : Sunucular & SSH Anahtarlari
  ██║ ╚═╝ ██║ ███████║ ███████║ ██║  ██║  |  MOD       : Mevcut Terminal / Yeni Pencere
  ╚═╝     ╚═╝ ╚══════╝ ╚══════╝ ╚═╝  ╚═╝  +----------------------------------------------------------
```

**Dil / Language:** **[English Documentation (README.md)](README.md)** | **Türkçe (Mevcut)**

---

## Genel Bakış

**Mssh** (`https://github.com/djtvyutube/Mssh`), birden fazla sunucusu olan veya sık sık SSH ile bağlanması gereken ortamlarda her sunucu için ayrı `.bat` / `.sh` dosyaları oluşturmak ya da terminalden uzun `ssh` komutları yazmak istemeyenler için geliştirilmiş; **Windows 10, Windows 11, Windows Server ve tüm Linux dağıtımlarında** çalışan bir komut satırı aracı ve etkileşimli terminal menüsüdür.

### Temel Özellikler

- **Bağlandıktan Sonra Tamamen Kapanır**: `mssh` kendi içinde ayrı bir SSH protokolü çalıştırmaz ve bağlantınız süresince arka planda açık kalmaz. Sunucuyu seçip bağlandığınız anda bağlantıyı işletim sisteminin doğal OpenSSH istemcisine (`ssh` / `ssh.exe`) devreder ve kendisini tamamen kapatır.
- **İlk Açılışta Önceki SSH Bağlantılarını Otomatik Alma**: İlk kez çalıştırıldığında GitHub deposundan güncel sürümü kontrol eder ve önceki SSH bağlantılarınızı almak isteyip istemediğinizi sorar. Onayladığınızda `~/.ssh/config`, `~/.ssh/known_hosts`, terminal geçmişi (PowerShell, Bash, Zsh, Fish) ve Windows PuTTY kayıtlarını tarayarak tüm eski bağlantılarınızı otomatik olarak listeye ekler.
- **Ağdan Otomatik SSH Tarama (LAN Scanner)**: Bulunduğunuz yerel ağdaki (`/24` alt ağı) açık SSH sunucularını (`22` veya özel port) saniyeler içinde paralel olarak tarar, sunucu başlığını (banner) ve cihaz adını bulur ve tek tuşla listenize ekler (Menüde `[N]` tuşu veya `mssh scan --add`).
- **Ayarlardan ve Komut Satırından Kendini Güncelleme**: Ayarlar sekmesinde (`4:AYARLAR`) `[U]` tuşuna basarak veya `mssh update` komutuyla `https://github.com/djtvyutube/Mssh` deposundaki en güncel sürümü indirip kendini otomatik günceller.
- **İşletim Sistemi Diline Göre Otomatik Türkçe / İngilizce**: Başlangıçta işletim sisteminizin dilini otomatik algılar ve arayüzü Türkçe veya İngilizce açar. İstediğiniz zaman Ayarlar sekmesinde `[L]` tuşuyla veya `mssh config set lang tr|en` komutuyla dili değiştirebilirsiniz.
- **Kapsamlı SSH Anahtar (`Key`) Yönetimi ve İzin Onarımı**: `~/.ssh` klasöründeki anahtarları listeler, `ssh-keygen` ile yeni anahtar üretir, Windows (`icacls`) ve Linux (`chmod 600`) üzerindeki açık anahtar izni hatalarını tek tuşla onarır ve public key dosyanızı sunucuya yükler (`mssh key deploy`).
- **Yapay Zeka (MCP) Desteği**: Yapay zeka araçlarının (`Claude Desktop`, `Cursor`, `Antigravity`, `Windsurf`) sunucularınızı listelemesi, ağ taraması yapması, sizin için yeni pencerede SSH bağlantısı açması ve izin verdiğiniz sunucularda komut çalıştırması için yerleşik MCP sunucusu (`mssh mcp`) içerir.

---

## 1. Kurulum Öncesi Gereksinimler (Git ve Node.js Kurulumu)

`mssh` kurulumuna başlamadan önce bilgisayarınızda **Git** ve **Node.js (v18 veya üzeri)** kurulu olmalıdır.

### Windows'ta Git ve Node.js Kurulumu (Windows 10 / 11 / Windows Server)

**PowerShell** veya **Komut İstemi (CMD)** penceresini açıp Windows Paket Yöneticisi (`winget`) ile her ikisini tek seferde kurabilirsiniz:

```powershell
winget install --id Git.Git -e --source winget
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

*(Alternatif olarak kurulum dosyalarını doğrudan https://git-scm.com/download/win ve https://nodejs.org/ adreslerinden indirip kurabilirsiniz.)*

Kurulum bittikten sonra terminali kapatıp yeniden açın ve sürümleri doğrulayın:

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

## 2. A'dan Z'ye Windows ve Linux'ta SSH Açma ve Yapılandırma Rehberi

`mssh`, bağlantıları işletim sisteminin doğal OpenSSH istemcisi (`ssh`) üzerinden başlatır. Bilgisayarınızda veya bağlanacağınız karşı sunucuda SSH henüz aktif değilse aşağıdaki adımlarla eksiksiz olarak açabilirsiniz.

### A. Windows'ta SSH Açma (Windows 10, Windows 11 ve Windows Server)

#### 1. OpenSSH İstemcisini (Client) Açma (`mssh` çalıştıracağınız bilgisayarda)
**PowerShell'i Yönetici Olarak (Run as Administrator)** açın ve OpenSSH İstemcisinin durumunu kontrol edin:

```powershell
Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'
```

Eğer `State` karşısında `NotPresent` yazıyorsa şu komutla kurun:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
```

*(Windows Arayüzünden Açmak İçin: **Ayarlar > Sistem > İsteğe bağlı özellikler** (Windows 10'da **Uygulamalar > İsteğe bağlı özellikler**) menüsüne girin, **Özellik ekle** butonuna tıklayın, **OpenSSH İstemcisi (OpenSSH Client)** seçeneğini bulup yükleyin.)*

#### 2. Bağlanmak İstediğiniz Bir Windows Bilgisayarda / Sunucuda OpenSSH Sunucusunu (`sshd`) Açma
Başka bir bilgisayardan SSH ile bağlanmak istediğiniz bir Windows 10, Windows 11 veya Windows Server makine varsa, o makinede **Yönetici PowerShell** açarak şu komutları sırasıyla çalıştırın:

```powershell
# 1. OpenSSH Server bileşenini yükle
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0

# 2. SSH sunucu servisini (sshd) başlat
Start-Service sshd

# 3. Bilgisayar her açıldığında sshd servisinin otomatik başlamasını sağla
Set-Service -Name sshd -StartupType 'Automatic'

# 4. (İsteğe bağlı) SSH anahtar aracısını (ssh-agent) otomatik başlat
Set-Service -Name ssh-agent -StartupType 'Automatic'
Start-Service ssh-agent

# 5. Windows Güvenlik Duvarında (Firewall) 22 numaralı TCP portuna izin ver
if (!(Get-NetFirewallRule -Name "OpenSSH-Server-In-TCP" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -DisplayName 'OpenSSH Server (sshd)' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22
} else {
    Enable-NetFirewallRule -Name "OpenSSH-Server-In-TCP"
}
```

O Windows makinenin kullanıcı adını ve yerel IP adresini öğrenmek için:
```powershell
whoami
ipconfig
```

---

### B. Linux'ta SSH Açma ve Yapılandırma

#### 1. OpenSSH İstemci ve Sunucu Paketlerini Kurma
Kullandığınız Linux dağıtımına uygun komutu çalıştırın:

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
  # Debian/Ubuntu'da servis adı 'ssh', RHEL/Fedora/Arch'ta 'sshd' olarak geçer:
  sudo systemctl enable --now ssh 2>/dev/null || sudo systemctl enable --now sshd
  sudo systemctl status ssh 2>/dev/null || sudo systemctl status sshd
  ```
- **Alpine Linux (OpenRC)**:
  ```bash
  sudo rc-update add sshd default
  sudo rc-service sshd start
  ```

#### 3. `/etc/ssh/sshd_config` İnce Ayarları (Port, Anahtar ve Root İzni)
Linux sunucunuzda SSH portunu değiştirmek, SSH anahtarıyla girişi açmak veya parola/root girişini düzenlemek için `/etc/ssh/sshd_config` dosyasını açın:

```bash
sudo nano /etc/ssh/sshd_config
```

Dosya içindeki temel ayarlar:
```text
Port 22
PubkeyAuthentication yes
AuthorizedKeysFile .ssh/authorized_keys
PasswordAuthentication yes
PermitRootLogin prohibit-password
```

Değişiklik yaptıktan sonra servisi yeniden başlatın:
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

Linux sunucunuzun IP adresini görmek için:
```bash
ip -4 addr show | grep inet
# veya
hostname -I
```

---

## 3. MSSH Kurulumu

**Git**, **Node.js** ve **OpenSSH** hazır olduğunda `mssh` kurulumunu başlatın:

### Windows (Windows 10, Windows 11, Windows Server)

```powershell
git clone https://github.com/djtvyutube/Mssh.git
cd Mssh
.\install.cmd
```

Kurulum tamamlandığında `mssh` kendisini `%LOCALAPPDATA%\Programs\mssh\bin` ve global `PATH` içerisine kaydeder. Artık herhangi bir terminalde doğrudan `mssh` yazarak açabilirsiniz.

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

Terminalde sadece `mssh` yazıp `Enter` tuşuna basın:

```bash
mssh
```

- **İlk Başlatma Sihirbazı**: `mssh` ilk kez açıldığında GitHub deposundan güncel sürümü kontrol eder ve *"Önceki SSH bağlantılarınızı (geçmiş, config, known_hosts) tarayıp eklemek ister misiniz? (E/h)"* diye sorar. `Enter` veya `E` dediğinizde bilgisayarınızdaki tüm geçmiş bağlantıları tarar ve otomatik olarak ekler.
- **Menü Klavye Kısayolları**:
  - `Enter`: Seçili sunucuya mevcut terminalde bağlanır ve `mssh`'i tamamen kapatır.
  - `W`: Seçili sunucuya yeni bir terminal penceresinde bağlanır ve `mssh`'i kapatır.
  - `N`: Yerel ağdaki (LAN `/24`) açık SSH sunucularını otomatik tarar ve listeye ekler.
  - `I`: Bilgisayardaki önceki SSH bağlantılarını (terminal geçmişi, `config`, `known_hosts`, PuTTY) tarar ve ekler.
  - `A` / `E` / `D`: Yeni sunucu ekler (`A`), seçili sunucuyu düzenler (`E`) veya siler (`D`).
  - `T`: Seçili sunucu için DNS, TCP port gecikmesi (`ms`) ve anahtar izni testi yapar.
  - `/`: Sunucu adı, IP, kullanıcı adı, grup ve etiketlerde anlık arama yapar.
  - `G`: Gruplar arasında geçiş yapar (`ALL`, `PROD`, `STAGING`, `DEV`, `LAN`, `IMPORTED`).
  - `1` - `4` / `Tab`: `1:SUNUCULAR`, `2:SSH ANAHTARLARI`, `3:TARAMA & SENK` ve `4:AYARLAR` sekmeleri arasında geçiş yapar.
  - `U` (`4:AYARLAR` sekmesinde): GitHub deposundan en güncel sürümü çekip kendi kendini günceller.
  - `L` (`4:AYARLAR` sekmesinde): Arayüz dilini Türkçe (`TR`) ve İngilizce (`EN`) arasında değiştirir.
  - `Q` / `Esc`: Menüden çıkar.

---

### Doğrudan CLI Komutları

```bash
# Kayıtlı bir sunucuya adıyla doğrudan bağlan (bağlantı başlayınca mssh kapanır)
mssh prod-api

# Bağlantıyı yeni bir terminal penceresinde aç
mssh prod-api -w

# Yerel ağdaki (LAN) açık SSH sunucularını otomatik tara ve listeye ekle
mssh scan --add
mssh scan --subnet 192.168.1.0/24 --port 22 --add

# Bilgisayardaki önceki SSH bağlantılarını (geçmiş, config, known_hosts, PuTTY) tara ve ekle
mssh discover

# GitHub deposuna bakarak MSSH'i en güncel sürüme güncelle
mssh update

# Komut satırından yeni sunucu ekle (veya sadece 'mssh add' yazarak adım adım sihirbazı aç)
mssh add prod-api --host 203.0.113.10 --user ubuntu --port 22 --key ~/.ssh/id_ed25519 --group PROD

# ProxyJump (Atlama sunucusu) ve Port Yönlendirme (-L / -R / -D) ile sunucu ekle
mssh add internal-db --host 10.10.0.50 --user postgres --jump prod-api -L 5432:localhost:5432 -D 1080

# Kayıtlı sunucuları listele
mssh ls
mssh ls --group PROD
mssh ls --json

# Sunucu bağlantı ve gecikme testi yap
mssh test prod-api

# SSH Anahtarlarını yönet ve Windows (icacls) / Linux (chmod 600) izin hatalarını onar
mssh key ls
mssh key gen --name id_ed25519_prod --type ed25519
mssh key fix
mssh key deploy prod-api --key id_ed25519_prod

# ~/.ssh/config dosyasını eşitle veya şifreli yedek al (AES-256-GCM)
mssh sync
mssh export yedek.json --passphrase "GucluParola"
mssh import yedek.json --passphrase "GucluParola"

# Sistem ve OpenSSH kurulum durumunu kontrol et
mssh doctor
```

---

## 5. Yapay Zeka (Model Context Protocol - MCP) Bağlantısı

Yapay zeka asistanlarının `mssh` üzerinden sunucularınızı yönetebilmesi veya bağlanabilmesi için `mssh mcp-config` komutunu çalıştırarak aşağıdaki yapılandırmayı AI aracınızın (`Claude Desktop`, `Cursor`, `Antigravity`, `Windsurf`) MCP ayarlarına ekleyebilirsiniz:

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

GNU General Public License v3.0 (GPL-3.0) - detaylar için [LICENSE](LICENSE) dosyasına bakabilirsiniz.
