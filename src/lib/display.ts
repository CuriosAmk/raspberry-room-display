import fs from "node:fs";
import { execFile } from "node:child_process";

/**
 * Best-effort hardware backlight control for the Pi's screen.
 * level: 0 (off) .. 1 (full). Silently does nothing on machines without a
 * controllable backlight (e.g. your dev PC) – the UI also dims in software.
 */
export async function setBacklight(level: number): Promise<boolean> {
  const l = Math.min(1, Math.max(0, level));
  const base = "/sys/class/backlight";
  try {
    const dirs = fs.existsSync(base) ? fs.readdirSync(base) : [];
    let wrote = false;
    for (const d of dirs) {
      try {
        const max = Number(fs.readFileSync(`${base}/${d}/max_brightness`, "utf8"));
        const value = Math.round(max * l);
        fs.writeFileSync(`${base}/${d}/brightness`, String(value));
        wrote = true;
      } catch {
        /* no permission – see README (udev rule) */
      }
    }
    if (wrote) return true;
  } catch {
    /* ignore */
  }
  // HDMI / DSI screens without a backlight node
  return new Promise((resolve) => {
    execFile("vcgencmd", ["display_power", l > 0 ? "1" : "0"], { timeout: 3000 }, (err) => resolve(!err));
  });
}
