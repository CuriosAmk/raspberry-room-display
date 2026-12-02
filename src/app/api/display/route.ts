import { requireSession } from "@/lib/auth";
import { setBacklight } from "@/lib/display";

export const dynamic = "force-dynamic";

/** The kiosk UI calls this when night mode starts/ends (hardware backlight). */
export async function POST(req: Request) {
  const { error } = await requireSession({ kioskOnly: true });
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { level?: number };
  if (typeof body.level !== "number") return Response.json({ error: "level required" }, { status: 400 });
  const applied = await setBacklight(body.level);
  return Response.json({ ok: true, applied });
}
