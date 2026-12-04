"""Three-point night display schedule with local hardware backends.

Dim mode starts at 100%, reaches 1% at the configured target time, holds at
1%, and restores to 100% at the configured reset time. Off mode blanks the
display at the start time and remains latched until the user wakes it.
"""
from __future__ import annotations

import glob
import os
import shutil
import subprocess
import threading
from datetime import datetime, time, timedelta
from pathlib import Path

from .db import set_setting


FULL_BRIGHTNESS = 100
MINIMUM_DIM_BRIGHTNESS = 1


def parse_hhmm(value: str) -> time:
    try:
        hour, minute = value.split(":", 1)
        return time(int(hour), int(minute))
    except (AttributeError, TypeError, ValueError) as exc:
        raise ValueError("Times must use HH:MM format") from exc


def schedule_durations(start: str, target: str, reset: str) -> tuple[int, int]:
    """Return forward minute durations for start→target and target→reset.

    Times may cross midnight, but the complete start→reset interval must be
    shorter than 24 hours and each of the three times must be distinct.
    """
    start_minute = parse_hhmm(start).hour * 60 + parse_hhmm(start).minute
    target_time = parse_hhmm(target)
    reset_time = parse_hhmm(reset)
    target_minute = target_time.hour * 60 + target_time.minute
    reset_minute = reset_time.hour * 60 + reset_time.minute
    fade_minutes = (target_minute - start_minute) % 1440
    hold_minutes = (reset_minute - target_minute) % 1440
    if fade_minutes == 0 or hold_minutes == 0 or fade_minutes + hold_minutes >= 1440:
        raise ValueError("Choose three different times in start → reach 1% → reset order, within 24 hours")
    return fade_minutes, hold_minutes


def _schedule_bounds(
    now: datetime, start: str, target: str, reset: str
) -> tuple[datetime, datetime, datetime] | None:
    """Get the active cycle's local start, 1% target and reset datetimes."""
    fade_minutes, hold_minutes = schedule_durations(start, target, reset)
    local_now = now.replace(tzinfo=None)
    start_time = parse_hhmm(start)

    # The current active cycle can only have started today or yesterday.
    for day_offset in (0, -1):
        start_date = local_now.date() + timedelta(days=day_offset)
        start_at = datetime.combine(start_date, start_time)
        target_at = start_at + timedelta(minutes=fade_minutes)
        reset_at = target_at + timedelta(minutes=hold_minutes)
        if start_at <= local_now < reset_at:
            return start_at, target_at, reset_at
    return None


def validate_schedule(start: str, target: str, reset: str) -> None:
    """Raise ValueError unless all three times define an unambiguous cycle."""
    schedule_durations(start, target, reset)


def night_active(now: datetime, start: str, target: str, reset: str) -> bool:
    """Whether the current time falls between fade start and reset."""
    return _schedule_bounds(now, start, target, reset) is not None


def fade_brightness(now: datetime, start: str, target: str, reset: str) -> int:
    """Fade 100%→1% from start to target, hold 1%, then restore at reset."""
    bounds = _schedule_bounds(now, start, target, reset)
    if bounds is None:
        return FULL_BRIGHTNESS
    start_at, target_at, _reset_at = bounds
    current = now.replace(tzinfo=None)
    if current <= start_at:
        return FULL_BRIGHTNESS
    if current >= target_at:
        return MINIMUM_DIM_BRIGHTNESS

    total_seconds = (target_at - start_at).total_seconds()
    elapsed_seconds = (current - start_at).total_seconds()
    if total_seconds <= 0:
        return FULL_BRIGHTNESS
    progress = elapsed_seconds / total_seconds
    brightness = round(FULL_BRIGHTNESS - (FULL_BRIGHTNESS - MINIMUM_DIM_BRIGHTNESS) * progress)
    return max(MINIMUM_DIM_BRIGHTNESS, min(FULL_BRIGHTNESS, brightness))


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
        level = max(0.01, brightness / 100)
        subprocess.run(
            ["xrandr", "--output", self.output, "--brightness", f"{level:.2f}"],
            env=env, timeout=4, check=True,
        )


