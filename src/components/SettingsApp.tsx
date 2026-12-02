"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "@/components/icons";
import { Segmented, Switch, TextEntry } from "@/components/ui";
import { api, fmtMinutes, toMinutes } from "@/lib/client";
import type { Config } from "@/lib/settings";
import type { GeoResult } from "@/lib/weather";

function Row({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="glass-dark flex items-center justify-between gap-[1.2rem] rounded-[1.4rem] px-[1.4rem] py-[1.1rem]">
      <div className="min-w-0">
        <div className="text-[1.45rem] font-medium">{title}</div>
        {sub && <div className="text-[1.1rem] leading-snug text-white/50">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

function Stepper({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const step = (d: number) => onChange(fmtMinutes(toMinutes(value) + d));
  const b = "press flex h-[3.2rem] w-[3.2rem] items-center justify-center rounded-full text-[2rem] glass";
  return (
    <div className="flex items-center gap-[0.7rem]">
      <button className={b} onClick={() => step(-30)} aria-label="earlier">
        −
      </button>
      <div className="w-[5.6rem] text-center font-mono text-[1.8rem]">{value}</div>
      <button className={b} onClick={() => step(30)} aria-label="later">
        +
      </button>
    </div>
  );
}

export default function SettingsApp({
  config,
  onConfig,
  onBack,
  onLocationChanged,
}: {
  config: Config;
  onConfig: (c: Config) => void;
  onBack: () => void;
  onLocationChanged: () => void;
}) {
  const [search, setSearch] = useState<"closed" | "type" | "pick">("closed");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cfgRef = useRef(config);
  useEffect(() => {
    cfgRef.current = config;
  }, [config]);

  async function save(patch: Partial<Config>, debounce = false) {
    onConfig({ ...cfgRef.current, ...patch }); // optimistic: the screen reacts instantly
    const send = async () => {
      try {
        const r = await api<{ config: Config }>("/api/settings", { method: "PATCH", json: patch });
        onConfig(r.config);
      } catch {
        /* keep optimistic value */
      }
    };
    if (timer.current) clearTimeout(timer.current);
    if (debounce) timer.current = setTimeout(send, 450);
    else await send();
  }

  async function doSearch(q: string) {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ results: GeoResult[] }>(`/api/weather?q=${encodeURIComponent(q)}`);
      if (r.results.length === 0) setErr("No match – try another spelling.");
      else {
        setResults(r.results);
        setSearch("pick");
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col px-[1.8rem] pb-[0.6rem] pt-[1.3rem]">
      <header className="mb-[1rem] flex shrink-0 items-center gap-[1.1rem]">
        <button onClick={onBack} aria-label="Back" className="press glass flex h-[3.6rem] w-[3.6rem] items-center justify-center rounded-full">
          <ChevronLeft className="h-[2rem] w-[2rem]" />
        </button>
        <div className="text-[1.6rem] font-semibold">Settings</div>
      </header>

      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-[0.8rem] overflow-y-auto pb-[1.4rem]">
        <Row title="Night mode" sub={config.nightMode === "dim" ? "Screen gets dark, clock stays visible" : config.nightMode === "off" ? "Screen goes black – tap to peek for 20 s" : "Always bright"}>
          <Segmented
            value={config.nightMode}
            onChange={(v) => save({ nightMode: v })}
            options={[
              { value: "dim", label: "Dim" },
              { value: "off", label: "Off" },
              { value: "none", label: "Never" },
            ]}
          />
        </Row>

        {config.nightMode !== "none" && (
          <div className="screen-in flex flex-col gap-[0.8rem]">
            <Row title="Starts">
              <Stepper value={config.nightStart} onChange={(v) => save({ nightStart: v })} />
            </Row>
            <Row title="Wakes up">
              <Stepper value={config.nightEnd} onChange={(v) => save({ nightEnd: v })} />
            </Row>
            {config.nightMode === "dim" && (
              <Row title="Darkness" sub={`${Math.round(config.dimLevel * 100)}% at night`}>
                <input
                  type="range"
                  className="slider w-[16rem]"
                  min={20}
                  max={95}
                  value={Math.round(config.dimLevel * 100)}
                  onChange={(e) => save({ dimLevel: Number(e.target.value) / 100 }, true)}
                />
              </Row>
            )}
          </div>
        )}

        <Row title="24-hour clock">
          <Switch label="24-hour clock" checked={config.use24h} onChange={(v) => save({ use24h: v })} />
        </Row>
        <Row title="Seconds bar">
          <Switch label="Seconds bar" checked={config.showSeconds} onChange={(v) => save({ showSeconds: v })} />
        </Row>
        <Row title="City" sub={config.location?.name ?? "Used for weather and outfit choice"}>
          <button
            onClick={() => {
              setErr(null);
              setSearch("type");
            }}
            className="press glass shrink-0 rounded-full px-[1.5rem] py-[0.7rem] text-[1.3rem]"
          >
            {config.location ? "Change" : "Choose"}
          </button>
        </Row>
      </div>

      {search === "type" && (
        <TextEntry title="Search your city" hint="e.g. Vienna" submitLabel="Search" busy={busy} error={err} onSubmit={doSearch} onCancel={() => setSearch("closed")} />
      )}

      {search === "pick" && (
        <div className="fade fixed inset-0 z-40 flex flex-col p-[1.6rem]" style={{ background: "rgba(5,8,18,0.92)" }}>
          <div className="mb-[0.8rem] flex items-center justify-between">
            <div className="text-[1.6rem] font-semibold">Pick your city</div>
            <button onClick={() => setSearch("type")} className="press rounded-full bg-white/12 px-[1.4rem] py-[0.7rem] text-[1.3rem]">
              Back
            </button>
          </div>
          <div className="no-scrollbar flex flex-col gap-[0.6rem] overflow-y-auto">
            {results.map((r, i) => (
              <button
                key={`${r.lat}${r.lon}`}
                onClick={async () => {
                  await save({ location: r });
                  setSearch("closed");
                  onLocationChanged();
                }}
                className="press rise glass rounded-[1.2rem] px-[1.4rem] py-[1rem] text-left text-[1.45rem]"
                style={{ "--d": `${i * 60}ms` } as React.CSSProperties}
              >
                {r.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
