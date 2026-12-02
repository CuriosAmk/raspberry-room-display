#!/usr/bin/env bash
set -u
URL="http://127.0.0.1:5000"
# The service is loopback-only until PC Access is deliberately enabled.
for _ in $(seq 1 60); do
  if curl -fsS "$URL/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
if command -v chromium >/dev/null 2>&1; then BROWSER=chromium
elif command -v chromium-browser >/dev/null 2>&1; then BROWSER=chromium-browser
elif command -v google-chrome >/dev/null 2>&1; then BROWSER=google-chrome
else echo "Chromium is not installed" >&2; exit 1; fi
# No resolution is assumed: Chromium uses the actual output, and CSS adapts.
exec "$BROWSER" \
  --kiosk "$URL" \
  --noerrdialogs \
  --disable-session-crashed-bubble \
  --disable-infobars \
  --disable-features=Translate \
  --overscroll-history-navigation=0 \
  --disable-pinch \
  --check-for-update-interval=31536000
