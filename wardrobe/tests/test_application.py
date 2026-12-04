import io
import json
import sqlite3
from pathlib import Path

from PIL import Image

from conftest import add_item, metadata, png_data
from wardrobe import create_app
from wardrobe.display import SimulatedDisplay


def test_start_clock_health_and_pc_access_off(client, app):
    response = client.get("/")
    assert response.status_code == 200
    assert b"clock-panorama.jpg" not in response.data  # background is deliberately in local CSS
    assert b"clock-screen" in response.data and b"open-wardrobe" in response.data
    assert client.get("/api/health").get_json() == {"ok": True, "service": "wardrobe-clock"}
    status = client.get("/api/pc-access").get_json()
    assert status["enabled"] is False and status["url"] is None
    assert app.config["PC_ACCESS_ENABLED"] is False
    # A password must exist before a LAN socket can be opened.
    denied = client.post("/api/pc-access", json={"enabled": True}, headers={
        "X-CSRF-Token": client.get("/api/auth/state").get_json()["csrf"]})
    assert denied.status_code == 409


def test_confirmed_batch_crud_search_and_restart(client, csrf, app, tmp_path):
    assert client.get("/api/items").get_json()["count"] == 0
    # Original photos and unexpected fields are not part of the confirmed API.
    rejected = client.post("/api/items/batch", json={"original": "secret-source", "items": []}, headers=csrf)
    assert rejected.status_code == 400
    unexpected = client.post("/api/items/batch", json={"items": [{"image": png_data(), "metadata": metadata(), "original": "secret"}]}, headers=csrf)
    assert unexpected.status_code == 400
    assert client.get("/api/items").get_json()["count"] == 0

    top = add_item(client, csrf, "Navy tee", "top")
    trousers = add_item(client, csrf, "Charcoal trousers", "trousers", style="minimalist", material="wool")
    assert top["id"] != trousers["id"]
    assert len(list(Path(app.config["IMAGE_DIR"]).glob("*.png"))) == 2
    for item in (top, trousers):
        response = client.get(item["image_url"])
        image = Image.open(io.BytesIO(response.data))
        assert image.format == "PNG" and image.mode == "RGBA"
        assert image.getchannel("A").getextrema() == (0, 255)

    assert client.get("/api/items?category=trousers").get_json()["count"] == 1
    assert client.get("/api/items?q=charcoal").get_json()["items"][0]["id"] == trousers["id"]
    assert client.get("/api/items?q=minimalist").get_json()["items"][0]["id"] == trousers["id"]
    changed = client.put(f"/api/items/{top['id']}", json={"name": "Edited linen tee", "material": "linen", "formality": 3}, headers=csrf)
    assert changed.status_code == 200
    assert changed.get_json()["item"]["material"] == "linen"
    assert changed.get_json()["item"]["formality"] == 3

    # Recreate the application against the same files, equivalent to an app restart.
    config = {key: app.config[key] for key in ("DATA_DIR", "DATABASE", "IMAGE_DIR", "REFERENCE_IMAGE_DIR")}
    restarted = create_app({**config, "TESTING": True, "DISPLAY_BACKEND": SimulatedDisplay()})
    with restarted.test_client() as new_client:
        items = new_client.get("/api/items").get_json()["items"]
        assert len(items) == 2
        assert next(i for i in items if i["id"] == top["id"])["name"] == "Edited linen tee"
        image_path = Path(restarted.config["IMAGE_DIR"]) / next(i for i in items if i["id"] == top["id"])["image"]
        assert image_path.exists()
        deleted = new_client.delete(f"/api/items/{top['id']}", headers={"X-CSRF-Token": new_client.get("/api/auth/state").get_json()["csrf"]})
        assert deleted.status_code == 200
        assert not image_path.exists()
        assert new_client.get("/api/items").get_json()["count"] == 1


def test_invalid_images_and_atomic_batch(client, csrf, app):
    opaque = client.post("/api/items/batch", json={"items": [{"image": png_data(transparent=False), "metadata": metadata()}]}, headers=csrf)
    assert opaque.status_code == 400 and "transparent" in opaque.get_json()["error"]
    response = client.post("/api/items/batch", json={"items": [
        {"image": png_data(), "metadata": metadata("Valid item")},
        {"image": "data:image/png;base64,not-valid", "metadata": metadata("Broken item")},
    ]}, headers=csrf)
    assert response.status_code == 400
    assert client.get("/api/items").get_json()["count"] == 0
    assert list(Path(app.config["IMAGE_DIR"]).glob("*.png")) == []


