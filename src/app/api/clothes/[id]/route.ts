import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clothes } from "@/db/schema";
import { DATA_DIR, requireSession } from "@/lib/auth";
import { getKind } from "@/lib/catalog";
import { toPublic } from "@/lib/outfit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const { error } = await requireSession();
  if (error) return error;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return Response.json({ error: "bad id" }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const set: Partial<typeof clothes.$inferInsert> = {};

  if (typeof body.name === "string" && body.name.trim()) set.name = body.name.trim().slice(0, 60);
  if (typeof body.available === "boolean") set.available = body.available;
  if (typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color)) set.color = body.color.toLowerCase();
  if (typeof body.kind === "string") {
    const k = getKind(body.kind);
    if (!k) return Response.json({ error: "unknown clothing type" }, { status: 400 });
    set.kind = k.key;
    set.category = k.category;
    set.warmth = k.warmth;
    set.formality = k.formality;
  }
  if (Object.keys(set).length === 0) return Response.json({ error: "nothing to update" }, { status: 400 });

  const [row] = await db.update(clothes).set(set).where(eq(clothes.id, id)).returning();
  if (!row) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ item: toPublic(row) });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { error } = await requireSession();
  if (error) return error;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return Response.json({ error: "bad id" }, { status: 400 });

  const [row] = await db.delete(clothes).where(eq(clothes.id, id)).returning();
  if (!row) return Response.json({ error: "not found" }, { status: 404 });
  try {
    fs.unlinkSync(path.join(DATA_DIR, "clothes", path.basename(row.imageFile)));
  } catch {
    /* already gone */
  }
  return Response.json({ ok: true });
}