class TermuxDisplay:
    """Android brightness through Termux:API, including the existing black mode.

    Termux:API brightness zero is deliberately used for OFF mode. It keeps the
    phone and app running and preserves the app's black-screen/manual-wake UI;
    it does not attempt a privileged Android shutdown or screen-lock action.
    """

    name = "termux-api"

    def __init__(self):
        self.command = shutil.which("termux-brightness")
        if not self.command:
            raise RuntimeError(
                "Termux was detected, but termux-brightness is missing. Install Termux:API and run pkg install termux-api."
            )

    def _set_brightness(self, brightness: int) -> None:
        # Android's range is 0–255. Three is the closest non-zero integer to 1%.
        value = 0 if brightness <= 0 else max(1, round(255 * brightness / 100))
        subprocess.run([self.command, str(value)], capture_output=True, text=True, timeout=5, check=True)

    def apply(self, mode: str, brightness: int) -> None:
        self._set_brightness(0 if mode == "off" else brightness)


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
    if requested in {"termux", "termux-api"}:
        return TermuxDisplay()

    # Android/Termux must be detected before Linux backlight paths. The Android
    # sysfs interface is normally not writable by the Termux application.
    termux_prefix = os.environ.get("PREFIX", "")
    if os.environ.get("TERMUX_VERSION") or termux_prefix.startswith("/data/data/com.termux/"):
        try:
            return TermuxDisplay()
        except RuntimeError:
            return SimulatedDisplay()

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
        self._off_latched: bool | None = None
        self._state = {
            "mode": "normal",
            "brightness": FULL_BRIGHTNESS,
            "backend": self.backend.name,
            "simulated": self.backend.name == "simulated",
            "night_active": False,
            "schedule_active": False,
            "off_latched": False,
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
            from .db import all_settings
            settings = all_settings()
        return self.apply_settings(settings, now)

    def _set_off_latched(self, value: bool) -> None:
        if self._off_latched == value:
            return
        self._off_latched = value
        with self.app.app_context():
            set_setting("display_off_latched", value)

    def apply_settings(self, settings: dict, now: datetime | None = None):
        # Naive datetimes are accepted for deterministic tests; runtime uses OS local time.
        current = now or datetime.now().astimezone()
        active = night_active(
            current, settings["night_start"], settings["night_target"], settings["night_reset"]
        )

        if self._off_latched is None:
            self._off_latched = bool(settings.get("display_off_latched", False))
        if settings["night_mode"] != "off":
            self._set_off_latched(False)
        elif active:
            self._set_off_latched(True)

        mode = "normal"
        brightness = FULL_BRIGHTNESS
        if self._off_latched:
            mode = "off"
            brightness = 0
        elif active and settings["night_mode"] == "dim":
            mode = "dim"
            brightness = fade_brightness(
                current, settings["night_start"], settings["night_target"], settings["night_reset"]
            )

        error = None
        with self._lock:
            changed = (
                not self._initialized
                or self._state["mode"] != mode
                or self._state["brightness"] != brightness
            )
            if changed or self._state.get("error"):
                try:
                    self.backend.apply(mode, brightness)
                    self._initialized = True
                except Exception as exc:  # hardware errors are visible in UI and logs
                    error = str(exc)
                    self.app.logger.error("Display update failed: %s", exc)
            self._state.update(
                mode=mode,
                brightness=brightness,
                night_active=active or bool(self._off_latched),
                schedule_active=active,
                off_latched=bool(self._off_latched),
                error=error,
            )
            self._state["backend"] = self.backend.name
            self._state["simulated"] = self.backend.name == "simulated"
            return dict(self._state)

    def state(self):
        with self._lock:
            return dict(self._state)

    def manual_wake(self, now: datetime | None = None):
        """Clear a latched black-screen state after the user wakes the display."""
        self._set_off_latched(False)
        self._initialized = False
        return self.apply_now(now)

    def wake(self):
        self._wake.set()
