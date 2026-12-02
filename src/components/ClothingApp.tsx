"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, TeeIcon, WifiIcon } from "@/components/icons";
import OutfitView from "@/components/OutfitView";
import { Switch, TextEntry } from "@/components/ui";
import WardrobeView, { useItems } from "@/components/WardrobeView";
import { api } from "@/lib/client";

type Tab = "outfit" | "wardrobe" | "remote";
const TABS: { key: Tab; label: string }[] = [
  { key: "outfit", label: "Today" },
  { key: "wardrobe", label: "Wardrobe" },
  { key: "remote", label: "Remote" },
];

type RemoteStatus = { enabled: boolean; hasPassword: boolean; urls: string[] };

export default function ClothingApp({
  onBack,
  onPan,
  onHostingChange,
}: {
  onBack: () => void;
  onPan: (offset: number) => void;
  onHostingChange: (v: boolean) => void;
}) {
  const [tab, setTab] = useState<Tab>("outfit");
  const [outfitKey, setOutfitKey] = useState(0);
  const { items, setItems, loading } = useItems();
  const [hosting, setHosting] = useState(false);

  useEffect(() => {
    onPan(TABS.findIndex((t) => t.key === tab) * 0.06 - 0.06);
  }, [tab, onPan]);

  const status = useCallback((s: RemoteStatus) => {
    setHosting(s.enabled);
    onHostingChange(s.enabled);
  }, [onHostingChange]);

  useEffect(() => {
    api<RemoteStatus>("/api/remote").then(status).catch(() => {});
  }, [status]);

  return (
    <div className="flex h-full flex-col px-[1.8rem] pb-[1.4rem] pt-[1.3rem]">
      <header className="mb-[1.1rem] flex shrink-0 items-center gap-[1.1rem]">
        <button onClick={onBack} aria-label="Back" className="press glass flex h-[3.6rem] w-[3.6rem] items-center justify-center rounded-full">
          <ChevronLeft className="h-[2rem] w-[2rem]" />
        </button>

        <nav className="glass-dark relative flex rounded-full p-[0.3rem]">
          <div
            className="absolute rounded-full bg-white"
            style={{
              top: "0.3rem",
              bottom: "0.3rem",
              left: "0.3rem",
              width: `calc((100% - 0.6rem) / ${TABS.length})`,
              transform: `translateX(${TABS.findIndex((t) => t.key === tab) * 100}%)`,
              transition: "transform 0.55s cubic-bezier(0.22,1,0.36,1)",
            }}
          />
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className="relative z-10 rounded-full px-[1.6rem] py-[0.8rem] text-[1.4rem] font-medium"
              style={{ color: tab === t.key ? "#0b1020" : "rgba(255,255,255,0.85)", transition: "color 0.3s" }}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-[0.6rem] text-[1.15rem] text-white/70">
          <span
            className="h-[0.9rem] w-[0.9rem] rounded-full"
            style={{
              background: hosting ? "#34d399" : "#64748b",
              boxShadow: hosting ? "0 0 1rem #34d399" : "none",
              animation: hosting ? "breathe 2.4s ease-in-out infinite" : "none",
            }}
          />
          {hosting ? "Hosting" : "Offline"}
        </div>
      </header>

      <div key={tab} className="screen-in min-h-0 flex-1">
        {tab === "outfit" && (
          <OutfitView
            reloadKey={outfitKey}
            emptyAction={
              <button onClick={() => setTab("remote")} className="press mt-[0.4rem] flex items-center gap-[0.6rem] rounded-full bg-white px-[1.8rem] py-[0.9rem] text-[1.4rem] font-semibold text-slate-900">
                <WifiIcon className="h-[1.9rem] w-[1.9rem]" /> Set up remote upload
              </button>
            }
          />
        )}
        {tab === "wardrobe" && (
          <WardrobeView
            items={items}
            setItems={setItems}
            loading={loading}
            onMutate={() => setOutfitKey((k) => k + 1)}
            empty={
              <div className="flex h-full flex-col items-center justify-center gap-[1rem] text-center">
                <TeeIcon className="h-[5rem] w-[5rem] opacity-60" />
                <div className="max-w-[32rem] text-[1.35rem] text-white/65">
                  Nothing here yet. Switch on hosting in the Remote tab and add clothes from your PC.
                </div>
              </div>
            }
          />
        )}
        {tab === "remote" && <RemoteView onStatus={status} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function RemoteView({ onStatus }: { onStatus: (s: RemoteStatus) => void }) {
  const [s, setS] = useState<RemoteStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<null | "enable" | "change">(null);
  const [err, setErr] = useState<string | null>(null);

  const apply = useCallback(
    (next: RemoteStatus) => {
      setS(next);
      onStatus(next);
    },
    [onStatus],
  );

  useEffect(() => {
    api<RemoteStatus>("/api/remote").then(apply).catch((e) => setErr((e as Error).message));
  }, [apply]);

  async function toggle(enabled: boolean) {
    if (enabled && s && !s.hasPassword) {
      setErr(null);
      setEntry("enable");
      return;
    }
    setBusy(true);
    try {
      apply(await api<RemoteStatus>("/api/remote", { method: "POST", json: { enabled } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(pw: string) {
    const mode = entry;
    setBusy(true);
    setErr(null);
    try {
      await api("/api/password", { method: "POST", json: { password: pw } });
      if (mode === "enable") {
        apply(await api<RemoteStatus>("/api/remote", { method: "POST", json: { enabled: true } }));
      } else {
        apply(await api<RemoteStatus>("/api/remote"));
      }
      setEntry(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <div className="shimmer h-full rounded-[1.6rem]" />;

  return (
    <div className="flex h-full gap-[1.2rem]">
      <div className="glass flex w-[19rem] shrink-0 flex-col justify-between rounded-[1.8rem] p-[1.6rem]">
        <div>
          <div className="text-[1.9rem] font-semibold leading-tight">Host website</div>
          <div className="mt-[0.5rem] text-[1.2rem] leading-snug text-white/65">
            {s.enabled ? "Live. Your PC can sign in and add clothes." : "Off. Nothing on the network can reach this Pi."}
          </div>
        </div>
        <div className="flex items-center justify-between">
          <Switch size="lg" label="Host website" checked={s.enabled} busy={busy} onChange={toggle} />
          <WifiIcon className="h-[2.6rem] w-[2.6rem]" style={{ opacity: s.enabled ? 1 : 0.3, transition: "opacity 0.5s", color: s.enabled ? "#6ee7b7" : "#fff" }} />
        </div>
      </div>

      <div className="glass-dark flex min-w-0 flex-1 flex-col rounded-[1.8rem] p-[1.6rem]">
        {s.enabled ? (
          <div key="on" className="fade flex min-h-0 flex-1 flex-col">
            <div className="text-[1.1rem] uppercase tracking-widest text-white/45">Open on your PC</div>
            <div className="no-scrollbar mt-[0.6rem] flex flex-col gap-[0.4rem] overflow-y-auto">
              {s.urls.map((u, i) => (
                <div key={u} className="pop truncate font-mono text-[1.45rem]" style={{ "--d": `${i * 90}ms`, color: i === 0 ? "#fff" : "rgba(255,255,255,0.6)" } as React.CSSProperties}>
                  {u}
                </div>
              ))}
            </div>
            <div className="mt-[0.8rem] text-[1.15rem] leading-snug text-white/55">
              Sign in with the password you chose here. Switch hosting off again when you&apos;re done.
            </div>
          </div>
        ) : (
          <div key="off" className="fade flex min-h-0 flex-1 flex-col">
            <div className="text-[1.5rem] font-medium">How it works</div>
            <ol className="mt-[0.6rem] list-decimal space-y-[0.35rem] pl-[1.8rem] text-[1.2rem] leading-snug text-white/65">
              <li>Switch hosting on.</li>
              <li>Open the address on your PC and sign in.</li>
              <li>Drop a photo of a clothing piece. Your PC cuts out the background, you check and confirm.</li>
            </ol>
          </div>
        )}

        <div className="mt-auto flex items-center justify-between gap-[1rem] pt-[0.8rem]">
          <div className="text-[1.15rem] text-rose-300">{!entry && err}</div>
          <button
            onClick={() => {
              setErr(null);
              setEntry("change");
            }}
            className="press glass rounded-full px-[1.5rem] py-[0.7rem] text-[1.25rem]"
          >
            {s.hasPassword ? "Change password" : "Set password"}
          </button>
        </div>
      </div>

      {entry && (
        <TextEntry
          title={entry === "enable" ? "Choose a password to enable hosting" : s.hasPassword ? "New password" : "Choose a password"}
          hint="At least 6 characters. You'll type it on your PC."
          secret
          minLength={6}
          submitLabel={entry === "enable" ? "Save & host" : "Save"}
          busy={busy}
          error={err}
          onSubmit={savePassword}
          onCancel={() => {
            setEntry(null);
            setErr(null);
          }}
        />
      )}
    </div>
  );
}
