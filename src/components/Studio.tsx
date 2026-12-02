"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, SparkIcon, TrashIcon, UploadIcon } from "@/components/icons";
import OutfitView from "@/components/OutfitView";
import WardrobeView, { useItems } from "@/components/WardrobeView";
import { CATEGORIES, KINDS, colorName, getKind } from "@/lib/catalog";
import { api } from "@/lib/client";
import type { PublicItem } from "@/lib/outfit";
import { detectKind, downscale, finalizeCutout, removeBg } from "@/lib/vision";

type Stage = "queued" | "removing" | "detecting" | "review" | "saving" | "error";

type Job = {
  id: string;
  file: File;
  originalUrl: string;
  stage: Stage;
  pct: number | null;
  note: string;
  cutout?: Blob;
  cutoutUrl?: string;
  color: string;
  kind: string;
  name: string;
  nameTouched: boolean;
  suggestions: { key: string; score: number }[];
  error?: string;
};

const uid = () => Math.random().toString(36).slice(2);

export default function Studio({ role }: { role: "kiosk" | "remote" }) {
  const { items, setItems, loading } = useItems();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [outfitKey, setOutfitKey] = useState(0);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const working = useRef(false);

  const patch = useCallback((id: string, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...p } : j))), []);

  /* ---------- background processing queue (runs while you review earlier pieces) ---------- */
  const jobsRef = useRef(jobs);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const pump = useCallback(async () => {
    if (working.current) return;
    const job = jobsRef.current.find((j) => j.stage === "queued");
    if (!job) return;
    working.current = true;
    try {
      patch(job.id, { stage: "removing", pct: null, note: "Preparing photo…" });
      const small = await downscale(job.file);
      const raw = await removeBg(small, (stage, pct) =>
        patch(job.id, {
          pct,
          note: stage === "download" ? "Loading cut-out AI (first time only, ~80 MB)…" : "Removing background…",
        }),
      );
      const { blob, color } = await finalizeCutout(raw);
      const cutoutUrl = URL.createObjectURL(blob);
      patch(job.id, { stage: "detecting", cutout: blob, cutoutUrl, color, pct: null, note: "Recognising the piece…" });

      let suggestions: { key: string; score: number }[] = [];
      let note = "";
      try {
        suggestions = await detectKind(blob, (stage, pct) =>
          patch(job.id, { pct, note: stage === "download" ? "Loading recogniser (first time only)…" : "Recognising the piece…" }),
        );
      } catch {
        note = "Couldn't auto-detect (offline?). Please pick the type.";
      }
      const kind = suggestions[0]?.key ?? "tshirt";
      const k = getKind(kind)!;
      patch(job.id, {
        stage: "review",
        suggestions,
        kind,
        name: `${colorName(color)} ${k.label.toLowerCase()}`.replace(/^./, (c) => c.toUpperCase()),
        note,
        pct: null,
      });
    } catch (e) {
      patch(job.id, { stage: "error", error: (e as Error).message || "Something went wrong" });
    } finally {
      working.current = false;
      setTimeout(pump, 50);
    }
  }, [patch]);

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (!list.length) return;
      setJobs((js) => [
        ...js,
        ...list.map<Job>((file) => ({
          id: uid(),
          file,
          originalUrl: URL.createObjectURL(file),
          stage: "queued",
          pct: null,
          note: "Waiting…",
          color: "#808080",
          kind: "tshirt",
          name: "",
          nameTouched: false,
          suggestions: [],
        })),
      ]);
      setTimeout(pump, 150);
    },
    [pump],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  function discard(id: string) {
    setJobs((js) => {
      const j = js.find((x) => x.id === id);
      if (j) {
        URL.revokeObjectURL(j.originalUrl);
        if (j.cutoutUrl) URL.revokeObjectURL(j.cutoutUrl);
      }
      return js.filter((x) => x.id !== id);
    });
  }

  async function confirm(job: Job) {
    if (!job.cutout) return;
    patch(job.id, { stage: "saving" });
    try {
      const fd = new FormData();
      fd.set("image", job.cutout, "cutout.webp");
      fd.set("kind", job.kind);
      fd.set("name", job.name);
      fd.set("color", job.color);
      const res = await fetch("/api/clothes", { method: "POST", body: fd });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const j = (await res.json()) as { item?: PublicItem; error?: string };
      if (!res.ok || !j.item) throw new Error(j.error || "Upload failed");
      setItems((prev) => [j.item!, ...prev]);
      setOutfitKey((k) => k + 1);
      discard(job.id);
    } catch (e) {
      patch(job.id, { stage: "review", note: (e as Error).message });
    }
  }

  async function signOut() {
    await fetch("/api/auth", { method: "DELETE" });
    window.location.href = "/login";
  }

  const current = jobs[0];
  const waiting = jobs.slice(1);

  return (
    <div className="mx-auto max-w-[118rem] px-[2rem] pb-[6rem] pt-[2.4rem] text-[1.4rem]">
      <header className="mb-[2.4rem] flex items-center gap-[1.4rem]">
        <div className="flex h-[4.4rem] w-[4.4rem] items-center justify-center rounded-[1.3rem] bg-white text-black">
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-[2.8rem] w-[2.8rem]">
            <path d="M8.2 3.2 3 5.6a1 1 0 0 0-.5 1.3l1.6 3.6a1 1 0 0 0 1.3.5L7 10.4V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-9.6l1.6.6a1 1 0 0 0 1.3-.5l1.6-3.6a1 1 0 0 0-.5-1.3l-5.2-2.4c-.3 1.3-1.9 2.2-3.8 2.2S8.5 4.5 8.2 3.2Z" />
          </svg>
        </div>
        <div>
          <h1 className="text-[2.4rem] font-semibold leading-tight">Wardrobe Studio</h1>
          <div className="flex items-center gap-[0.6rem] text-[1.2rem] text-white/60">
            <span className="h-[0.8rem] w-[0.8rem] rounded-full bg-emerald-400" style={{ boxShadow: "0 0 0.8rem #34d399" }} />
            Connected to your Pi · {items.length} piece{items.length === 1 ? "" : "s"}
          </div>
        </div>
        <div className="ml-auto flex gap-[0.8rem]">
          {role === "kiosk" && (
            <a href="/" className="press glass rounded-full px-[1.6rem] py-[0.8rem] text-[1.3rem]">
              Clock
            </a>
          )}
          {role === "remote" && (
            <button onClick={signOut} className="press glass rounded-full px-[1.6rem] py-[0.8rem] text-[1.3rem]">
              Sign out
            </button>
          )}
        </div>
      </header>

      <div className="grid gap-[1.8rem] lg:grid-cols-[1.25fr_1fr]">
        {/* ------------ add clothing ------------ */}
        <section className="glass-dark rise rounded-[2rem] p-[2rem]">
          <h2 className="mb-[1.2rem] flex items-center gap-[0.8rem] text-[1.8rem] font-semibold">
            <UploadIcon className="h-[2.2rem] w-[2.2rem]" /> Add clothing
          </h2>

          {!current ? (
            <button
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                addFiles(e.dataTransfer.files);
              }}
              className="flex h-[34rem] w-full flex-col items-center justify-center gap-[1rem] rounded-[1.6rem] border-2 border-dashed text-center"
              style={{
                borderColor: drag ? "#fff" : "rgba(255,255,255,0.25)",
                background: drag ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.03)",
                transition: "all 0.3s",
                transform: drag ? "scale(1.015)" : "none",
              }}
            >
              <div className="flex h-[7rem] w-[7rem] items-center justify-center rounded-full bg-white/10">
                <UploadIcon className="h-[3.4rem] w-[3.4rem]" />
              </div>
              <div className="text-[1.9rem] font-medium">Drop photos here, click, or paste</div>
              <div className="max-w-[40rem] text-[1.3rem] leading-snug text-white/55">
                Lay a piece on the floor and take a photo. This PC removes the background and recognises the type —
                nothing is sent to the Pi until you confirm.
              </div>
            </button>
          ) : (
            <JobCard
              key={current.id}
              job={current}
              onChange={(p) => patch(current.id, p)}
              onConfirm={() => confirm(current)}
              onDiscard={() => discard(current.id)}
            />
          )}

          {(waiting.length > 0 || current) && (
            <div className="mt-[1.4rem] flex items-center gap-[0.8rem]">
              {waiting.map((j) => (
                <div key={j.id} className="pop relative h-[5.6rem] w-[5.6rem] overflow-hidden rounded-[1.2rem] bg-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={j.originalUrl} alt="" className="h-full w-full object-cover opacity-70" />
                  {j.stage !== "review" && j.stage !== "error" && <div className="shimmer absolute inset-0" />}
                  {j.stage === "review" && (
                    <div className="absolute inset-0 flex items-center justify-center bg-emerald-500/40">
                      <CheckIcon className="h-[2.4rem] w-[2.4rem]" />
                    </div>
                  )}
                </div>
              ))}
              <button onClick={() => inputRef.current?.click()} className="press glass rounded-full px-[1.4rem] py-[0.8rem] text-[1.3rem]">
                + More photos
              </button>
            </div>
          )}

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </section>

        {/* ------------ outfit preview ------------ */}
        <section className="glass-dark rise rounded-[2rem] p-[2rem]" style={{ "--d": "120ms" } as React.CSSProperties}>
          <h2 className="mb-[1.2rem] flex items-center gap-[0.8rem] text-[1.8rem] font-semibold">
            <SparkIcon className="h-[2.2rem] w-[2.2rem]" /> Today&apos;s outfit
          </h2>
          <div className="h-[36rem]">
            <OutfitView reloadKey={outfitKey} />
          </div>
        </section>
      </div>

      {/* ------------ wardrobe ------------ */}
      <section className="glass-dark rise mt-[1.8rem] rounded-[2rem] p-[2rem]" style={{ "--d": "220ms" } as React.CSSProperties}>
        <h2 className="mb-[1.2rem] text-[1.8rem] font-semibold">Wardrobe</h2>
        <WardrobeView
          items={items}
          setItems={setItems}
          loading={loading}
          gridClass="grid-cols-3 sm:grid-cols-5 lg:grid-cols-8"
          variant="modal"
          allowRename
          onMutate={() => setOutfitKey((k) => k + 1)}
          empty={<div className="py-[3rem] text-center text-[1.4rem] text-white/55">No clothes yet – add your first piece above.</div>}
        />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function JobCard({
  job,
  onChange,
  onConfirm,
  onDiscard,
}: {
  job: Job;
  onChange: (p: Partial<Job>) => void;
  onConfirm: () => void;
  onDiscard: () => void;
}) {
  const busy = job.stage === "queued" || job.stage === "removing" || job.stage === "detecting";

  if (job.stage === "error") {
    return (
      <div className="pop flex flex-col items-center gap-[1.2rem] rounded-[1.6rem] bg-rose-500/10 p-[2.4rem] text-center">
        <div className="text-[1.7rem] font-medium text-rose-200">That didn&apos;t work</div>
        <div className="text-[1.3rem] text-rose-100/70">{job.error}</div>
        <button onClick={onDiscard} className="press rounded-full bg-white px-[2rem] py-[0.9rem] text-[1.4rem] font-semibold text-slate-900">
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div className="fade">
      <div className="grid grid-cols-2 gap-[1.2rem]">
        <figure>
          <figcaption className="mb-[0.5rem] text-[1.1rem] uppercase tracking-widest text-white/45">Original</figcaption>
          <div className="relative aspect-square overflow-hidden rounded-[1.4rem] bg-black/40">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={job.originalUrl} alt="original" className="h-full w-full object-contain" />
            {busy && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-[1rem] bg-black/55 p-[1.4rem] text-center">
                <div className="spin h-[3.4rem] w-[3.4rem] rounded-full border-[0.35rem] border-white/25 border-t-white" />
                <div className="text-[1.3rem]">{job.note}</div>
                {job.pct !== null && (
                  <div className="h-[0.5rem] w-[80%] overflow-hidden rounded-full bg-white/20">
                    <div className="h-full rounded-full bg-white" style={{ width: `${Math.round(job.pct * 100)}%`, transition: "width 0.3s" }} />
                  </div>
                )}
              </div>
            )}
          </div>
        </figure>
        <figure>
          <figcaption className="mb-[0.5rem] text-[1.1rem] uppercase tracking-widest text-white/45">Background removed</figcaption>
          <div className="checker relative flex aspect-square items-center justify-center overflow-hidden rounded-[1.4rem] p-[0.8rem]">
            {job.cutoutUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={job.cutoutUrl} src={job.cutoutUrl} alt="cut-out" className="pop max-h-full max-w-full object-contain" style={{ filter: "drop-shadow(0 0.4rem 0.6rem rgba(0,0,0,0.3))" }} />
            ) : (
              <div className="shimmer absolute inset-0 opacity-60" />
            )}
          </div>
        </figure>
      </div>

      {(job.stage === "review" || job.stage === "saving") && (
        <div className="rise mt-[1.4rem] flex flex-col gap-[1.1rem]">
          {job.suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-[0.6rem]">
              <span className="text-[1.2rem] text-white/55">Detected:</span>
              {job.suggestions.slice(0, 3).map((s, i) => {
                const k = getKind(s.key)!;
                return (
                  <button
                    key={s.key}
                    onClick={() => onChange({ kind: s.key, name: job.nameTouched ? job.name : `${colorName(job.color)} ${k.label.toLowerCase()}` })}
                    className="press rounded-full px-[1.2rem] py-[0.5rem] text-[1.25rem]"
                    style={{ background: job.kind === s.key ? "#fff" : "rgba(255,255,255,0.1)", color: job.kind === s.key ? "#0b1020" : "#fff", transition: "all 0.3s" }}
                  >
                    {k.label} <span className="opacity-55">{Math.round(s.score * 100)}%</span>
                    {i === 0 && " ✓"}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto] gap-[0.8rem]">
            <input
              value={job.name}
              maxLength={60}
              onChange={(e) => onChange({ name: e.target.value, nameTouched: true })}
              placeholder="Name"
              className="rounded-[1.1rem] bg-white/10 px-[1.2rem] py-[1rem] text-[1.5rem] outline-none focus:bg-white/15"
            />
            <label className="flex items-center gap-[0.7rem] rounded-[1.1rem] bg-white/10 px-[1.1rem] text-[1.2rem] text-white/70">
              Colour
              <input type="color" value={job.color} onChange={(e) => onChange({ color: e.target.value })} className="h-[2.8rem] w-[3.4rem] cursor-pointer rounded bg-transparent" />
            </label>
          </div>

          <select
            value={job.kind}
            onChange={(e) => onChange({ kind: e.target.value })}
            className="rounded-[1.1rem] bg-white/10 px-[1.2rem] py-[1rem] text-[1.4rem] outline-none"
          >
            {CATEGORIES.map((c) => (
              <optgroup key={c.key} label={c.label} className="text-black">
                {KINDS.filter((k) => k.category === c.key).map((k) => (
                  <option key={k.key} value={k.key} className="text-black">
                    {k.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          {job.note && <div className="text-[1.25rem] text-amber-200">{job.note}</div>}

          <div className="flex gap-[0.8rem]">
            <button
              onClick={onConfirm}
              disabled={job.stage === "saving" || !job.name.trim()}
              className="press flex flex-1 items-center justify-center gap-[0.7rem] rounded-full bg-white py-[1.1rem] text-[1.5rem] font-semibold text-slate-900 disabled:opacity-60"
            >
              {job.stage === "saving" ? (
                <>
                  <span className="spin inline-block h-[1.8rem] w-[1.8rem] rounded-full border-[0.3rem] border-slate-300 border-t-slate-900" /> Sending to Pi…
                </>
              ) : (
                <>
                  <CheckIcon className="h-[2rem] w-[2rem]" /> Looks good – add to wardrobe
                </>
              )}
            </button>
            <button onClick={onDiscard} disabled={job.stage === "saving"} className="press glass flex items-center gap-[0.6rem] rounded-full px-[1.6rem] text-[1.4rem] text-rose-200">
              <TrashIcon className="h-[1.9rem] w-[1.9rem]" /> Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
