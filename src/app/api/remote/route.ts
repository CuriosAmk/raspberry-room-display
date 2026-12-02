import os from "node:os";
import { hasPassword, requireSession } from "@/lib/auth";
import { getConfig, updateConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

async function status(req: Request) {
  const cfg = await getConfig();
  const host = req.headers.get("host") ?? "";
  const port = host.includes(":") ? host.split(":").pop() : process.env.PORT || "3000";
  const hostName = os.hostname().replace(/\.local$/, "");
  const urls: string[] = [`http://${hostName}.local:${port}`];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family === "IPv4" && !ni.internal) urls.push(`http://${ni.address}:${port}`);
    }
  }
  return { enabled: cfg.remoteEnabled, hasPassword: await hasPassword(), urls };
}

export async function GET(req: Request) {
  const { error } = await requireSession({ kioskOnly: true });
  if (error) return error;
  return Response.json(await status(req));
}

/** The big on/off switch in the clothing window. */
export async function POST(req: Request) {
  const { error } = await requireSession({ kioskOnly: true });
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { enabled?: boolean };
  if (typeof body.enabled !== "boolean") {
    return Response.json({ error: "enabled must be boolean" }, { status: 400 });
  }
  if (body.enabled && !(await hasPassword())) {
    return Response.json({ error: "Set a password first." }, { status: 400 });
  }
  await updateConfig({ remoteEnabled: body.enabled });
  return Response.json(await status(req));
}
