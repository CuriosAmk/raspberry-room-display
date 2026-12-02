import { NextResponse } from "next/server";
import {
  COOKIE_NAME,
  checkPassword,
  cookieOptions,
  createToken,
  hasPassword,
  loginLocked,
  registerLoginResult,
} from "@/lib/auth";
import { getConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Password login for your PC. Only works while hosting is switched on. */
export async function POST(req: Request) {
  const cfg = await getConfig();
  if (!cfg.remoteEnabled) {
    return Response.json({ error: "Hosting is switched off on the Pi." }, { status: 403 });
  }
  if (!(await hasPassword())) {
    return Response.json({ error: "No password set on the Pi yet." }, { status: 403 });
  }
  const wait = loginLocked();
  if (wait > 0) {
    return Response.json(
      { error: `Too many attempts. Try again in ${Math.ceil(wait / 1000)}s.` },
      { status: 429 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as { password?: string };
  const ok = typeof body.password === "string" && (await checkPassword(body.password));
  registerLoginResult(ok);
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600));
    return Response.json({ error: "Wrong password." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, await createToken("remote"), cookieOptions("remote"));
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return res;
}
