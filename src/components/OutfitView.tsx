"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import FlatLay from "@/components/FlatLay";
import { CheckIcon, RefreshIcon, TeeIcon, WeatherIcon } from "@/components/icons";
import { api } from "@/lib/client";
import type { Outfit } from "@/lib/outfit";

type OutfitResp = {
  outfit: Outfit | null;
  index: number;
  total: number;
  reason: "empty" | "incomplete" | null;
  wornToday: number[] | null;
  weather: { temp: number; kind: string; label: string; max: number; min: number; rain: number; city: string } | null;
  hasLocation: boolean;
};

export default function OutfitView({
  emptyAction,
  reloadKey,
}: {
  emptyAction?: ReactNode;
  /** bump to refetch (e.g. after uploading a new piece) */
  reloadKey?: number;
}) {
  const [data, setData] = useState<OutfitResp | null>(null);
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (idx: number) => {
    setBusy(true);
    try {
      setData(await api<OutfitResp>(`/api/outfit?n=${idx}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  async function shuffle() {
    const next = n + 1;
    setN(next);
    await load(next);
  }

  async function wear() {
    if (!data?.outfit) return;
    setBusy(true);
    try {
      await api("/api/outfit", { method: "POST", json: { ids: data.outfit.items.map((i) => i.id) } });
      await load(n);
    } finally {
      setBusy(false);
    }
  }

  if (err && !data) {
    return <div className="flex h-full items-center justify-center text-[1.4rem] text-rose-300">{err}</div>;
  }

  if (!data) {
    return (
      <div className="flex h-full gap-[1.2rem]">
        <div className="shimmer h-full flex-1 rounded-[1.6rem]" />
        <div className="shimmer h-full w-[13rem] rounded-[1.6rem]" />
      </div>
    );
  }

  if (!data.outfit) {
    return (
      <div className="pop flex h-full flex-col items-center justify-center gap-[1rem] text-center">
        <div className="flex h-[7rem] w-[7rem] items-center justify-center rounded-[2rem] bg-white text-black">
          <TeeIcon className="h-[4.4rem] w-[4.4rem]" />
        </div>
        <div className="text-[1.9rem] font-semibold">
          {data.reason === "incomplete" ? "Almost there" : "Your wardrobe is empty"}
        </div>
        <div className="max-w-[34rem] text-[1.3rem] leading-snug text-white/65">
          {data.reason === "incomplete"
            ? "I need at least one top and one bottom (or a dress) that isn't in the laundry."
            : "Add photos of your clothes from your PC. The background gets removed there, you confirm, and they show up here."}
        </div>
        {emptyAction}
      </div>
    );
  }

  const w = data.weather;
  const wornSet = data.wornToday ? new Set(data.wornToday) : null;
  const ids = data.outfit.items.map((i) => i.id);
  const isWorn = !!wornSet && wornSet.size === ids.length && ids.every((i) => wornSet.has(i));
  const animKey = ids.join("-");

  return (
    <div className="flex h-full min-h-0 gap-[1.2rem]">
      <div className="h-full min-w-0 flex-1" style={{ opacity: busy ? 0.7 : 1, transition: "opacity 0.3s" }}>
        <FlatLay items={data.outfit.items} animKey={animKey} />
      </div>

      <div className="fade flex h-full w-[14rem] shrink-0 flex-col gap-[0.9rem]" key={`side-${animKey}`}>
        <div className="glass-dark rounded-[1.6rem] p-[1.2rem]">
          {w ? (
            <>
              <div className="flex items-center gap-[0.7rem]">
                <WeatherIcon kind={w.kind} className="h-[2.8rem] w-[2.8rem]" />
                <div className="text-[3rem] font-light leading-none">{w.temp}°</div>
              </div>
              <div className="mt-[0.5rem] text-[1.2rem] text-white/75">{w.label}</div>
              <div className="text-[1.1rem] text-white/50">
                {w.min}° / {w.max}° · {w.rain}% rain
              </div>
            </>
          ) : (
            <div className="text-[1.2rem] leading-snug text-white/65">
              {data.hasLocation ? "Weather unavailable right now." : "Set your city in Settings for weather-aware outfits."}
            </div>
          )}
        </div>

        <div className="px-[0.3rem] text-[1.25rem] leading-snug text-white/80">{data.outfit.note}</div>

        <div className="mt-auto flex flex-col gap-[0.7rem]">
          <button
            onClick={wear}
            disabled={busy || isWorn}
            className="press flex items-center justify-center gap-[0.6rem] rounded-full py-[1rem] text-[1.45rem] font-semibold"
            style={{
              background: isWorn ? "rgba(52,211,153,0.25)" : "#fff",
              color: isWorn ? "#6ee7b7" : "#0b1020",
              transition: "background 0.4s, color 0.4s",
            }}
          >
            <CheckIcon className="h-[1.8rem] w-[1.8rem]" />
            {isWorn ? "Worn today" : "Wear this"}
          </button>
          <button
            onClick={shuffle}
            disabled={busy || data.total < 2}
            className="press glass flex items-center justify-center gap-[0.6rem] rounded-full py-[0.9rem] text-[1.35rem] font-medium disabled:opacity-40"
          >
            <RefreshIcon className={`h-[1.8rem] w-[1.8rem] ${busy ? "spin" : ""}`} />
            Another
            {data.total > 1 && (
              <span className="text-[1.05rem] text-white/50">
                {data.index + 1}/{data.total}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
