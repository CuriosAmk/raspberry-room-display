import { NextResponse } from "next/server";
import { COOKIE_NAME, cookieOptions, createToken, getKioskKey, hasPassword, safeEqual } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Signs the Pi's own browser in.
 *  - /api/kiosk?key=<contents of data/kiosk.key>   (used by pi/kiosk.sh)
 *  - /api/kiosk   without key: only while no password has been set yet
 *    (first-run setup – set a password right after the first boot!)
 */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  const allowed = key ? safeEqual(key, getKioskKey()) : !(await hasPassword());

  const res = new NextResponse(null, {
    status: 302,
    headers: { Location: allowed ? "/" : "/login" },
  });
  if (allowed) res.cookies.set(COOKIE_NAME, await createToken("kiosk"), cookieOptions("kiosk"));
  return res;
}
