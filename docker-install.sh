#!/usr/bin/env sh
# MSSH Docker Installer for Linux & macOS
# Builds the MSSH Docker image and installs a host 'mssh' command in PATH.
set -e

MSSH_IMAGE="${MSSH_DOCKER_IMAGE:-mssh:latest}"
MSSH_REPO_URL="${MSSH_DOCKER_REPO:-https://github.com/djtvyutube/Mssh.git#main}"

echo "================================================================"
echo " MSSH // DOCKER INSTALLER FOR LINUX & MACOS"
echo "================================================================"

if ! command -v docker >/dev/null 2>&1; then
  echo "[ERR] Docker is not installed or not in PATH."
  echo "      Install Docker first: https://docs.docker.com/get-docker/"
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "[ERR] Docker daemon is not running or current user lacks permission."
  echo "      Start Docker (or run with sudo / add user to the docker group)."
  exit 1
fi

echo "[OK] Docker detected: $(docker --version)"

SCRIPT_DIR=""
if [ -n "${0:-}" ] && [ -f "$0" ]; then
  SCRIPT_DIR="$(cd -P "$(dirname "$0")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/Dockerfile" ] && [ -f "$SCRIPT_DIR/package.json" ]; then
  echo "[INFO] Building Docker image ($MSSH_IMAGE) from local directory: $SCRIPT_DIR"
  docker build -t "$MSSH_IMAGE" "$SCRIPT_DIR"
else
  echo "[INFO] Building Docker image ($MSSH_IMAGE) from $MSSH_REPO_URL"
  docker build -t "$MSSH_IMAGE" "$MSSH_REPO_URL"
fi

if [ "$(id -u)" -eq 0 ] || [ -w "/usr/local/bin" ]; then
  TARGET_BIN="/usr/local/bin"
else
  TARGET_BIN="$HOME/.local/bin"
fi

mkdir -p "$TARGET_BIN"
mkdir -p "$HOME/.mssh" "$HOME/.ssh" 2>/dev/null || true

WRAPPER_PATH="$TARGET_BIN/mssh"

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/docker/mssh" ]; then
  cp -f "$SCRIPT_DIR/docker/mssh" "$WRAPPER_PATH"
else
  cat <<'EOF' > "$WRAPPER_PATH"
#!/usr/bin/env sh
# MSSH Docker Host Wrapper (Linux / macOS / WSL / Git Bash)
set -e

MSSH_IMAGE="${MSSH_DOCKER_IMAGE:-mssh:latest}"
MSSH_REPO_URL="${MSSH_DOCKER_REPO:-https://github.com/djtvyutube/Mssh.git#main}"
MSSH_UPDATE_EXIT_CODE=75

if ! command -v docker >/dev/null 2>&1; then
  echo "[ERR] Docker is not installed or not in PATH." >&2
  exit 1
fi

rebuild_image() {
  echo "[INFO] Updating MSSH Docker image ($MSSH_IMAGE) from $MSSH_REPO_URL..."
  if [ "${MSSH_DOCKER_PULL:-0}" = "1" ]; then
    docker pull "$MSSH_IMAGE"
  else
    docker build --no-cache -t "$MSSH_IMAGE" "$MSSH_REPO_URL"
  fi
  NEW_VER="$(docker run --rm -e MSSH_DOCKER=1 "$MSSH_IMAGE" --version 2>/dev/null || true)"
  if [ -n "$NEW_VER" ]; then
    echo "[OK] MSSH Docker image updated: $NEW_VER"
  else
    echo "[OK] MSSH Docker image updated."
  fi
}

case "${1:-}" in
  update|upgrade|self-update)
    rebuild_image
    exit 0
    ;;
esac

mkdir -p "$HOME/.mssh" "$HOME/.ssh" 2>/dev/null || true