def test_settings_persist_and_validate(client, csrf, app):
    assert client.get("/api/settings").get_json()["settings"]["clock_background"] == "photo"
    response = client.put("/api/settings", json={"clock_background": "black", "night_start": "21:30", "night_target": "23:00", "night_reset": "06:15", "night_mode": "off"}, headers=csrf)
    assert response.status_code == 200
    assert response.get_json()["settings"]["night_start"] == "21:30"
    assert response.get_json()["settings"]["night_target"] == "23:00"
    assert response.get_json()["settings"]["night_reset"] == "06:15"
    assert response.get_json()["settings"]["clock_background"] == "black"
    assert response.get_json()["display"]["backend"] == "simulated"
    assert client.put("/api/settings", json={"night_start": "25:99"}, headers=csrf).status_code == 400
    assert client.put("/api/settings", json={"night_start": "22:00", "night_target": "22:00", "night_reset": "06:00"}, headers=csrf).status_code == 400
    assert client.put("/api/settings", json={"clock_background": "blue"}, headers=csrf).status_code == 400
    assert client.put("/api/settings", json={"shutdown_pi": True}, headers=csrf).status_code == 400
    # Values are in SQLite, not just process memory.
    connection = sqlite3.connect(app.config["DATABASE"])
    stored = dict(connection.execute("SELECT key,value FROM settings"))
    connection.close()
    assert json.loads(stored["night_start"]) == "21:30"
    assert json.loads(stored["night_mode"]) == "off"
    assert json.loads(stored["clock_background"]) == "black"


def test_legacy_two_time_settings_migrate_to_three_time_schedule(app):
    from wardrobe.db import init_db

    with app.app_context():
        connection = sqlite3.connect(app.config["DATABASE"])
        connection.execute("DELETE FROM settings WHERE key IN ('night_target', 'night_reset')")
        connection.execute("INSERT OR REPLACE INTO settings(key,value) VALUES ('night_end', ?)", (json.dumps("06:15"),))
        connection.commit()
        connection.close()
        init_db()
        migrated = all_settings()

    assert migrated["night_start"] == "22:00"
    assert migrated["night_target"] == "00:00"
    assert migrated["night_reset"] == "06:15"
    assert "night_end" not in migrated
    assert "night_brightness" not in migrated
    assert "normal_brightness" not in migrated


def test_legacy_same_day_schedule_migration_chooses_valid_midpoint(app):
    from wardrobe.db import init_db

    with app.app_context():
        connection = sqlite3.connect(app.config["DATABASE"])
        connection.execute("DELETE FROM settings WHERE key IN ('night_target', 'night_reset')")
        connection.execute("INSERT OR REPLACE INTO settings(key,value) VALUES ('night_start', ?)", (json.dumps("08:00"),))
        connection.execute("INSERT OR REPLACE INTO settings(key,value) VALUES ('night_end', ?)", (json.dumps("18:00"),))
        connection.commit()
        connection.close()
        init_db()
        migrated = all_settings()

    assert migrated["night_start"] == "08:00"
    assert migrated["night_target"] == "13:00"
    assert migrated["night_reset"] == "18:00"


def test_style_reference_is_not_clothing_and_feedback_validates(client, csrf):
    add_item(client, csrf, "Base top", "top")
    add_item(client, csrf, "Bottom", "trousers")
    jpeg = "data:image/jpeg;base64," + png_data().split(",", 1)[1]  # content sniffing, not MIME trust
    reference = client.post("/api/references", json={
        "name": "Quiet tailoring", "image": jpeg, "aesthetic": "minimalist", "formality": 4,
        "fit": "slim", "layering": "light", "palette": ["#202020", "#eeeeee"], "active": True,
    }, headers=csrf)
    # PNG bytes with a JPEG label are safely decoded and re-encoded by Pillow.
    assert reference.status_code == 201, reference.get_json()
    assert client.get("/api/items").get_json()["count"] == 2
    refs = client.get("/api/references").get_json()["references"]
    assert len(refs) == 1 and refs[0]["active"] is True
    result = client.post("/api/outfits/recommend", json={"occasion": "smart", "temperature": None}, headers=csrf).get_json()
    assert result["reference"]["aesthetic"] == "minimalist"
    items = client.get("/api/items").get_json()["items"]
    bad = client.post("/api/outfits/feedback", json={"rating": 1, "item_ids": ["invented"]}, headers=csrf)
    assert bad.status_code == 400
    good = client.post("/api/outfits/feedback", json={"rating": 1, "item_ids": [i["id"] for i in result["outfits"][0]["items"]]}, headers=csrf)
    assert good.status_code == 200


def test_startup_migrates_legacy_category_without_changing_item_or_role(client, csrf, app):
    item = add_item(client, csrf, "Old grey hoodie", "hoodie", layer="mid")
    with app.app_context():
        from wardrobe.db import get_db, init_db, row_item
        connection = get_db()
        connection.execute("UPDATE items SET category='pullover' WHERE id=?", (item["id"],))
        connection.commit()
        init_db()
        migrated = row_item(connection.execute("SELECT * FROM items WHERE id=?", (item["id"],)).fetchone())
        assert migrated["category"] == "knitwear"
        assert migrated["layer"] == "mid"
        assert migrated["name"] == "Old grey hoodie"
        assert migrated["image"] == item["image"]
