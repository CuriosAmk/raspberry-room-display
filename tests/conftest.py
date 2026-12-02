import base64
import io
import os
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from wardrobe import create_app  # noqa: E402
from wardrobe.auth import LoginLimiter  # noqa: E402
import wardrobe.auth as auth_module  # noqa: E402
from wardrobe.display import SimulatedDisplay  # noqa: E402


@pytest.fixture()
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("WARDROBE_REMOTE_PORT", "18089")
    data = tmp_path / "data"
    auth_module.limiter = LoginLimiter()
    application = create_app({
        "TESTING": True,
        "DATA_DIR": str(data),
        "DATABASE": str(data / "wardrobe.sqlite3"),
        "IMAGE_DIR": str(data / "images"),
        "REFERENCE_IMAGE_DIR": str(data / "references"),
        "DISPLAY_BACKEND": SimulatedDisplay(),
    })
    yield application
    application.extensions["remote_server"].stop()
    application.extensions["display_manager"].stop()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def csrf(client):
    token = client.get("/api/auth/state").get_json()["csrf"]
    return {"X-CSRF-Token": token}


def png_data(color=(40, 80, 120, 255), size=(90, 130), transparent=True):
    image = Image.new("RGBA", size, (0, 0, 0, 0))
    for y in range(10, size[1] - 10):
        for x in range(10, size[0] - 10):
            image.putpixel((x, y), color)
    if not transparent:
        image.putalpha(255)
    out = io.BytesIO()
    image.save(out, format="PNG")
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


def metadata(name="Navy tee", category="top", **changes):
    value = {
        "name": name, "category": category, "colors": ["#285078"], "pattern": "solid",
        "material": "cotton", "style": "casual", "formality": 2, "fit": "regular",
        "cut": "standard", "warmth": 2, "seasons": ["spring", "summer", "autumn", "winter"],
        "layer": "base",
    }
    if category == "trousers":
        value.update(layer="bottom", warmth=3)
    if category == "outerwear":
        value.update(layer="outer", warmth=4)
    if category == "shoes":
        value.update(layer="shoes")
    value.update(changes)
    return value


def add_item(client, csrf_headers, name="Navy tee", category="top", **changes):
    response = client.post("/api/items/batch", json={"items": [{
        "image": png_data(), "metadata": metadata(name, category, **changes),
    }]}, headers=csrf_headers)
    assert response.status_code == 201, response.get_json()
    items = client.get("/api/items").get_json()["items"]
    return next(item for item in items if item["name"] == name)
