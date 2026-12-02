import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";

export type NightMode = "dim" | "off" | "none";

export type Config = {
  nightMode: NightMode;
  /** "HH:MM" */
  nightStart: string;
  nightEnd: string;
  /** 0.2 .. 0.95 : how dark the screen gets at night */
  dimLevel: number;
  showSeconds: boolean;
  use24h: boolean;
  location: { name: string; lat: number; lon: number } | null;
  /** website hosting switch (the on/off button in the clothing window) */
  remoteEnabled: boolean;
};

export const DEFAULT_CONFIG: Config = {
  nightMode: "dim",
  nightStart: "22:00",
  nightEnd: "06:00",
  dimLevel: 0.8,
  showSeconds: true,
  use24h: true,
  location: null,
  remoteEnabled: false,
};

export async function getKv(key: string): Promise<string | null> {
  const rows = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return rows[0]?.value ?? null;
}

export async function setKv(key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function getConfig(): Promise<Config> {
  const raw = await getKv("config");
  if (!raw) return { ...DEFAULT_CONFIG };
  try {
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<Config>) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** Validates + merges a partial config coming from the client. */
export async function updateConfig(patch: Record<string, unknown>): Promise<Config> {
  const cur = await getConfig();
  const next: Config = { ...cur };

  if (patch.nightMode === "dim" || patch.nightMode === "off" || patch.nightMode === "none") {
    next.nightMode = patch.nightMode;
  }
  if (typeof patch.nightStart === "string" && TIME_RE.test(patch.nightStart)) next.nightStart = patch.nightStart;
  if (typeof patch.nightEnd === "string" && TIME_RE.test(patch.nightEnd)) next.nightEnd = patch.nightEnd;
  if (typeof patch.dimLevel === "number" && Number.isFinite(patch.dimLevel)) {
    next.dimLevel = Math.min(0.95, Math.max(0.2, patch.dimLevel));
  }
  if (typeof patch.showSeconds === "boolean") next.showSeconds = patch.showSeconds;
  if (typeof patch.use24h === "boolean") next.use24h = patch.use24h;
  if (typeof patch.remoteEnabled === "boolean") next.remoteEnabled = patch.remoteEnabled;
  if (patch.location === null) next.location = null;
  else if (patch.location && typeof patch.location === "object") {
    const l = patch.location as { name?: unknown; lat?: unknown; lon?: unknown };
    if (typeof l.name === "string" && typeof l.lat === "number" && typeof l.lon === "number") {
      next.location = { name: l.name.slice(0, 80), lat: l.lat, lon: l.lon };
    }
  }

  await setKv("config", JSON.stringify(next));
  return next;
}
