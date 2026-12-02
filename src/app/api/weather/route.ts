import { requireSession } from "@/lib/auth";
import { getConfig } from "@/lib/settings";
import { geocode, getWeather } from "@/lib/weather";

export const dynamic = "force-dynamic";

/** GET /api/weather            -> forecast for the saved city
 *  GET /api/weather?q=Berlin   -> city search (used by the settings screen) */
export async function GET(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const q = new URL(req.url).searchParams.get("q");
  if (q !== null) {
    if (q.trim().length < 2) return Response.json({ results: [] });
    return Response.json({ results: await geocode(q.trim()) });
  }

  const cfg = await getConfig();
  if (!cfg.location) return Response.json({ weather: null, hasLocation: false });
  const weather = await getWeather(cfg.location);
  return Response.json({ weather, hasLocation: true });
}
