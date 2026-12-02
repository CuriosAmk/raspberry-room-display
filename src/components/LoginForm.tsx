"use client";

import { useState } from "react";
import { TeeIcon, WifiIcon } from "@/components/icons";

export default function LoginForm({ hasPassword, remoteEnabled }: { hasPassword: boolean; remoteEnabled: boolean }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ready = remoteEnabled && hasPassword;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
      });
      if (res.ok) {
        window.location.href = "/studio";
        return;
      }
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setErr(j.error || "Sign-in failed");
    } catch {
      setErr("Can't reach the Pi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-[2rem]">
      <div className="glass-dark pop w-full max-w-[42rem] rounded-[2.4rem] p-[3.2rem] text-center">
        <div className="mx-auto mb-[1.8rem] flex h-[7.2rem] w-[7.2rem] items-center justify-center rounded-[2.2rem] bg-white text-black">
          <TeeIcon className="h-[4.6rem] w-[4.6rem]" />
        </div>
        <h1 className="text-[2.6rem] font-semibold">Wardrobe Studio</h1>

        {ready ? (
          <form onSubmit={submit} className="mt-[2.4rem] flex flex-col gap-[1.2rem] text-left">
            <label className="text-[1.2rem] uppercase tracking-widest text-white/50">Password</label>
            <input
              autoFocus
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="The password you set on the Pi"
              className="rounded-[1.3rem] bg-white/10 px-[1.6rem] py-[1.3rem] text-[1.7rem] outline-none focus:bg-white/15"
            />
            <div className="min-h-[2rem] text-[1.3rem] text-rose-300">{err}</div>
            <button
              disabled={busy || pw.length === 0}
              className="press rounded-full bg-white py-[1.3rem] text-[1.6rem] font-semibold text-slate-900 disabled:opacity-50"
            >
              {busy ? "Checking…" : "Sign in"}
            </button>
          </form>
        ) : (
          <div className="mt-[2rem] flex flex-col items-center gap-[1.2rem] text-[1.5rem] leading-snug text-white/70">
            <WifiIcon className="h-[3.6rem] w-[3.6rem] opacity-60" />
            {!hasPassword ? (
              <p>The Pi isn&apos;t set up yet. On its touchscreen open Outfit → Remote and choose a password.</p>
            ) : (
              <p>
                Hosting is switched <strong className="text-white">off</strong>. On the Pi&apos;s touchscreen open
                Outfit → Remote and flip the switch, then reload this page.
              </p>
            )}
            <button onClick={() => window.location.reload()} className="press glass mt-[0.6rem] rounded-full px-[2rem] py-[0.9rem] text-[1.4rem]">
              Reload
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
