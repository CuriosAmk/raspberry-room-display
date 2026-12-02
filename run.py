#!/usr/bin/env python3
"""Start the loopback-only touchscreen application.

PC Access starts a separate LAN listener only when enabled in the local UI.
"""
import os
import sys

try:
    from werkzeug.serving import make_server
    from wardrobe import create_app
except ModuleNotFoundError as exc:
    print(
        f"Missing Python package: {exc.name}. Install the project dependencies first:\n"
        "  python3 -m venv .venv\n"
        "  .venv/bin/pip install -r requirements.txt\n"
        "Then start with: .venv/bin/python run.py",
        file=sys.stderr,
    )
    raise SystemExit(2) from exc

app = create_app()
port = int(os.environ.get("WARDROBE_LOCAL_PORT", "5000"))
server = make_server("127.0.0.1", port, app, threaded=True)
print(f"Wardrobe Clock is ready at http://127.0.0.1:{port}", flush=True)
print("PC Access is OFF. No LAN wardrobe listener is running.", flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    server.server_close()
    app.extensions["remote_server"].stop()
    app.extensions["display_manager"].stop()
