import { redirect } from "next/navigation";
import Panorama from "@/components/Panorama";
import Studio from "@/components/Studio";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <>
      <Panorama pos={0.5} />
      <Studio role={session.role} />
    </>
  );
}
