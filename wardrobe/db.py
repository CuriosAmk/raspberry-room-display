"""SQLite persistence for Wardrobe Clock. No ORM or server process required."""
from __future__ import annotations

import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from flask import current_app, g

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    colors TEXT NOT NULL DEFAULT '[]',
    primary_color TEXT NOT NULL DEFAULT '#808080',
    pattern TEXT NOT NULL DEFAULT 'solid',
    material TEXT NOT NULL DEFAULT 'unknown',
    style TEXT NOT NULL DEFAULT 'casual',
    formality INTEGER NOT NULL DEFAULT 2 CHECK(formality BETWEEN 1 AND 5),
    fit TEXT NOT NULL DEFAULT 'regular',
    cut TEXT NOT NULL DEFAULT 'standard',
    warmth INTEGER NOT NULL DEFAULT 2 CHECK(warmth BETWEEN 1 AND 5),
    seasons TEXT NOT NULL DEFAULT '["spring","summer","autumn","winter"]',
    layer TEXT NOT NULL DEFAULT 'base',
    image TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
CREATE TABLE IF NOT EXISTS style_references (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    image TEXT,
    aesthetic TEXT NOT NULL DEFAULT 'minimalist',
    formality INTEGER NOT NULL DEFAULT 2 CHECK(formality BETWEEN 1 AND 5),
    fit TEXT NOT NULL DEFAULT 'regular',
    layering TEXT NOT NULL DEFAULT 'light',
    palette TEXT NOT NULL DEFAULT '[]',
    contrast TEXT NOT NULL DEFAULT 'medium',
    notes TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_ids TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating IN (-1, 1)),
    context TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS favorite_outfits (
    id TEXT PRIMARY KEY,
    item_ids TEXT NOT NULL,
    item_key TEXT NOT NULL UNIQUE,
    context TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_favorite_outfits_created ON favorite_outfits(created_at DESC);
"""

DEFAULT_SETTINGS = {
    "clock_background": "photo",
    "night_start": "22:00",
    "night_end": "06:00",
    "night_mode": "dim",
    "night_brightness": 12,
    "normal_brightness": 85,
    "occasion": "casual",
    "temperature": None,
}


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: str) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=10, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA busy_timeout=5000")
    return db


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = connect(current_app.config["DATABASE"])
    return g.db


def close_db(_error=None) -> None:
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db() -> None:
    db = get_db()
    db.executescript(SCHEMA)
    # Keep every existing garment and image, but move old detailed category
    # values into the smaller category vocabulary used by the current UI.
    legacy_categories = {
        "t-shirt": "top", "shirt": "top", "polo": "top", "tank top": "top",
        "sweater": "knitwear", "pullover": "knitwear", "hoodie": "knitwear", "cardigan": "knitwear",
        "jeans": "trousers", "chinos": "trousers", "cargo trousers": "trousers", "joggers": "trousers",
        "jacket": "outerwear", "coat": "outerwear", "blazer": "outerwear", "overshirt": "outerwear", "vest": "outerwear",
        "sneakers": "shoes", "boots": "shoes", "loafers": "shoes", "sandals": "shoes",
        "watch": "accessory", "belt": "accessory", "cap": "accessory", "beanie": "accessory",
        "scarf": "accessory", "bag": "accessory", "sunglasses": "accessory",
    }
    for previous, current in legacy_categories.items():
        db.execute("UPDATE items SET category=? WHERE category=?", (current, previous))
    for key, value in DEFAULT_SETTINGS.items():
        db.execute(
            "INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)",
            (key, json.dumps(value)),
        )
    db.commit()


def get_setting(key: str):
    row = get_db().execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    if row is None:
        return DEFAULT_SETTINGS.get(key)
    return json.loads(row["value"])


def all_settings() -> dict:
    result = dict(DEFAULT_SETTINGS)
    for row in get_db().execute("SELECT key,value FROM settings"):
        result[row["key"]] = json.loads(row["value"])
    return result


def set_setting(key: str, value) -> None:
    db = get_db()
    db.execute(
        "INSERT INTO settings(key,value) VALUES(?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, json.dumps(value)),
    )
    db.commit()


def row_item(row: sqlite3.Row) -> dict:
    result = dict(row)
    result["colors"] = json.loads(result["colors"])
    result["seasons"] = json.loads(result["seasons"])
    result["image_url"] = "/images/" + result["image"]
    return result


def row_reference(row: sqlite3.Row) -> dict:
    result = dict(row)
    result["palette"] = json.loads(result["palette"])
    result["active"] = bool(result["active"])
    if result.get("image"):
        result["image_url"] = "/reference-images/" + result["image"]
    return result


def ensure_secret(data_dir: str) -> str:
    path = Path(data_dir) / "secret_key"
    if path.exists():
        value = path.read_text().strip()
        if len(value) >= 32:
            return value
    value = secrets.token_urlsafe(48)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    try:
        fd = os.open(path, flags, 0o600)
    except FileExistsError:
        return path.read_text().strip()
    with os.fdopen(fd, "w") as handle:
        handle.write(value)
    return value


def init_app(app) -> None:
    Path(app.config["DATA_DIR"]).mkdir(parents=True, exist_ok=True)
    Path(app.config["IMAGE_DIR"]).mkdir(parents=True, exist_ok=True)
    Path(app.config["REFERENCE_IMAGE_DIR"]).mkdir(parents=True, exist_ok=True)
    app.teardown_appcontext(close_db)
    with app.app_context():
        init_db()
