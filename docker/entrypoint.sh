#!/bin/sh
set -e

mkdir -p /root/.mssh /root/.ssh 2>/dev/null || true
chmod 700 /root/.mssh 2>/dev/null || true
chmod 700 /root/.ssh 2>/dev/null || true

# Optional read-only host SSH directory mount (/host-ssh)
if [ -d "/host-ssh" ] && [ -z "$(ls -A /root/.ssh 2>/dev/null)" ]; then
  cp -a /host-ssh/. /root/.ssh/ 2>/dev/null || true
  chmod 700 /root/.ssh 2>/dev/null || true
  for f in /root/.ssh/*; do
    [ -f "$f" ] || continue
    case "$f" in
      *.pub|*/known_hosts*|*/config|*/authorized_keys)
        chmod 644 "$f" 2>/dev/null || true
        ;;
      *)
        chmod 600 "$f" 2>/dev/null || true
        ;;
    esac
  done
fi

exec /app/bin/mssh "$@"
