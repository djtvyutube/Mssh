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

# Install self-contained runtime into permanent directory (/usr/local/lib/mssh or ~/.local/share/mssh)
# so self-updates from temporary directories never leave broken symlinks.
if [ "$(id -u)" -eq 0 ] || ( [ -w "/usr/local/bin" ] && [ -w "/usr/local/lib" ] ); then
  INSTALL_ROOT="/usr/local/lib/mssh"
  TARGET_BIN="/usr/local/bin"
else
  INSTALL_ROOT="$HOME/.local/share/mssh"
  TARGET_BIN="$HOME/.local/bin"
fi

mkdir -p "$INSTALL_ROOT/bin"
rm -rf "$INSTALL_ROOT/dist"
mkdir -p "$INSTALL_ROOT/dist"
mkdir -p "$TARGET_BIN"

cp -f "$SCRIPT_DIR/bin/mssh" "$INSTALL_ROOT/bin/mssh"
cp -f "$SCRIPT_DIR/bin/mssh.js" "$INSTALL_ROOT/bin/mssh.js"
cp -f "$SCRIPT_DIR/bin/mssh.cmd" "$INSTALL_ROOT/bin/mssh.cmd" 2>/dev/null || true
cp -rf "$SCRIPT_DIR/dist/"* "$INSTALL_ROOT/dist/"
cp -f "$SCRIPT_DIR/package.json" "$INSTALL_ROOT/package.json"

chmod +x "$INSTALL_ROOT/bin/mssh"
chmod +x "$INSTALL_ROOT/bin/mssh.js"

ln -sf "$INSTALL_ROOT/bin/mssh" "$TARGET_BIN/mssh"
echo "[OK] Installed self-contained MSSH runtime in: $INSTALL_ROOT"
echo "[OK] Installed symlink: $TARGET_BIN/mssh -> $INSTALL_ROOT/bin/mssh"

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
