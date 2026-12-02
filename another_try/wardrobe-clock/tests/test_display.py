from datetime import datetime

from wardrobe.db import all_settings
from wardrobe.display import night_active


def at(hour, minute=0):
    return datetime(2026, 12, 2, hour, minute)


def test_overnight_boundaries():
    assert night_active(at(21, 59), "22:00", "06:00") is False
    assert night_active(at(22, 0), "22:00", "06:00") is True
    assert night_active(at(23, 59), "22:00", "06:00") is True
    assert night_active(at(0, 0), "22:00", "06:00") is True
    assert night_active(at(5, 59), "22:00", "06:00") is True
    assert night_active(at(6, 0), "22:00", "06:00") is False
    assert night_active(at(12), "22:00", "06:00") is False
    assert night_active(at(8), "09:00", "17:00") is False
    assert night_active(at(9), "09:00", "17:00") is True
    assert night_active(at(12), "22:00", "22:00") is False


def test_exact_dim_restore_and_off_schedule(app, client):
    manager = app.extensions["display_manager"]
    backend = manager.backend
    with app.app_context():
        settings = all_settings()
    state = manager.apply_settings(settings, at(21, 59))
    assert state["mode"] == "normal" and state["brightness"] == 85
    state = manager.apply_settings(settings, at(22, 0))
    assert state["mode"] == "dim" and state["brightness"] == 12
    assert backend.calls[-1] == ("dim", 12)
    calls = len(backend.calls)
    manager.apply_settings(settings, at(23, 30))
    assert len(backend.calls) == calls  # no wasteful repeated hardware write
    state = manager.apply_settings(settings, at(5, 59))
    assert state["mode"] == "dim"
    state = manager.apply_settings(settings, at(6, 0))
    assert state["mode"] == "normal" and state["brightness"] == 85
    assert backend.calls[-1] == ("normal", 85)

    settings["night_mode"] = "off"
    state = manager.apply_settings(settings, at(22, 0))
    assert state["mode"] == "off" and state["brightness"] == 0
    assert backend.calls[-1] == ("off", 0)
    # Display changes never stop the web application or database.
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/items").status_code == 200
    state = manager.apply_settings(settings, at(6, 0))
    assert state["mode"] == "normal" and state["brightness"] == 85
