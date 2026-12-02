#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "$(uname -m)" != "aarch64" && "$(uname -m)" != "armv7l" ]]; then
  echo "Warning: this installer is intended for a Raspberry Pi; detected $(uname -m)."
fi
sudo apt-get update
sudo apt-get install -y python3-venv python3-pip chromium x11-xserver-utils curl
cd "$ROOT"
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/pip install --no-cache-dir -r requirements.txt
mkdir -p data/images data/references
chmod 700 data
printf '\nInstalled. Start manually with:\n  %s/.venv/bin/python %s/run.py\n' "$ROOT" "$ROOT"
printf 'For boot + kiosk autostart, run:\n  %s/scripts/enable_autostart.sh\n' "$ROOT"
