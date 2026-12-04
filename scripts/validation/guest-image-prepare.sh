#!/bin/bash
# Run as root ONLY in a clean, disposable Ubuntu 24.04 x86-64 image builder.
# Node 24, PostgreSQL 16, Git, Python 3, qemu-guest-agent, Chromium system
# dependencies and an independently approved source checkout must be installed.
set -euo pipefail
umask 077
test "$(id -u)" = 0
test "$#" = 1
SOURCE="$(realpath "$1")"
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test -f "$SOURCE/package-lock.json"
test -f "$SOURCE/scripts/validation/vm-guest.py"
id orire-worker >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin orire-worker
install -d -o root -g root -m 0711 /var/lib/orire-guest
install -d -m 0755 /opt/orire-cache /usr/local/libexec
install -m 0755 "$SOURCE/scripts/validation/vm-guest.py" /usr/local/libexec/orire-guest
# Cache dependencies only from reviewed policy. Build as worker, never root.
TMP="$(mktemp -d /var/tmp/orire-image.XXXXXXXX)"
trap 'rm -rf "$TMP"' EXIT
git -C "$SOURCE" archive HEAD | tar -x -C "$TMP"
chown -R orire-worker:orire-worker "$TMP"
install -d -o orire-worker -g orire-worker -m 0755 /opt/orire-cache/browsers
runuser -u orire-worker -- env HOME=/home/orire-worker PATH=/usr/local/bin:/usr/bin:/bin PLAYWRIGHT_BROWSERS_PATH=/opt/orire-cache/browsers bash -c 'cd "$1"; npm ci --no-audit --no-fund; npx --no-install playwright install chromium; npm cache verify' _ "$TMP"
# Prisma's generated engines and browser executables must be available offline.
# npm ci --offline in a fresh checkout must pass before approving the image.
systemctl start postgresql
runuser -u postgres -- psql -v ON_ERROR_STOP=1 -c "CREATE ROLE orire LOGIN PASSWORD 'orire';"
runuser -u postgres -- createdb -O orire orire_e2e_vm
systemctl enable postgresql qemu-guest-agent
# No reusable credentials; image builder must remove source and private
# package registry configuration and inspect all caches before sealing.
printf '%s\n' "Guest preparation complete. Perform offline smoke test and image review before sealing."
