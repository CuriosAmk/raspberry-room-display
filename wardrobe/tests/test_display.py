from datetime import datetime, timezone

import pytest

from wardrobe.db import all_settings
from wardrobe.display import (
    DisplayManager,
    SimulatedDisplay,
    fade_brightness,
    night_active,
    validate_schedule,
)


def at(hour, minute=0, second=0):
    return datetime(2026, 12, 2, hour, minute, second)


def test_three_point_overnight_schedule_boundaries():
    schedule = ("22:00", "00:00", "06:00")
    assert night_active(at(21, 59), *schedule) is False
    assert night_active(at(22, 0), *schedule) is True
    assert night_active(at(23, 59), *schedule) is True
    assert night_active(at(0, 0), *schedule) is True
    assert night_active(at(3, 0), *schedule) is True
    assert night_active(at(5, 59), *schedule) is True
    assert night_active(at(6, 0), *schedule) is False
    assert night_active(at(12), *schedule) is False


def test_three_point_same_day_schedule_boundaries():
    schedule = ("08:00", "10:00", "12:00")
    assert night_active(at(7, 59), *schedule) is False
    assert night_active(at(8, 0), *schedule) is True
    assert night_active(at(11, 59), *schedule) is True
    assert night_active(at(12, 0), *schedule) is False


def test_fade_reaches_one_percent_at_target_then_holds_until_reset():
    schedule = ("22:00", "00:00", "06:00")
    assert fade_brightness(at(21, 59), *schedule) == 100
    assert fade_brightness(at(22, 0), *schedule) == 100
    assert fade_brightness(at(23, 0), *schedule) == 50
    assert fade_brightness(at(23, 59, 59), *schedule) == 1
    assert fade_brightness(at(0, 0), *schedule) == 1
    assert fade_brightness(at(3, 0), *schedule) == 1
    assert fade_brightness(at(5, 59), *schedule) == 1
    assert fade_brightness(at(6, 0), *schedule) == 100
    assert fade_brightness(at(12), *schedule) == 100


def test_fade_handles_aware_local_datetimes():
    now = datetime(2026, 12, 2, 23, 0, tzinfo=timezone.utc)
    assert night_active(now, "22:00", "00:00", "06:00") is True
    assert fade_brightness(now, "22:00", "00:00", "06:00") == 50


def test_schedule_requires_three_distinct_ordered_times():
    validate_schedule("22:00", "00:00", "06:00")
    validate_schedule("08:00", "10:00", "12:00")
    with pytest.raises(ValueError):
        validate_schedule("22:00", "22:00", "06:00")
    with pytest.raises(ValueError):
        validate_schedule("22:00", "06:00", "04:00")
    with pytest.raises(ValueError):
        validate_schedule("08:00", "10:00", "08:00")


def test_display_fades_reaches_target_holds_and_resets(app, client):
    manager = app.extensions["display_manager"]
    backend = manager.backend
    with app.app_context():
        settings = all_settings()
    settings.update(night_start="22:00", night_target="00:00", night_reset="06:00")

    state = manager.apply_settings(settings, at(21, 59))
    assert state["mode"] == "normal" and state["brightness"] == 100
    state = manager.apply_settings(settings, at(22, 0))
    assert state["mode"] == "dim" and state["brightness"] == 100
    assert backend.calls[-1] == ("dim", 100)
    state = manager.apply_settings(settings, at(23, 0))
    assert state["mode"] == "dim" and state["brightness"] == 50
    assert backend.calls[-1] == ("dim", 50)
    state = manager.apply_settings(settings, at(0, 0))
    assert state["mode"] == "dim" and state["brightness"] == 1
    assert backend.calls[-1] == ("dim", 1)
    calls = len(backend.calls)
    manager.apply_settings(settings, at(3, 0, 10))
    assert len(backend.calls) == calls  # remains at 1%, no repeated hardware writes
    state = manager.apply_settings(settings, at(5, 59))
    assert state["mode"] == "dim" and state["brightness"] == 1
    state = manager.apply_settings(settings, at(6, 0))
    assert state["mode"] == "normal" and state["brightness"] == 100
    assert backend.calls[-1] == ("normal", 100)


def test_off_mode_stays_black_after_reset_until_manual_wake(app):
    manager = app.extensions["display_manager"]
    backend = manager.backend
    with app.app_context():
        from wardrobe.db import set_setting
        set_setting("night_mode", "off")
        settings = all_settings()
    settings.update(night_start="22:00", night_target="00:00", night_reset="06:00")

    state = manager.apply_settings(settings, at(21, 59))
    assert state["mode"] == "normal"
    state = manager.apply_settings(settings, at(22, 0))
    assert state["mode"] == "off" and state["off_latched"] is True
    assert backend.calls[-1] == ("off", 0)

    calls = len(backend.calls)
    state = manager.apply_settings(settings, at(6, 0))
    assert state["mode"] == "off" and state["off_latched"] is True
    assert state["schedule_active"] is False
    assert len(backend.calls) == calls

    state = manager.manual_wake(now=at(6, 0))
    assert state["mode"] == "normal" and state["brightness"] == 100
    assert state["off_latched"] is False
    assert backend.calls[-1] == ("normal", 100)


def test_off_latch_survives_display_manager_restart(app):
    first_backend = SimulatedDisplay()
    first = DisplayManager(app, backend=first_backend)
    with app.app_context():
        from wardrobe.db import set_setting
        set_setting("night_mode", "off")
        settings = all_settings()
    settings.update(night_start="22:00", night_target="00:00", night_reset="06:00")

    first.apply_settings(settings, at(22, 0))
    with app.app_context():
        persisted = all_settings()
    assert persisted["display_off_latched"] is True

    second_backend = SimulatedDisplay()
    second = DisplayManager(app, backend=second_backend)
    state = second.apply_settings(persisted, at(7, 0))
    assert state["mode"] == "off" and state["off_latched"] is True
    assert second_backend.calls == [("off", 0)]


def test_manual_wake_route_clears_off_latch(app, client, csrf):
    manager = app.extensions["display_manager"]
    with app.app_context():
        from wardrobe.db import set_setting
        set_setting("night_mode", "off")
        set_setting("night_start", "22:00")
        set_setting("night_target", "23:00")
        set_setting("night_reset", "00:00")
        settings = all_settings()
    manager.apply_settings(settings, at(22, 0))

    response = client.post("/api/display/wake", json={}, headers=csrf)
    assert response.status_code == 200
    assert response.get_json()["display"]["off_latched"] is False


def test_termux_api_maps_percentages_and_off_to_existing_black_screen(monkeypatch):
    from wardrobe import display as display_module

    calls = []
    monkeypatch.setattr(display_module.shutil, "which", lambda command: "/usr/bin/termux-brightness")
    monkeypatch.setattr(display_module.subprocess, "run", lambda args, **kwargs: calls.append(args))
    backend = display_module.TermuxDisplay()
    backend.apply("dim", 1)
    backend.apply("normal", 100)
    backend.apply("off", 0)
    assert calls == [
        ["/usr/bin/termux-brightness", "3"],
        ["/usr/bin/termux-brightness", "255"],
        ["/usr/bin/termux-brightness", "0"],
    ]


def test_display_api_and_wardrobe_keep_running_when_off_scheduled(app, client):
    manager = app.extensions["display_manager"]
    with app.app_context():
        from wardrobe.db import set_setting
        set_setting("night_mode", "off")
        settings = all_settings()
    settings.update(night_start="22:00", night_target="00:00", night_reset="06:00")
    manager.apply_settings(settings, at(22, 0))
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/items").status_code == 200
