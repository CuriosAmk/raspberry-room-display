import socket
import time

import requests

from wardrobe import create_app
from wardrobe.display import SimulatedDisplay


def free_port():
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def test_pc_switch_opens_and_closes_real_socket(tmp_path, monkeypatch):
    port = free_port()
    monkeypatch.setenv("WARDROBE_REMOTE_PORT", str(port))
    data = tmp_path / "data"
    app = create_app({"TESTING": True, "DATA_DIR": str(data), "DATABASE": str(data / "db.sqlite"),
                      "IMAGE_DIR": str(data / "images"), "REFERENCE_IMAGE_DIR": str(data / "references"),
                      "DISPLAY_BACKEND": SimulatedDisplay()})
    client = app.test_client()
    token = client.get("/api/auth/state").get_json()["csrf"]
    headers = {"X-CSRF-Token": token}
    response = client.post("/api/auth/setup", json={"password": "network-test-password", "confirm": "network-test-password"}, headers=headers)
    token = response.get_json()["csrf"]; headers["X-CSRF-Token"] = token

    probe = socket.socket(); probe.settimeout(.3)
    assert probe.connect_ex(("127.0.0.1", port)) != 0
    probe.close()
    enabled = client.post("/api/pc-access", json={"enabled": True}, headers=headers)
    assert enabled.status_code == 200 and enabled.get_json()["enabled"] is True
    deadline = time.time() + 3
    while True:
        try:
            response = requests.get(f"http://127.0.0.1:{port}/api/health", timeout=.5)
            break
        except requests.ConnectionError:
            if time.time() > deadline: raise
            time.sleep(.05)
    assert response.status_code == 200 and response.json()["ok"] is True
    disabled = client.post("/api/pc-access", json={"enabled": False}, headers=headers)
    assert disabled.status_code == 200 and disabled.get_json()["enabled"] is False
    probe = socket.socket(); probe.settimeout(.3)
    assert probe.connect_ex(("127.0.0.1", port)) != 0
    probe.close()
    # Closing LAN access did not close the local application.
    assert client.get("/api/health").status_code == 200
    app.extensions["display_manager"].stop()
