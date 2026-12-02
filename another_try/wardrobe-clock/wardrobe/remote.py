"""A genuinely separate LAN listener controlled by the touchscreen switch."""
from __future__ import annotations

import ipaddress
import socket
import threading

from werkzeug.serving import make_server


def lan_ipv4() -> str:
    # UDP connect chooses the outbound interface without sending application data.
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("192.168.1.1", 9))
        address = sock.getsockname()[0]
        ipaddress.IPv4Address(address)
        return address
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


class RemoteServerManager:
    def __init__(self, app, host="0.0.0.0", port=8080):
        self.app = app
        self.host = host
        self.port = int(port)
        self._server = None
        self._thread = None
        self._lock = threading.RLock()
        self.last_error = None

    @property
    def enabled(self) -> bool:
        return bool(self._thread and self._thread.is_alive() and self._server)

    def start(self) -> dict:
        with self._lock:
            if self.enabled:
                return self.status()
            try:
                server = make_server(self.host, self.port, self.app, threaded=True)
            except OSError as exc:
                self.last_error = f"Could not open port {self.port}: {exc}"
                self.app.logger.error(self.last_error)
                raise RuntimeError(self.last_error) from exc
            self._server = server
            self.last_error = None
            self._thread = threading.Thread(
                target=server.serve_forever, name="pc-access-http", daemon=True
            )
            self._thread.start()
            self.app.logger.info("PC Access enabled on port %s", self.port)
            return self.status()

    def stop(self) -> dict:
        with self._lock:
            server = self._server
            thread = self._thread
            self._server = None
            self._thread = None
        if server is not None:
            server.shutdown()
            server.server_close()
        if thread is not None:
            thread.join(timeout=3)
        self.app.config["PC_ACCESS_ENABLED"] = False
        self.app.logger.info("PC Access disabled; LAN socket closed")
        return self.status()

    def status(self) -> dict:
        enabled = self.enabled
        self.app.config["PC_ACCESS_ENABLED"] = enabled
        address = lan_ipv4()
        return {
            "enabled": enabled,
            "url": f"http://{address}:{self.port}" if enabled else None,
            "port": self.port,
            "status": "Listening on the local network" if enabled else "Off — no network listener",
            "error": self.last_error,
        }
