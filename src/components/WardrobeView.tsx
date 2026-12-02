"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import ItemSheet from "@/components/ItemSheet";
import { CATEGORIES } from "@/lib/catalog";
import { api } from "@/lib/client";
import type { PublicItem } from "@/lib/outfit";

export function useItems() {
  const [items, setItems] = useState<PublicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const r = await api<{ items: PublicItem[] }>("/api/clothes");
      setItems(r.items);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { items, setItems, loading, reload };
}

export default function WardrobeView({
  items,
  setItems,
  loading,
  gridClass = "grid-cols-4",
  variant = "sheet",
  allowRename,
  empty,
  onMutate,
}: {
  items: PublicItem[];
  setItems: (fn: (prev: PublicItem[]) => PublicItem[]) => void;
  loading: boolean;
  gridClass?: string;
  variant?: "sheet" | "modal";
  allowRename?: boolean;
  empty?: ReactNode;
  onMutate?: () => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const [openId, setOpenId] = useState<number | null>(null);

  const shown = filter === "all" ? items : items.filter((i) => i.category === filter);
  const open = items.find((i) => i.id === openId) ?? null;

  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);

  if (loading) {
    return (
      <div className={`grid ${gridClass} gap-[0.8rem]`}>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="shimmer aspect-square rounded-[1.2rem]" />
        ))}
      </div>
    );
  }

  if (items.length === 0) return <>{empty}</>;

  return (
    <div className="flex h-full min-h-0 flex-col gap-[0.9rem]">
      <div className="no-scrollbar flex shrink-0 gap-[0.5rem] overflow-x-auto">
        {[{ key: "all", label: "All", n: items.length }, ...CATEGORIES.filter((c) => counts.get(c.key)).map((c) => ({ key: c.key, label: c.label, n: counts.get(c.key)! }))].map((c) => (
          <button
            key={c.key}
            onClick={() => setFilter(c.key)}
            className="press shrink-0 rounded-full px-[1.2rem] py-[0.6rem] text-[1.25rem] font-medium"
            style={{
              background: filter === c.key ? "#fff" : "rgba(255,255,255,0.12)",
              color: filter === c.key ? "#0b1020" : "#fff",
              transition: "background 0.35s, color 0.35s",
            }}
          >
            {c.label} <span className="opacity-55">{c.n}</span>
          </button>
        ))}
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-[1rem]">
        <div key={filter} className={`grid ${gridClass} gap-[0.8rem]`}>
          {shown.map((item, i) => (
            <button
              key={item.id}
              onClick={() => setOpenId(item.id)}
              className="press pop relative aspect-square overflow-hidden rounded-[1.2rem] p-[0.7rem]"
              style={{ "--d": `${Math.min(i, 14) * 35}ms`, background: "linear-gradient(145deg,#e7e3db,#d3cec4)" } as React.CSSProperties}
              aria-label={item.name}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.imageUrl}
                alt={item.name}
                loading="lazy"
                draggable={false}
                className="h-full w-full object-contain"
                style={{ opacity: item.available ? 1 : 0.4, filter: "drop-shadow(0 0.3rem 0.4rem rgba(0,0,0,0.25))", transition: "opacity 0.3s" }}
              />
              {!item.available && (
                <span className="absolute bottom-[0.4rem] left-[0.4rem] rounded-full bg-slate-900/80 px-[0.7rem] py-[0.15rem] text-[1rem] text-white">
                  Laundry
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {open && (
        <ItemSheet
          item={open}
          variant={variant}
          allowRename={allowRename}
          onClose={() => setOpenId(null)}
          onChanged={(u) => {
            setItems((prev) => prev.map((p) => (p.id === u.id ? u : p)));
            onMutate?.();
          }}
          onDeleted={(id) => {
            setItems((prev) => prev.filter((p) => p.id !== id));
            setOpenId(null);
            onMutate?.();
          }}
        />
      )}
    </div>
  );
}
