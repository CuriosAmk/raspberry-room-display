import sqlite3

from wardrobe.auth import LoginLimiter
import wardrobe.auth as auth_module


def remote_client(app, address="192.168.1.50"):
    client = app.test_client()
    client.environ_base["REMOTE_ADDR"] = address
    return client


def test_first_run_auth_hash_sessions_and_pc_gate(app):
    app.config["PC_ACCESS_ENABLED"] = True
    remote = remote_client(app)
    state = remote.get("/api/auth/state").get_json()
    assert state["setup_required"] is True and state["authenticated"] is False and state["local"] is False
    headers = {"X-CSRF-Token": state["csrf"]}
    assert remote.get("/api/items").status_code == 401
    weak = remote.post("/api/auth/setup", json={"password": "short", "confirm": "short"}, headers=headers)
    assert weak.status_code == 400
    mismatch = remote.post("/api/auth/setup", json={"password": "a-secure-password", "confirm": "different-password"}, headers=headers)
    assert mismatch.status_code == 400
    created = remote.post("/api/auth/setup", json={"password": "a-secure-password", "confirm": "a-secure-password"}, headers=headers)
    assert created.status_code == 201
    cookie = created.headers["Set-Cookie"]
    assert "HttpOnly" in cookie and "SameSite=Lax" in cookie
    connection = sqlite3.connect(app.config["DATABASE"])
    stored = connection.execute("SELECT password_hash FROM users WHERE id=1").fetchone()[0]
    connection.close()
    assert stored.startswith("$argon2id$")
    assert "a-secure-password" not in stored
    assert remote.get("/api/items").status_code == 200

    new_csrf = created.get_json()["csrf"]
    assert remote.post("/api/auth/logout", json={}, headers={"X-CSRF-Token": new_csrf}).status_code == 200
    state = remote.get("/api/auth/state").get_json()
    headers = {"X-CSRF-Token": state["csrf"]}
    wrong = remote.post("/api/auth/login", json={"password": "definitely-wrong"}, headers=headers)
    assert wrong.status_code == 401
    right = remote.post("/api/auth/login", json={"password": "a-secure-password"}, headers=headers)
    assert right.status_code == 200
    assert remote.get("/api/items").status_code == 200
    app.config["PC_ACCESS_ENABLED"] = False
    assert remote.get("/api/items").status_code == 503


def test_login_rate_limit_and_public_source_denied(app):
    app.config["PC_ACCESS_ENABLED"] = True
    local = app.test_client()
    token = local.get("/api/auth/state").get_json()["csrf"]
    assert local.post("/api/auth/setup", json={"password": "rate-limit-password", "confirm": "rate-limit-password"}, headers={"X-CSRF-Token": token}).status_code == 201
    auth_module.limiter = LoginLimiter()
    remote = remote_client(app, "192.168.1.77")
    csrf = remote.get("/api/auth/state").get_json()["csrf"]
    for attempt in range(5):
        response = remote.post("/api/auth/login", json={"password": f"wrong-{attempt}"}, headers={"X-CSRF-Token": csrf})
        assert response.status_code == 401
    limited = remote.post("/api/auth/login", json={"password": "rate-limit-password"}, headers={"X-CSRF-Token": csrf})
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) > 0
    public = remote_client(app, "8.8.8.8")
    assert public.get("/api/auth/state").status_code == 403


def test_csrf_required_and_local_only_pc_switch(app, client):
    assert client.post("/api/items/batch", json={"items": []}).status_code == 400
    app.config["PC_ACCESS_ENABLED"] = True
    remote = remote_client(app)
    state = remote.get("/api/auth/state").get_json()
    remote.post("/api/auth/setup", json={"password": "remote-only-password", "confirm": "remote-only-password"}, headers={"X-CSRF-Token": state["csrf"]})
    denied = remote.post("/api/pc-access", json={"enabled": False}, headers={"X-CSRF-Token": remote.get("/api/auth/state").get_json()["csrf"]})
    assert denied.status_code == 403
