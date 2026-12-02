"use client";

/**
 * Everything here runs in the browser on your PC – the Pi only ever receives
 * the finished cut-out. Models are downloaded once and cached by the browser.
 */

import { KINDS, rgbToHex } from "@/lib/catalog";

export type Progress = (stage: "download" | "process", pct: number | null) => void;

function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, type, quality));
}

/** Decode (respecting EXIF rotation) and shrink big phone photos before the AI sees them. */
export async function downscale(file: Blob, max = 1400): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const out = await canvasToBlob(c, "image/jpeg", 0.92);
  if (!out) throw new Error("Could not read this image");
  return out;
}

export async function removeBg(input: Blob, progress: Progress): Promise<Blob> {
  const { removeBackground } = await import("@imgly/background-removal");
  const run = (device: "gpu" | "cpu") =>
    removeBackground(input, {
      model: "isnet_fp16",
      device,
      output: { format: "image/png" },
      progress: (key: string, cur: number, total: number) => {
        if (key.startsWith("fetch")) progress("download", total ? cur / total : null);
        else progress("process", null);
      },
    });
  try {
    return await run("gpu");
  } catch {
    return await run("cpu");
  }
}

/** Crops to the visible pixels, shrinks for the Pi and measures the main colour. */
export async function finalizeCutout(png: Blob): Promise<{ blob: Blob; color: string }> {
  const bmp = await createImageBitmap(png);
  const full = document.createElement("canvas");
  full.width = bmp.width;
  full.height = bmp.height;
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(bmp, 0, 0);
  bmp.close();

  const { data, width, height } = fctx.getImageData(0, 0, full.width, full.height);
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error("Nothing was detected in this photo");

  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.03);
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const scale = Math.min(1, 720 / Math.max(sw, sh));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const octx = out.getContext("2d", { willReadFrequently: true })!;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(full, sx, sy, sw, sh, 0, 0, out.width, out.height);

  const color = dominantColor(octx, out.width, out.height);
  const blob = (await canvasToBlob(out, "image/webp", 0.92)) ?? (await canvasToBlob(out, "image/png"));
  if (!blob) throw new Error("Could not encode the cut-out");
  return { blob, color };
}

function dominantColor(ctx: CanvasRenderingContext2D, w: number, h: number): string {
  const { data } = ctx.getImageData(0, 0, w, h);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const stride = Math.max(1, Math.floor((w * h) / 20000));
  for (let i = 0; i < w * h; i += stride) {
    const o = i * 4;
    if (data[o + 3] < 230) continue;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
    buckets.set(key, e);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const e of buckets.values()) if (!best || e.n > best.n) best = e;
  if (!best) return "#808080";
  return rgbToHex(best.r / best.n, best.g / best.n, best.b / best.n);
}

/* ---------------- automatic clothing detection (CLIP, zero-shot) ---------------- */

// Loaded straight from a CDN at runtime (jsdelivr) so it never touches the Pi's build.

type Classifier = (img: string, labels: string[], opts?: Record<string, unknown>) => Promise<{ label: string; score: number }[]>;
let classifierPromise: Promise<Classifier> | null = null;

function getClassifier(progress: Progress): Promise<Classifier> {
  if (!classifierPromise) {
    classifierPromise = (async () => {
      // @ts-ignore - remote ES module, resolved by the browser at runtime
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tf: any = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2");
      return (await tf.pipeline("zero-shot-image-classification", "Xenova/clip-vit-base-patch32", {
        progress_callback: (p: { status: string; progress?: number }) => {
          if (p.status === "progress" && typeof p.progress === "number") progress("download", p.progress / 100);
        },
      })) as Classifier;
    })().catch((e) => {
      classifierPromise = null;
      throw e;
    });
  }
  return classifierPromise;
}

export async function detectKind(cutout: Blob, progress: Progress): Promise<{ key: string; score: number }[]> {
  const clf = await getClassifier(progress);
  progress("process", null);

  // flatten onto white so the classifier sees a clean product photo
  const bmp = await createImageBitmap(cutout);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const jpg = await canvasToBlob(c, "image/jpeg", 0.9);
  if (!jpg) throw new Error("encode failed");
  const url = URL.createObjectURL(jpg);
  try {
    const res = await clf(url, KINDS.map((k) => k.clip), {
      hypothesis_template: "a product photo of {} laid flat on a white background",
    });
    return res
      .map((r) => ({ key: KINDS.find((k) => k.clip === r.label)?.key ?? "", score: r.score }))
      .filter((r) => r.key)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  } finally {
    URL.revokeObjectURL(url);
  }
}
