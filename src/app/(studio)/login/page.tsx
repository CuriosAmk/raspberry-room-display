import { redirect } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import Panorama from "@/components/Panorama";
import { getSession, hasPassword } from "@/lib/auth";
import { getConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect(session.role === "kiosk" ? "/" : "/studio");

  const cfg = await getConfig();
  return (
    <>
      <Panorama pos={0.3} />
      <LoginForm hasPassword={await hasPassword()} remoteEnabled={cfg.remoteEnabled} />
    </>
  );
}
