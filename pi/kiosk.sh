#!/usr/bin/env bash
# Starts Chromium full-screen on the Pi's touchscreen and signs it in as the
# "kiosk" using the secret key in data/kiosk.key (generated on first start).
# Autostart it, e.g. in ~/.config/labwc/autostart (Bookworm) or via
# ~/.config/autostart/roomclock.desktop (older Raspberry Pi OS).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3000}"
KEY_FILE="$APP_DIR/data/kiosk.key"

# wait for the web app to come up
for _ in $(seq 1 60); do
  curl -fs "http://localhost:$PORT/api/health" >/dev/null && break
  sleep 1
done

# the app creates the key lazily; make sure it exists
mkdir -p "$APP_DIR/data"
[ -f "$KEY_FILE" ] || (umask 077 && openssl rand -hex 24 > "$KEY_FILE")
KEY="$(tr -d '\n' < "$KEY_FILE")"

# Landscape: rotate in the OS, not in the browser. Examples (pick yours):
#   Bookworm/Wayland:  wlr-randr --output DSI-1 --transform 90   (or use the Screen Configuration tool)
#   Older/X11:         xrandr -o left        + rotate touch via a libinput matrix
# Hide the mouse cursor: sudo apt install unclutter (X11) – the UI already hides it on touch screens.

CHROMIUM="$(command -v chromium-browser || command -v chromium)"

exec "$CHROMIUM" \
  --kiosk "http://localhost:$PORT/api/kiosk?key=$KEY" \
  --user-data-dir="$HOME/.config/roomclock-chromium" \
  --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
  --disable-pinch --overscroll-history-navigation=0 \
  --password-store=basic --check-for-update-interval=31536000 \
  --enable-features=OverlayScrollbar
