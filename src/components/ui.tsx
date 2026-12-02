"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BackspaceIcon, ShiftIcon } from "@/components/icons";

/** iOS-style switch with a springy knob. */
export function Switch({
  checked,
  onChange,
  busy,
  size = "md",
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  busy?: boolean;
  size?: "md" | "lg";
  label: string;
}) {
  const lg = size === "lg";
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!checked)}
      className="press relative shrink-0 rounded-full"
      style={{
        width: lg ? "7.2rem" : "4.8rem",
        height: lg ? "3.8rem" : "2.6rem",
        background: checked ? "linear-gradient(135deg,#34d399,#10b981)" : "rgba(255,255,255,0.22)",
        boxShadow: checked ? "0 0 1.6rem rgba(52,211,153,0.55)" : "inset 0 0 0 1px rgba(255,255,255,0.18)",
        transition: "background 0.45s, box-shadow 0.45s",
        opacity: busy ? 0.7 : 1,
      }}
    >
      <span
        className="absolute rounded-full bg-white"
        style={{
          top: "0.3rem",
          left: "0.3rem",
          width: lg ? "3.2rem" : "2rem",
          height: lg ? "3.2rem" : "2rem",
          transform: `translateX(${checked ? (lg ? "3.4rem" : "2.2rem") : "0"})`,
          transition: "transform 0.5s cubic-bezier(0.34,1.56,0.64,1)",
          boxShadow: "0 0.2rem 0.6rem rgba(0,0,0,0.35)",
        }}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="relative flex rounded-full p-[0.25rem]" style={{ background: "rgba(0,0,0,0.35)" }}>
      <div
        className="absolute rounded-full bg-white"
        style={{
          top: "0.25rem",
          bottom: "0.25rem",
          left: "0.25rem",
          width: `calc((100% - 0.5rem) / ${options.length})`,
          transform: `translateX(${idx * 100}%)`,
          transition: "transform 0.5s cubic-bezier(0.22,1,0.36,1)",
        }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className="relative z-10 flex-1 rounded-full px-[1.1rem] py-[0.7rem] text-[1.3rem] font-medium"
          style={{ color: o.value === value ? "#0b1020" : "rgba(255,255,255,0.8)", transition: "color 0.3s" }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* --------------------------- on-screen keyboard --------------------------- */

const ROWS_ALPHA = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const ROWS_SYM = ["1234567890", "!@#$%^&*()", "-_=+[]{};:", "'\",.<>/?\\|"];

/** Full-screen text entry with a touch keyboard (also accepts a real keyboard). */
export function TextEntry({
  title,
  hint,
  secret,
  minLength = 1,
  submitLabel = "OK",
  initial = "",
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  title: string;
  hint?: string;
  secret?: boolean;
  minLength?: number;
  submitLabel?: string;
  initial?: string;
  busy?: boolean;
  error?: string | null;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [shift, setShift] = useState(false);
  const [sym, setSym] = useState(false);
  const [reveal, setReveal] = useState(false);

  const valid = value.length >= minLength;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Backspace") setValue((v) => v.slice(0, -1));
      else if (e.key === "Enter") {
        if (value.length >= minLength && !busy) onSubmit(value);
      } else if (e.key === "Escape") onCancel();
      else if (e.key.length === 1) setValue((v) => (v.length < 80 ? v + e.key : v));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [value, minLength, busy, onSubmit, onCancel]);

  const type = (ch: string) => setValue((v) => (v.length < 80 ? v + (shift && !sym ? ch.toUpperCase() : ch) : v));
  const rows = sym ? ROWS_SYM : ROWS_ALPHA;

  const key = "press flex-1 rounded-[0.8rem] text-[1.7rem] font-medium flex items-center justify-center";
  const keyStyle = { background: "rgba(255,255,255,0.14)", height: "3.1rem" } as const;

  return (
    <div className="fixed inset-0 z-40 flex flex-col px-[2rem] pb-[1.2rem] pt-[1.2rem] fade" style={{ background: "rgba(5,8,18,0.9)" }}>
      <div className="mb-[0.8rem] flex items-center gap-[1.2rem]">
        <button onClick={onCancel} className="press rounded-full px-[1.4rem] py-[0.8rem] text-[1.4rem]" style={{ background: "rgba(255,255,255,0.12)" }}>
          Cancel
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[1.6rem] font-semibold">{title}</div>
          {(error || hint) && (
            <div className={`truncate text-[1.1rem] ${error ? "text-rose-300" : "text-white/55"}`}>{error || hint}</div>
          )}
        </div>
        <button
          disabled={!valid || busy}
          onClick={() => onSubmit(value)}
          className="press rounded-full px-[2rem] py-[0.8rem] text-[1.5rem] font-semibold text-slate-900 disabled:opacity-35"
          style={{ background: "#fff" }}
        >
          {busy ? "…" : submitLabel}
        </button>
      </div>

      <div
        className="mb-[0.9rem] flex h-[3.6rem] items-center rounded-[1rem] px-[1.2rem] text-[2rem]"
        style={{ background: "rgba(255,255,255,0.09)", border: "1px solid rgba(255,255,255,0.15)" }}
        onClick={() => secret && setReveal((r) => !r)}
      >
        <span className="min-w-0 flex-1 truncate font-mono tracking-wide">
          {secret && !reveal ? "•".repeat(value.length) : value}
          <span className="ml-[0.1rem] inline-block h-[2rem] w-[0.15rem] translate-y-[0.3rem] bg-white" style={{ animation: "breathe 1s infinite" }} />
        </span>
        {secret && <span className="text-[1.1rem] text-white/45">{reveal ? "hide" : "show"}</span>}
      </div>

      <div className="mt-auto flex flex-col gap-[0.5rem]">
        {rows.map((row, ri) => (
          <div key={row} className="flex gap-[0.45rem]" style={{ padding: ri === 2 ? "0 1.6rem" : ri === 3 ? "0 0" : 0 }}>
            {ri === 3 && (
              <button
                className={`${key} !flex-[1.5]`}
                style={{ ...keyStyle, background: shift ? "#fff" : keyStyle.background, color: shift ? "#0b1020" : undefined }}
                onClick={() => setShift((s) => !s)}
                aria-label="Shift"
              >
                <ShiftIcon className="h-[2rem] w-[2rem]" />
              </button>
            )}
            {row.split("").map((c) => (
              <button key={c} className={key} style={keyStyle} onClick={() => type(c)}>
                {shift && !sym ? c.toUpperCase() : c}
              </button>
            ))}
            {ri === 3 && (
              <button className={`${key} !flex-[1.5]`} style={keyStyle} onClick={() => setValue((v) => v.slice(0, -1))} aria-label="Backspace">
                <BackspaceIcon className="h-[2.1rem] w-[2.1rem]" />
              </button>
            )}
          </div>
        ))}
        <div className="flex gap-[0.45rem]">
          <button className={`${key} !flex-[1.6] !text-[1.3rem]`} style={keyStyle} onClick={() => setSym((s) => !s)}>
            {sym ? "ABC" : "?123"}
          </button>
          <button className={`${key} !flex-[5]`} style={keyStyle} onClick={() => type(" ")} aria-label="Space">
            &nbsp;
          </button>
          <button className={`${key} !flex-[1.6] !text-[1.3rem]`} style={keyStyle} onClick={() => type(".")}>
            .
          </button>
        </div>
      </div>
    </div>
  );
}

/** centred modal used by the studio; the kiosk uses sheets */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`glass-dark rounded-[1.4rem] ${className}`}>{children}</div>;
}
