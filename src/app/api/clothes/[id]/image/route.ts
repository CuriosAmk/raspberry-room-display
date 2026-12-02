import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clothes } from "@/db/schema";
import { DATA_DIR, requireSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { error } = await requireSession();
  if (error) return error;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return new Response("bad id", { status: 400 });

  const [row] = await db.select().from(clothes).where(eq(clothes.id, id)).limit(1);
  if (!row) return new Response("not found", { status: 404 });

  try {
    const buf = fs.readFileSync(path.join(DATA_DIR, "clothes", path.basename(row.imageFile)));
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": row.imageMime,
        // images never change once stored; ids are never reused
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("missing file", { status: 404 });
  }
}
