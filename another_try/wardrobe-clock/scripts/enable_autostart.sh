#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="$(id -un)"
HOME_DIR="$HOME"
if [[ ! -x "$ROOT/.venv/bin/python" ]]; then
  echo "Run scripts/install_pi.sh first (.venv is missing)." >&2; exit 1
fi
chmod +x "$ROOT/scripts/start_kiosk.sh"
SERVICE="[Unit]
Description=Wardrobe Clock local application
After=network-online.target graphical.target
Wants=network-online.target

[Service]
Type=simple
User=$USER_NAME
WorkingDirectory=$ROOT
Environment=WARDROBE_DATA_DIR=$ROOT/data
Environment=WARDROBE_LOCAL_PORT=5000
Environment=WARDROBE_REMOTE_PORT=8080
Environment=WARDROBE_DISPLAY_BACKEND=auto
Environment=DISPLAY=:0
Environment=XAUTHORITY=$HOME_DIR/.Xauthority
ExecStart=$ROOT/.venv/bin/python $ROOT/run.py
Restart=on-failure
RestartSec=3
TimeoutStopSec=10

[Install]
WantedBy=multi-user.target
"
printf '%s' "$SERVICE" | sudo tee /etc/systemd/system/wardrobe-clock.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now wardrobe-clock.service
mkdir -p "$HOME_DIR/.config/autostart"
cat > "$HOME_DIR/.config/autostart/wardrobe-clock.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Wardrobe Clock
Comment=Landscape touchscreen clock and wardrobe
Exec=$ROOT/scripts/start_kiosk.sh
Terminal=false
X-GNOME-Autostart-enabled=true
EOF
printf '\nService and kiosk autostart enabled.\n'
printf 'Service status: systemctl status wardrobe-clock.service\n'
printf 'Logs: journalctl -u wardrobe-clock.service -n 100 --no-pager\n'
printf 'PC Access remains OFF after every boot.\n'
