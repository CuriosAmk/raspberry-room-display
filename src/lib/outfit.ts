import { hexToHsl } from "@/lib/catalog";
import type { clothes } from "@/db/schema";

export type ClothingRow = typeof clothes.$inferSelect;

export type PublicItem = {
  id: number;
  name: string;
  kind: string;
  category: string;
  color: string;
  warmth: number;
  formality: number;
  available: boolean;
  timesWorn: number;
  lastWorn: string | null;
  imageUrl: string;
};

export function toPublic(r: ClothingRow): PublicItem {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    category: r.category,
    color: r.color,
    warmth: r.warmth,
    formality: r.formality,
    available: r.available,
    timesWorn: r.timesWorn,
    lastWorn: r.lastWorn,
    imageUrl: `/api/clothes/${r.id}/image`,
  };
}

export type Context = {
  temp: number; // "what it feels like during the day"
  rain: number; // % chance
  snow: boolean;
  day: string; // YYYY-MM-DD, seeds the randomness so the outfit is stable all day
};

export type Outfit = { items: PublicItem[]; note: string };

/* ----------------------------- helpers ----------------------------- */

function hashString(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function daysSince(day: string | null, today: string): number {
  if (!day) return 99;
  const a = new Date(day + "T00:00:00").getTime();
  const b = new Date(today + "T00:00:00").getTime();
  return Math.max(0, Math.round((b - a) / 86400000));
}

function isNeutral(item: PublicItem): boolean {
  if (item.kind === "jeans") return true;
  const { s, l, h } = hexToHsl(item.color);
  if (s < 0.2 || l < 0.15 || l > 0.9) return true;
  // beige / camel / navy count as neutrals
  if (h >= 20 && h < 50 && s < 0.5) return true;
  if (h >= 205 && h < 250 && l < 0.28) return true;
  return false;
}

function pairScore(a: PublicItem, b: PublicItem): number {
  const na = isNeutral(a);
  const nb = isNeutral(b);
  if (na && nb) return 1.5;
  if (na || nb) return 1.8;
  const ha = hexToHsl(a.color).h;
  const hb = hexToHsl(b.color).h;
  const d = Math.min(Math.abs(ha - hb), 360 - Math.abs(ha - hb));
  if (d < 25) return 1.5; // tone on tone
  if (d < 60) return 0.4; // analogous
  if (d > 150 && d < 210) return 0.8; // complementary
  return -2.2; // clash
}

function targetWarmth(temp: number): number {
  return Math.min(20, Math.max(1, 2.5 + (24 - temp) * 0.55));
}

function pick<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

/* ----------------------------- generator ----------------------------- */

export function rankOutfits(all: PublicItem[], ctx: Context): Outfit[] {
  const items = all.filter((i) => i.available);
  const pool = (c: string) => items.filter((i) => i.category === c);
  const tops = pool("top");
  const bottoms = pool("bottom");
  const outers = pool("outer");
  const dresses = pool("dress");
  const shoes = pool("shoes");
  const extras = pool("accessory");

  const canSeparates = tops.length > 0 && bottoms.length > 0;
  const canDress = dresses.length > 0;
  if (!canSeparates && !canDress) return [];

  const rng = mulberry32(hashString(ctx.day));
  const seen = new Set<string>();
  const ranked: { score: number; outfit: Outfit }[] = [];
  const rainy = ctx.rain >= 50 || ctx.snow;
  const target = targetWarmth(ctx.temp);

  for (let n = 0; n < 160; n++) {
    const chosen: PublicItem[] = [];
    const useDress = canDress && (!canSeparates || (ctx.temp > 14 && rng() < 0.3));
    if (useDress) chosen.push(pick(dresses, rng));
    else chosen.push(pick(tops, rng), pick(bottoms, rng));

    if (outers.length) {
      const needs = ctx.temp < 15 || rainy;
      const maybe = ctx.temp < 21 && rng() < 0.35;
      if (needs || maybe) chosen.push(pick(outers, rng));
    }
    if (shoes.length) chosen.push(pick(shoes, rng));
    if (extras.length) {
      if (ctx.temp < 6) {
        const warm = extras.filter((e) => e.kind === "beanie" || e.kind === "scarf");
        if (warm.length && rng() < 0.85) chosen.push(pick(warm, rng));
      } else if (ctx.temp > 22 && ctx.rain < 30) {
        const caps = extras.filter((e) => e.kind === "cap");
        if (caps.length && rng() < 0.4) chosen.push(pick(caps, rng));
      }
    }

    const sig = chosen
      .map((c) => c.id)
      .sort((a, b) => a - b)
      .join("-");
    if (seen.has(sig)) continue;
    seen.add(sig);

    /* ---- scoring ---- */
    let score = 0;
    const core = chosen.filter((c) => c.category !== "accessory");
    const warmth = chosen.reduce((s, c) => s + c.warmth, 0);
    score -= Math.abs(warmth - target) * 1.2;

    for (let i = 0; i < core.length; i++) {
      for (let j = i + 1; j < core.length; j++) score += pairScore(core[i], core[j]);
    }
    const loud = core.filter((c) => !isNeutral(c)).length;
    if (loud > 2) score -= 2.5;

    const forms = core.map((c) => c.formality);
    const spread = Math.max(...forms) - Math.min(...forms);
    if (spread > 2) score -= (spread - 2) * 1.2;

    for (const c of chosen) {
      const ago = daysSince(c.lastWorn, ctx.day);
      if (ago === 0) score -= 4;
      else if (ago === 1) score -= 3;
      else if (ago === 2) score -= 1.5;
      else if (ago === 3) score -= 0.5;
      score -= Math.min(c.timesWorn, 40) * 0.04;
      if (rainy && c.kind === "sandals") score -= 4;
      if (rainy && c.kind === "raincoat") score += 2.5;
      if (ctx.temp < 5 && c.kind === "boots") score += 1.5;
      if (ctx.temp > 24 && (c.kind === "coat" || c.kind === "boots")) score -= 4;
    }
    score += rng() * 1.5;

    ranked.push({ score, outfit: { items: sortForDisplay(chosen), note: buildNote(chosen, ctx) } });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, 12).map((r) => r.outfit);
}

const ORDER: Record<string, number> = { outer: 0, top: 1, dress: 1, bottom: 2, shoes: 3, accessory: 4 };
function sortForDisplay(items: PublicItem[]): PublicItem[] {
  return [...items].sort((a, b) => ORDER[a.category] - ORDER[b.category]);
}

function buildNote(items: PublicItem[], ctx: Context): string {
  const has = (c: string) => items.some((i) => i.category === c);
  const parts: string[] = [];
  if (ctx.snow) parts.push("Snowy");
  else if (ctx.rain >= 60) parts.push("Wet day");
  else if (ctx.temp < 5) parts.push("Freezing");
  else if (ctx.temp < 12) parts.push("Chilly");
  else if (ctx.temp < 19) parts.push("Mild");
  else if (ctx.temp < 25) parts.push("Warm");
  else parts.push("Hot");
  if (has("outer")) parts.push(ctx.rain >= 50 ? "layer up against the rain" : "bring a layer");
  else if (ctx.temp >= 19) parts.push("no jacket needed");
  return parts.join(" — ");
}
