#!/usr/bin/env bash
set -euo pipefail
shopt -s nullglob
paths=(/sys/class/backlight/*)
if [[ ${#paths[@]} -eq 0 ]]; then
  echo "No /sys/class/backlight device exists. HDMI may need the xrandr backend instead."
  exit 0
fi
USER_NAME="$(id -un)"
sudo usermod -a -G video "$USER_NAME"
sudo tee /etc/udev/rules.d/60-wardrobe-backlight.rules >/dev/null <<'EOF'
ACTION=="add", SUBSYSTEM=="backlight", RUN+="/bin/chgrp video /sys/class/backlight/%k/brightness", RUN+="/bin/chmod g+w /sys/class/backlight/%k/brightness"
EOF
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=backlight
printf 'Configured backlight devices:\n  %s\n' "${paths[*]}"
printf 'Log out and back in so the %s account joins the video group.\n' "$USER_NAME"
printf 'The Settings page reports the active backend; test dim/off before unattended use.\n'
