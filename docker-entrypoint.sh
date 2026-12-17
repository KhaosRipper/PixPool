#!/bin/sh
# PixPool container entrypoint: drops privileges from root to PUID:PGID after ensuring DATA_DIR permissions.
set -eu

[ "$(id -u)" = "0" ] || exec "$@"

PUID="${PUID:-99}"
PGID="${PGID:-100}"
for val in "$PUID" "$PGID"; do
  case "$val" in
    ''|*[!0-9]*|0) echo "PUID und PGID muessen Zahlen groesser 0 sein." >&2; exit 1 ;;
  esac
done

DATA_DIR="${DATA_DIR:?DATA_DIR fehlt}"
mkdir -p "$DATA_DIR"
if [ -n "$(find "$DATA_DIR" \( ! -user "$PUID" -o ! -group "$PGID" \) -print | head -n 1)" ]; then
  chown -R "$PUID:$PGID" "$DATA_DIR"
fi

exec su-exec "$PUID:$PGID" "$@"
