#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [[ -x .venv/bin/python ]]; then PYTHON=.venv/bin/python; else PYTHON=python3; fi
if command -v node >/dev/null 2>&1; then
  node tests/test_processor.cjs
else
  echo "Node.js is not installed; skipping the standalone browser-processor regression."
fi
"$PYTHON" -m pytest -q
