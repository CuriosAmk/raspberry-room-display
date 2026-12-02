import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cookies } from "next/headers";
import { getConfig, getKv, setKv } from "@/lib/settings";

/**
 * Two kinds of sessions:
 *  - "kiosk": the Pi's own touchscreen. Obtained via the secret kiosk key
 *             (data/kiosk.key) – always valid, no password needed.
 *  - "remote": your PC. Needs the password AND the "host website" switch
 *             on the Pi must be ON, otherwise the session is dead.
 */
export type Role = "kiosk" | "remote";
export type Session = { role: Role };

export const COOKIE_NAME = "wc_session";
const KIOSK_TTL = 1000 * 60 * 60 * 24 * 365;
const REMOTE_TTL = 1000 * 60 * 60 * 24 * 14;

export const DATA_DIR = path.join(process.cwd(), "data");

/* ------------------------------ secrets ------------------------------ */

let secretCache: string | null = null;
async function getSecret(): Promise<string> {
  if (secretCache) return secretCache;
  let s = await getKv("sessionSecret");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    await setKv("sessionSecret", s);
  }
  secretCache = s;
  return s;
}

async function getEpoch(): Promise<string> {
  return (await getKv("remoteEpoch")) ?? "1";
}

export function getKioskKey(): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, "kiosk.key");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 16) return existing;
  } catch {
    /* create below */
  }
  const key = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(file, key + "\n", { mode: 0o600 });
  return key;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/* ------------------------------ password ----------------------------- */

export async function hasPassword(): Promise<boolean> {
  return !!(await getKv("passwordHash"));
}

export async function setPassword(password: string): Promise<void> {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  await setKv("passwordHash", `${salt}:${hash}`);
  // log out every remote browser
  await setKv("remoteEpoch", String(Date.now()));
}

export async function checkPassword(password: string): Promise<boolean> {
  const stored = await getKv("passwordHash");
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64).toString("hex");
  return safeEqual(test, hash);
}

/* simple global brute-force guard (we can't trust client IPs) */
let failures = 0;
let lockedUntil = 0;
export function loginLocked(): number {
  return Math.max(0, lockedUntil - Date.now());
}
export function registerLoginResult(ok: boolean) {
  if (ok) {
    failures = 0;
    return;
  }
  failures += 1;
  if (failures >= 5) {
    lockedUntil = Date.now() + 30_000 * Math.min(failures - 4, 10);
  }
}

/* ------------------------------ sessions ----------------------------- */

async function sign(payload: string): Promise<string> {
  return crypto.createHmac("sha256", await getSecret()).update(payload).digest("hex");
}

export async function createToken(role: Role): Promise<string> {
  const ttl = role === "kiosk" ? KIOSK_TTL : REMOTE_TTL;
  const exp = Date.now() + ttl;
  const epoch = await getEpoch();
  const payload = `${role}.${epoch}.${exp}`;
  return `${payload}.${await sign(payload)}`;
}

export function cookieOptions(role: Role) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: false, // the Pi serves plain http on your LAN
    path: "/",
    maxAge: Math.floor((role === "kiosk" ? KIOSK_TTL : REMOTE_TTL) / 1000),
  };
}

export async function verifyToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [role, epoch, exp, sig] = parts;
  if (role !== "kiosk" && role !== "remote") return null;
  const expected = await sign(`${role}.${epoch}.${exp}`);
  if (!safeEqual(sig, expected)) return null;
  if (Number(exp) < Date.now()) return null;
  if (role === "remote") {
    if (epoch !== (await getEpoch())) return null;
    const cfg = await getConfig();
    if (!cfg.remoteEnabled) return null;
  }
  return { role };
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return verifyToken(jar.get(COOKIE_NAME)?.value);
}

/** For route handlers. Returns the session or a ready-made error Response. */
export async function requireSession(
  opts: { kioskOnly?: boolean } = {},
): Promise<{ session: Session; error?: undefined } | { session?: undefined; error: Response }> {
  const session = await getSession();
  if (!session) {
    return { error: Response.json({ error: "Not signed in" }, { status: 401 }) };
  }
  if (opts.kioskOnly && session.role !== "kiosk") {
    return { error: Response.json({ error: "Only possible on the Pi itself" }, { status: 403 }) };
  }
  return { session };
}
