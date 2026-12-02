import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { clothes } from "@/db/schema";
import { DATA_DIR, requireSession } from "@/lib/auth";
import { getKind } from "@/lib/catalog";
import { toPublic } from "@/lib/outfit";

export const dynamic = "force-dynamic";

const CLOTHES_DIR = path.join(DATA_DIR, "clothes");
const MAX_BYTES = 8 * 1024 * 1024;

function detectMime(buf: Buffer): "image/png" | "image/webp" | null {
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length > 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

export async function GET() {
  const { error } = await requireSession();
  if (error) return error;
  const rows = await db.select().from(clothes).orderBy(desc(clothes.createdAt));
  return Response.json({ items: rows.map(toPublic) });
}

/** Receives the already background-removed image from the PC. */
export async function POST(req: Request) {
  const { error } = await requireSession();
  if (error) return error;

  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!form || !(file instanceof File)) {
    return Response.json({ error: "image missing" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return Response.json({ error: "image too large" }, { status: 413 });

  const buf = Buffer.from(await file.arrayBuffer());
  const mime = detectMime(buf);
  if (!mime) return Response.json({ error: "Only PNG or WebP cut-outs are accepted" }, { status: 400 });

  const kind = getKind(String(form.get("kind") ?? ""));
  if (!kind) return Response.json({ error: "unknown clothing type" }, { status: 400 });

  const rawColor = String(form.get("color") ?? "");
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toLowerCase() : "#808080";
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || kind.label;

  fs.mkdirSync(CLOTHES_DIR, { recursive: true });
  const fileName = `${crypto.randomUUID()}.${mime === "image/png" ? "png" : "webp"}`;
  fs.writeFileSync(path.join(CLOTHES_DIR, fileName), buf);

  const [row] = await db
    .insert(clothes)
    .values({
      name,
      kind: kind.key,
      category: kind.category,
      color,
      warmth: kind.warmth,
      formality: kind.formality,
      imageFile: fileName,
      imageMime: mime,
    })
    .returning();

  return Response.json({ item: toPublic(row) }, { status: 201 });
}
