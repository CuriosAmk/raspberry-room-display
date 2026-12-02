"""Persistent night schedule with real or simulated display backends.

The scheduler changes only the display. It never suspends or shuts down the Pi.
"""
from __future__ import annotations

import glob
import os
import shutil
import subprocess
import threading
from datetime import datetime, time
from pathlib import Path

from .db import all_settings


def parse_hhmm(value: str) -> time:
    hour, minute = value.split(":")
    return time(int(hour), int(minute))


def night_active(now: datetime, start: str, end: str) -> bool:
    current = now.time().replace(second=0, microsecond=0)
    begin = parse_hhmm(start)
    finish = parse_hhmm(end)
    if begin == finish:
        return False
    if begin < finish:
        return begin <= current < finish
    return current >= begin or current < finish


class SimulatedDisplay:
    name = "simulated"

    def __init__(self):
        self.calls = []

    def apply(self, mode: str, brightness: int) -> None:
        self.calls.append((mode, brightness))


class SysfsDisplay:
    name = "sysfs"

    def __init__(self, path: str):
        self.path = Path(path)
        self.maximum = int((self.path / "max_brightness").read_text().strip())

    def apply(self, mode: str, brightness: int) -> None:
        value = 0 if mode == "off" else max(1, round(self.maximum * brightness / 100))
        (self.path / "brightness").write_text(str(value))


class XrandrDisplay:
    name = "xrandr"

    def __init__(self):
        self.output = os.environ.get("WARDROBE_DISPLAY_OUTPUT", "")
        if not self.output:
            result = subprocess.run(
                ["xrandr", "--query"], capture_output=True, text=True, timeout=4, check=True
            )
            self.output = next(
                (line.split()[0] for line in result.stdout.splitlines() if " connected" in line), ""
            )
        if not self.output:
            raise RuntimeError("No connected xrandr output found")

    def apply(self, mode: str, brightness: int) -> None:
        env = os.environ.copy()
        if mode == "off" and shutil.which("xset"):
            subprocess.run(["xset", "dpms", "force", "off"], env=env, timeout=4, check=True)
            return
        if shutil.which("xset"):
            subprocess.run(["xset", "dpms", "force", "on"], env=env, timeout=4, check=False)
        level = max(0.05, brightness / 100)
        subprocess.run(
            ["xrandr", "--output", self.output, "--brightness", f"{level:.2f}"],
            env=env, timeout=4, check=True,
        )


def choose_backend():
    requested = os.environ.get("WARDROBE_DISPLAY_BACKEND", "auto").lower()
    if requested == "simulated":
        return SimulatedDisplay()
    if requested == "sysfs":
        path = os.environ.get("WARDROBE_BACKLIGHT_PATH", "")
        if not path:
            raise RuntimeError("WARDROBE_BACKLIGHT_PATH is not set")
        return SysfsDisplay(path)
    if requested == "xrandr":
        return XrandrDisplay()
    candidates = glob.glob("/sys/class/backlight/*")
    for path in candidates:
        try:
            backend = SysfsDisplay(path)
            if os.access(backend.path / "brightness", os.W_OK):
                return backend
        except (OSError, ValueError):
            pass
    if os.environ.get("DISPLAY") and shutil.which("xrandr"):
        try:
            return XrandrDisplay()
        except (OSError, RuntimeError, subprocess.SubprocessError):
            pass
    return SimulatedDisplay()


class DisplayManager:
    def __init__(self, app, backend=None):
        self.app = app
        self.backend = backend or choose_backend()
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread = None
        self._initialized = False
        self._state = {
            "mode": "normal",
            "brightness": 85,
            "backend": self.backend.name,
            "simulated": self.backend.name == "simulated",
            "night_active": False,
            "error": None,
        }

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._run, name="night-display", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=2)

    def _run(self):
        self.apply_now()
        while not self._stop.is_set():
            self._wake.wait(20)
            self._wake.clear()
            if not self._stop.is_set():
                self.apply_now()

    def apply_now(self, now: datetime | None = None):
        with self.app.app_context():
            settings = all_settings()
        return self.apply_settings(settings, now)

    def apply_settings(self, settings: dict, now: datetime | None = None):
        # Naive datetimes are intentional: the schedule uses the OS's local timezone.
        current = now or datetime.now().astimezone()
        active = night_active(current, settings["night_start"], settings["night_end"])
        mode = "normal"
        brightness = int(settings["normal_brightness"])
        if active:
            mode = "off" if settings["night_mode"] == "off" else "dim"
            brightness = 0 if mode == "off" else int(settings["night_brightness"])
        error = None
        with self._lock:
            # Do not repeatedly write hardware registers or invoke xrandr every 20 seconds.
            changed = not self._initialized or self._state["mode"] != mode or self._state["brightness"] != brightness
            if changed or self._state.get("error"):
                try:
                    self.backend.apply(mode, brightness)
                    self._initialized = True
                except Exception as exc:  # hardware errors are visible in UI and logs
                    error = str(exc)
                    self.app.logger.error("Display update failed: %s", exc)
            self._state.update(mode=mode, brightness=brightness, night_active=active, error=error)
            self._state["backend"] = self.backend.name
            self._state["simulated"] = self.backend.name == "simulated"
            return dict(self._state)

    def state(self):
        with self._lock:
            return dict(self._state)

    def wake(self):
        self._wake.set()
