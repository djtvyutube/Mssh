#!/usr/bin/env sh
# MSSH Automated Installer for All Linux Distributions & macOS
set -e

echo "================================================================"
echo " MSSH // INSTALLER FOR LINUX & POSIX SYSTEMS"
echo "================================================================"

SCRIPT_DIR="$(cd -P "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERR] Node.js (>= 18) is not installed or not in PATH."
  exit 1
fi

NODE_VER="$(node --version)"
echo "[OK] Detected Node.js $NODE_VER"

if command -v ssh >/dev/null 2>&1; then
  echo "[OK] Detected OpenSSH Client: $(command -v ssh)"
else
  echo "[WARN] OpenSSH client ('ssh') not found in PATH. Install openssh-client via your package manager."
fi

if [ ! -d "node_modules" ]; then
  echo "[INFO] Installing TypeScript build dependencies..."
  npm install --no-fund --no-audit
fi

echo "[INFO] Compiling MSSH TypeScript source..."
npm run build

chmod +x "$SCRIPT_DIR/bin/mssh"
chmod +x "$SCRIPT_DIR/bin/mssh.js"

# Choose target bin directory
if [ "$(id -u)" -eq 0 ] || [ -w "/usr/local/bin" ]; then
  TARGET_BIN="/usr/local/bin"
else
  TARGET_BIN="$HOME/.local/bin"
  mkdir -p "$TARGET_BIN"
fi

ln -sf "$SCRIPT_DIR/bin/mssh" "$TARGET_BIN/mssh"
echo "[OK] Installed symlink: $TARGET_BIN/mssh -> $SCRIPT_DIR/bin/mssh"

case ":$PATH:" in
  *":$TARGET_BIN:"*)
    echo "[OK] $TARGET_BIN is already in PATH."
    ;;
  *)
    for RC in "$HOME/.bashrc" "$HOME/.zshrc" "$HOME/.profile"; do
      if [ -f "$RC" ]; then
        if ! grep -q "$TARGET_BIN" "$RC" 2>/dev/null; then
          printf '\n# MSSH CLI\nexport PATH="%s:$PATH"\n' "$TARGET_BIN" >> "$RC"
          echo "[OK] Added $TARGET_BIN to $RC"
        fi
      fi
    done
    ;;
esac

echo "================================================================"
echo " [OK] MSSH INSTALLATION COMPLETE"
echo " Run 'mssh' from any terminal to open the interactive interface."
echo " Run 'mssh --help' for CLI commands or 'mssh mcp-config' for AI."
echo "================================================================"