run_container() {
  IS_MCP=0
  if [ "${1:-}" = "mcp" ] || [ "${1:-}" = "mcp-server" ]; then
    IS_MCP=1
  fi

  TTY_FLAGS="-i"
  if [ "$IS_MCP" -eq 0 ] && [ -t 0 ] && [ -t 1 ]; then
    TTY_FLAGS="-it"
  fi

  NET_ARGS=""
  UNAME_S="$(uname -s 2>/dev/null || echo Linux)"
  if [ "$UNAME_S" = "Linux" ]; then
    NET_ARGS="--network host"
  else
    NET_ARGS="--add-host=host.docker.internal:host-gateway"
  fi

  SSH_AGENT_MOUNT=""
  SSH_AGENT_ENV=""
  if [ -n "${SSH_AUTH_SOCK:-}" ] && [ -S "${SSH_AUTH_SOCK}" ]; then
    SSH_AGENT_MOUNT="$SSH_AUTH_SOCK:/ssh-agent"
    SSH_AGENT_ENV="SSH_AUTH_SOCK=/ssh-agent"
  elif [ "$UNAME_S" = "Darwin" ]; then
    SSH_AGENT_MOUNT="/run/host-services/ssh-auth.sock:/ssh-agent"
    SSH_AGENT_ENV="SSH_AUTH_SOCK=/ssh-agent"
  fi

  if [ -n "$SSH_AGENT_MOUNT" ]; then
    docker run --rm $TTY_FLAGS $NET_ARGS \
      -e "MSSH_DOCKER=1" \
      -e "MSSH_DOCKER_WRAPPER=1" \
      -e "MSSH_DOCKER_IMAGE=$MSSH_IMAGE" \
      -e "TERM=${TERM:-xterm-256color}" \
      -e "COLORTERM=${COLORTERM:-truecolor}" \
      -e "LANG=${LANG:-en_US.UTF-8}" \
      -e "$SSH_AGENT_ENV" \
      -v "$HOME/.mssh:/root/.mssh" \
      -v "$HOME/.ssh:/root/.ssh" \
      -v "$SSH_AGENT_MOUNT" \
      "$MSSH_IMAGE" "$@"
  else
    docker run --rm $TTY_FLAGS $NET_ARGS \
      -e "MSSH_DOCKER=1" \
      -e "MSSH_DOCKER_WRAPPER=1" \
      -e "MSSH_DOCKER_IMAGE=$MSSH_IMAGE" \
      -e "TERM=${TERM:-xterm-256color}" \
      -e "COLORTERM=${COLORTERM:-truecolor}" \
      -e "LANG=${LANG:-en_US.UTF-8}" \
      -v "$HOME/.mssh:/root/.mssh" \
      -v "$HOME/.ssh:/root/.ssh" \
      "$MSSH_IMAGE" "$@"
  fi
}

while true; do
  set +e
  run_container "$@"
  EXIT_CODE=$?
  set -e

  if [ "$EXIT_CODE" -eq "$MSSH_UPDATE_EXIT_CODE" ]; then
    rebuild_image
    continue
  fi

  exit "$EXIT_CODE"
done
EOF
fi

chmod +x "$WRAPPER_PATH"
echo "[OK] Installed Docker launcher: $WRAPPER_PATH"

case ":$PATH:" in
  *":$TARGET_BIN:"*)
    echo "[OK] $TARGET_BIN is already in PATH."
    ;;
  *)
    for RC in "$HOME/.bashrc" "$HOME/.bash_profile" "$HOME/.zshrc" "$HOME/.profile" "$HOME/.config/fish/config.fish"; do
      RC_DIR="$(dirname "$RC")"
      [ -d "$RC_DIR" ] || mkdir -p "$RC_DIR" 2>/dev/null || true
      if [ -f "$RC" ] || [ "$RC" = "$HOME/.bashrc" ] || [ "$RC" = "$HOME/.profile" ]; then
        touch "$RC" 2>/dev/null || true
        if [ -w "$RC" ] && ! grep -q "$TARGET_BIN" "$RC" 2>/dev/null; then
          if [ "${RC##*.}" = "fish" ]; then
            printf '\n# MSSH CLI\nfish_add_path "%s"\n' "$TARGET_BIN" >> "$RC"
          else
            printf '\n# MSSH CLI\nexport PATH="%s:$PATH"\n' "$TARGET_BIN" >> "$RC"
          fi
          echo "[OK] Added $TARGET_BIN to $RC"
        fi
      fi
    done
    ;;
esac

echo "================================================================"
echo " [OK] MSSH DOCKER INSTALLATION COMPLETE"
echo " Run 'mssh' from any terminal to open MSSH inside Docker."
echo " Run 'mssh update' anytime to rebuild with the latest version."
echo "================================================================"
