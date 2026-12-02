"use client";

import { useState } from "react";
import { CATEGORIES, KINDS } from "@/lib/catalog";
import { api } from "@/lib/client";
import type { PublicItem } from "@/lib/outfit";
import { TrashIcon } from "@/components/icons";
import { Switch } from "@/components/ui";

/** Edit sheet for one piece. `variant="sheet"` slides up (Pi), "modal" is centred (PC). */
export default function ItemSheet({
  item,
  onClose,
  onChanged,
  onDeleted,
  allowRename,
  variant = "sheet",
}: {
  item: PublicItem;
  onClose: () => void;
  onChanged: (item: PublicItem) => void;
  onDeleted: (id: number) => void;
  allowRename?: boolean;
  variant?: "sheet" | "modal";
}) {
  const [name, setName] = useState(item.name);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await api<{ item: PublicItem }>(`/api/clothes/${item.id}`, { method: "PATCH", json: body });
      onChanged(r.item);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/api/clothes/${item.id}`, { method: "DELETE" });
      onDeleted(item.id);
    } finally {
      setBusy(false);
    }
  }

  const modal = variant === "modal";

  return (
    <div
      className={`fixed inset-0 z-30 flex fade ${modal ? "items-center justify-center p-[2rem]" : "items-end"}`}
      style={{ background: "rgba(3,6,14,0.62)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${modal ? "pop w-full max-w-[64rem] rounded-[2rem]" : "sheet-up w-full rounded-t-[2rem]"} flex gap-[1.6rem] p-[1.6rem]`}
        style={{ background: "#121a2e", border: "1px solid rgba(255,255,255,0.1)", maxHeight: modal ? "90vh" : "86vh" }}
      >
        <div
          className="flex shrink-0 items-center justify-center rounded-[1.4rem] p-[1rem]"
          style={{ width: modal ? "24rem" : "13rem", height: modal ? "24rem" : "13rem", background: "linear-gradient(145deg,#e7e3db,#d3cec4)" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.imageUrl} alt={item.name} className="max-h-full max-w-full object-contain" style={{ filter: "drop-shadow(0 0.4rem 0.5rem rgba(0,0,0,0.3))" }} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[1rem]">
          {allowRename ? (
            <input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name !== item.name && patch({ name })}
              className="w-full rounded-[1rem] bg-white/10 px-[1.2rem] py-[0.9rem] text-[1.8rem] font-semibold outline-none focus:bg-white/15"
            />
          ) : (
            <div className="truncate text-[1.9rem] font-semibold">{item.name}</div>
          )}

          <div>
            <div className="mb-[0.5rem] text-[1.1rem] uppercase tracking-widest text-white/45">Type</div>
            <div className="no-scrollbar flex max-h-[11rem] flex-wrap gap-[0.5rem] overflow-y-auto">
              {CATEGORIES.map((c) =>
                KINDS.filter((k) => k.category === c.key).map((k) => (
                  <button
                    key={k.key}
                    onClick={() => patch({ kind: k.key })}
                    className="press rounded-full px-[1.1rem] py-[0.55rem] text-[1.2rem]"
                    style={{
                      background: k.key === item.kind ? "#fff" : "rgba(255,255,255,0.1)",
                      color: k.key === item.kind ? "#0b1020" : "#fff",
                      transition: "background 0.3s, color 0.3s",
                    }}
                  >
                    {k.label}
                  </button>
                )),
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-[1rem]">
            <div>
              <div className="text-[1.4rem] font-medium">In the laundry</div>
              <div className="text-[1.1rem] text-white/50">Won&apos;t be suggested while on</div>
            </div>
            <Switch label="In the laundry" checked={!item.available} busy={busy} onChange={(v) => patch({ available: !v })} />
          </div>

          <div className="mt-auto flex items-center justify-between gap-[1rem]">
            <button
              onClick={() => (confirm ? remove() : setConfirm(true))}
              disabled={busy}
              className="press flex items-center gap-[0.6rem] rounded-full px-[1.4rem] py-[0.8rem] text-[1.3rem] font-medium"
              style={{ background: confirm ? "#e11d48" : "rgba(255,255,255,0.1)", color: confirm ? "#fff" : "#fda4af", transition: "background 0.3s" }}
            >
              <TrashIcon className="h-[1.8rem] w-[1.8rem]" />
              {confirm ? "Really delete?" : "Delete"}
            </button>
            <button onClick={onClose} className="press rounded-full bg-white px-[2.2rem] py-[0.8rem] text-[1.4rem] font-semibold text-slate-900">
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
