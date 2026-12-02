import { hasPassword, requireSession, setPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Set / change the password for remote access. Only from the Pi itself. */
export async function POST(req: Request) {
  const { error } = await requireSession({ kioskOnly: true });
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { password?: string };
  const pw = body.password;
  if (typeof pw !== "string" || pw.length < 6 || pw.length > 100) {
    return Response.json({ error: "Use at least 6 characters." }, { status: 400 });
  }
  await setPassword(pw);
  return Response.json({ ok: true, hasPassword: await hasPassword() });
}
