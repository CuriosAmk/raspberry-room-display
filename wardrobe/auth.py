"""Single-user authentication, CSRF protection and login throttling."""
from __future__ import annotations

import hmac
import ipaddress
import secrets
import threading
import time
from collections import defaultdict, deque
from functools import wraps

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from flask import Blueprint, current_app, jsonify, request, session

from .db import get_db, utcnow

bp = Blueprint("auth", __name__, url_prefix="/api/auth")
# 32 MiB is deliberately modest enough for a Pi 3 while remaining a real Argon2id hash.
hasher = PasswordHasher(time_cost=2, memory_cost=32768, parallelism=1)


def is_local_request() -> bool:
    try:
        return ipaddress.ip_address(request.remote_addr or "").is_loopback
    except ValueError:
        return False


def is_private_request() -> bool:
    try:
        address = ipaddress.ip_address(request.remote_addr or "")
        return address.is_private and not address.is_loopback
    except ValueError:
        return False


def is_authenticated() -> bool:
    return is_local_request() or session.get("authenticated") is True


def require_access(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not is_authenticated():
            return jsonify(error="Authentication required", code="auth_required"), 401
        return view(*args, **kwargs)
    return wrapped


def local_only(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not is_local_request():
            return jsonify(error="This control is available only on the Pi touchscreen"), 403
        return view(*args, **kwargs)
    return wrapped


def csrf_token() -> str:
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(32)
    return session["csrf"]


def password_valid(password: str) -> tuple[bool, str]:
    if not isinstance(password, str) or len(password) < 10:
        return False, "Use at least 10 characters"
    if len(password) > 256:
        return False, "Password is too long"
    if password.strip() != password:
        return False, "Password cannot start or end with spaces"
    if len(set(password)) < 4:
        return False, "Password needs more variety"
    return True, ""


class LoginLimiter:
    """Small in-memory limiter: five failures per IP in five minutes, then a cool-down."""

    def __init__(self):
        self._events = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> None:
        events = self._events[key]
        while events and events[0] < now - 300:
            events.popleft()

    def allowed(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            self._prune(key, now)
            events = self._events[key]
            if len(events) < 5:
                return True, 0
            retry = max(1, int(events[0] + 300 - now))
            return False, retry

    def fail(self, key: str) -> None:
        with self._lock:
            now = time.monotonic()
            self._prune(key, now)
            self._events[key].append(now)

    def success(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)


limiter = LoginLimiter()


def verify_password(stored: str, candidate: str) -> bool:
    try:
        return hasher.verify(stored, candidate)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


@bp.get("/state")
def state():
    configured = get_db().execute("SELECT 1 FROM users WHERE id=1").fetchone() is not None
    return jsonify(
        setup_required=not configured,
        authenticated=is_authenticated(),
        local=is_local_request(),
        csrf=csrf_token(),
    )


@bp.post("/setup")
def setup():
    db = get_db()
    if db.execute("SELECT 1 FROM users WHERE id=1").fetchone():
        return jsonify(error="Administrator password is already configured"), 409
    data = request.get_json(silent=True) or {}
    password = data.get("password", "")
    valid, message = password_valid(password)
    if not valid:
        return jsonify(error=message), 400
    if password != data.get("confirm"):
        return jsonify(error="Passwords do not match"), 400
    # The setup request also passes the global rate limiter to reduce first-run remote abuse.
    key = request.remote_addr or "unknown"
    allowed, retry = limiter.allowed(key)
    if not allowed:
        return jsonify(error="Too many attempts", retry_after=retry), 429
    now = utcnow()
    db.execute(
        "INSERT INTO users(id,password_hash,created_at,updated_at) VALUES(1,?,?,?)",
        (hasher.hash(password), now, now),
    )
    db.commit()
    session.clear()
    session["authenticated"] = True
    session["csrf"] = secrets.token_urlsafe(32)
    session.permanent = True
    limiter.success(key)
    return jsonify(ok=True, csrf=session["csrf"]), 201


@bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    password = data.get("password", "")
    key = request.remote_addr or "unknown"
    allowed, retry = limiter.allowed(key)
    if not allowed:
        response = jsonify(error="Too many failed attempts. Try again later.", retry_after=retry)
        response.status_code = 429
        response.headers["Retry-After"] = str(retry)
        return response
    row = get_db().execute("SELECT password_hash FROM users WHERE id=1").fetchone()
    # Always perform an Argon2 verification after setup, including malformed requests.
    valid = bool(row) and isinstance(password, str) and verify_password(row["password_hash"], password)
    if not valid:
        limiter.fail(key)
        return jsonify(error="Incorrect password"), 401
    limiter.success(key)
    session.clear()
    session["authenticated"] = True
    session["csrf"] = secrets.token_urlsafe(32)
    session.permanent = True
    return jsonify(ok=True, csrf=session["csrf"])


@bp.post("/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@bp.post("/password")
@require_access
def change_password():
    data = request.get_json(silent=True) or {}
    current = data.get("current", "")
    new = data.get("password", "")
    valid, message = password_valid(new)
    if not valid:
        return jsonify(error=message), 400
    if new != data.get("confirm"):
        return jsonify(error="Passwords do not match"), 400
    db = get_db()
    row = db.execute("SELECT password_hash FROM users WHERE id=1").fetchone()
    if not row or not verify_password(row["password_hash"], current):
        return jsonify(error="Current password is incorrect"), 401
    db.execute(
        "UPDATE users SET password_hash=?,updated_at=? WHERE id=1",
        (hasher.hash(new), utcnow()),
    )
    db.commit()
    session.clear()
    session["authenticated"] = True
    session["csrf"] = secrets.token_urlsafe(32)
    return jsonify(ok=True, csrf=session["csrf"])


def init_app(app) -> None:
    @app.before_request
    def security_gate():
        # The LAN listener may be bound to all interfaces, but non-private source IPs are denied.
        if not is_local_request() and not is_private_request():
            return jsonify(error="Public-network access is disabled"), 403
        if not is_local_request() and not current_app.config.get("PC_ACCESS_ENABLED", False):
            return jsonify(error="PC Access is off"), 503
        open_endpoints = {"auth.state", "auth.login", "auth.setup", "index", "static", "uploaded_image", "reference_image"}
        if request.endpoint not in open_endpoints and not is_authenticated():
            if request.path.startswith("/api/"):
                return jsonify(error="Authentication required", code="auth_required"), 401
            return current_app.send_static_file("index.html")
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            expected = session.get("csrf", "")
            supplied = request.headers.get("X-CSRF-Token", "")
            if not expected or not hmac.compare_digest(expected, supplied):
                return jsonify(error="Invalid or missing CSRF token", code="csrf"), 400
        return None

    @app.after_request
    def secure_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
            "script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        )
        if request.path.startswith("/api/") or request.path == "/":
            response.headers["Cache-Control"] = "no-store"
        return response
