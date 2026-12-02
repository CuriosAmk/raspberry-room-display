import { redirect } from "next/navigation";
import KioskApp from "@/components/KioskApp";
import { getSession, hasPassword } from "@/lib/auth";
import { getConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getSession();
  if (!session) {
    // brand-new install: the first browser to arrive becomes the kiosk until a password exists
    if (!(await hasPassword())) redirect("/api/kiosk");
    redirect("/login");
  }
  if (session.role === "remote") redirect("/studio");

  const config = await getConfig();
  return <KioskApp initialConfig={config} />;
}
