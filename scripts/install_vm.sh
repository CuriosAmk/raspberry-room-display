#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
mkdir -p data/images data/references
chmod 700 data
printf '\nInstalled. Start with:\n  cd %s\n  .venv/bin/python run.py\n' "$ROOT"
