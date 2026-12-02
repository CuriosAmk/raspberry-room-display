#!/usr/bin/env python3
"""Start the loopback-only touchscreen application.

PC Access starts a separate LAN listener only when enabled in the local UI.
"""
import os
from werkzeug.serving import make_server
from wardrobe import create_app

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
