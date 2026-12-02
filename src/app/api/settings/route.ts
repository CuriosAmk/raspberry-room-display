import { hasPassword, requireSession } from "@/lib/auth";
import { getConfig, updateConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;
  return Response.json({ config: await getConfig(), hasPassword: await hasPassword() });
}

export async function PATCH(req: Request) {
  const { error } = await requireSession({ kioskOnly: true });
  if (error) return error;
  const patch = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (patch.remoteEnabled === true && !(await hasPassword())) {
    return Response.json({ error: "Set a password first." }, { status: 400 });
  }
  const config = await updateConfig(patch);
  return Response.json({ config, hasPassword: await hasPassword() });
}
