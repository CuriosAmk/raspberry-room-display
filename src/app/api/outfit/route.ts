import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { clothes, outfitLog } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { rankOutfits, toPublic, type Context } from "@/lib/outfit";
import { getConfig } from "@/lib/settings";
import { getWeather } from "@/lib/weather";

export const dynamic = "force-dynamic";

function today(): string {
  return new Date().toLocaleDateString("sv"); // YYYY-MM-DD in the Pi's timezone
}

export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const n = Math.max(0, Number(new URL(req.url).searchParams.get("n") ?? 0) || 0);
  const cfg = await getConfig();
  const weather = cfg.location ? await getWeather(cfg.location) : null;

  const day = today();
  const rows = await db.select().from(clothes);
  const items = rows.map(toPublic);

  const ctx: Context = weather
    ? {
        // lean towards the warm part of the day, but respect the morning chill
        temp: weather.max * 0.45 + weather.feels * 0.35 + weather.min * 0.2,
        rain: weather.rain,
        snow: weather.kind === "snow",
        day,
      }
    : { temp: 18, rain: 0, snow: false, day };

  const ranked = rankOutfits(items, ctx);
  const [logged] = await db.select().from(outfitLog).where(eq(outfitLog.day, day)).limit(1);

  const available = items.filter((i) => i.available);
  let reason: string | null = null;
  if (items.length === 0) reason = "empty";
  else if (ranked.length === 0) reason = "incomplete";

  return Response.json({
    outfit: ranked.length ? ranked[n % ranked.length] : null,
    index: ranked.length ? n % ranked.length : 0,
    total: ranked.length,
    reason,
    availableCount: available.length,
    wornToday: logged ? (JSON.parse(logged.itemIds) as number[]) : null,
    weather: weather
      ? { temp: weather.temp, kind: weather.kind, label: weather.label, max: weather.max, min: weather.min, rain: weather.rain, city: weather.city }
      : null,
    hasLocation: !!cfg.location,
  });
}

/** "I'm wearing this" – remembers it so tomorrow looks different. */
export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is number => Number.isInteger(x)) : [];
  if (ids.length === 0) return Response.json({ error: "no items" }, { status: 400 });

  const day = today();
  const [prev] = await db.select().from(outfitLog).where(eq(outfitLog.day, day)).limit(1);
  if (prev) {
    const prevIds = JSON.parse(prev.itemIds) as number[];
    if (prevIds.length) {
      await db
        .update(clothes)
        .set({ timesWorn: sql`greatest(${clothes.timesWorn} - 1, 0)` })
        .where(inArray(clothes.id, prevIds));
    }
    await db.delete(outfitLog).where(eq(outfitLog.day, day));
  }
  await db
    .update(clothes)
    .set({ timesWorn: sql`${clothes.timesWorn} + 1`, lastWorn: day })
    .where(inArray(clothes.id, ids));
  await db.insert(outfitLog).values({ day, itemIds: JSON.stringify(ids) });
  // keep the log small
  const old = await db.select({ id: outfitLog.id }).from(outfitLog).orderBy(desc(outfitLog.id)).offset(60);
  if (old.length) await db.delete(outfitLog).where(inArray(outfitLog.id, old.map((o) => o.id)));
  return Response.json({ ok: true });
}
