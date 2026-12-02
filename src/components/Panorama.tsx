"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/**
 * A procedurally generated, time-of-day aware mountain panorama.
 * - `pos` (0..1) pans the whole panorama horizontally with parallax between layers.
 * - sky / ridges / sun / moon / stars cross-fade smoothly as the day goes by.
 * - pointer movement adds a subtle, smoothed parallax tilt.
 * Only transforms + opacity are animated, so it stays smooth on a Pi 3B.
 */

type Palette = {
  top: string;
  mid: string;
  bottom: string;
  ridges: [string, string, string, string];
  body: string;
  stars: number;
};

const NIGHT: Palette = { top: "#050816", mid: "#0b1330", bottom: "#1b2650", ridges: ["#1f2a57", "#161f45", "#0f1735", "#080c1f"], body: "#e3ebff", stars: 1 };
const DAWN: Palette = { top: "#2b3a67", mid: "#c0728a", bottom: "#ffb27a", ridges: ["#9a6f92", "#725787", "#4d3f6e", "#2a2a4d"], body: "#fff0c4", stars: 0.15 };
const DAY: Palette = { top: "#2f7fd6", mid: "#77b7ee", bottom: "#d4ecf8", ridges: ["#93b8cc", "#719eb3", "#4d8290", "#2f6068"], body: "#fffbe0", stars: 0 };
const DUSK: Palette = { top: "#1e2a5e", mid: "#8a4a86", bottom: "#ff8a5b", ridges: ["#80517f", "#5a3d6d", "#3b2c58", "#211a3a"], body: "#ffd9a0", stars: 0.3 };

const STOPS: [number, Palette][] = [
  [0, NIGHT],
  [4.8, NIGHT],
  [6.4, DAWN],
  [8.4, DAY],
  [16.4, DAY],
  [18.6, DUSK],
  [20.6, NIGHT],
  [24, NIGHT],
];

function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number): string {
  const A = parse(a);
  const B = parse(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function paletteAt(hour: number): { [k: string]: string | number } {
  let i = 0;
  while (i < STOPS.length - 2 && hour >= STOPS[i + 1][0]) i++;
  const [h0, p0] = STOPS[i];
  const [h1, p1] = STOPS[i + 1];
  const t = Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)));
  const e = t * t * (3 - 2 * t);
  return {
    "--sky-top": mix(p0.top, p1.top, e),
    "--sky-mid": mix(p0.mid, p1.mid, e),
    "--sky-bottom": mix(p0.bottom, p1.bottom, e),
    "--ridge-1": mix(p0.ridges[0], p1.ridges[0], e),
    "--ridge-2": mix(p0.ridges[1], p1.ridges[1], e),
    "--ridge-3": mix(p0.ridges[2], p1.ridges[2], e),
    "--ridge-4": mix(p0.ridges[3], p1.ridges[3], e),
    "--body-color": mix(p0.body, p1.body, e),
    "--stars": +(p0.stars + (p1.stars - p0.stars) * e).toFixed(3),
  };
}

/* ---------- deterministic geometry ---------- */

const W = 3000;
const r1 = (n: number) => Math.round(n * 10) / 10;

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296;
    return a / 4294967296;
  };
}

function ridge(seed: number, base: number, amp: number, ridged: boolean) {
  const yAt = (x: number) => {
    if (ridged) {
      return (
        base -
        amp *
          (0.55 * Math.abs(Math.sin(x * 0.0021 + seed)) +
            0.3 * Math.abs(Math.sin(x * 0.0057 + seed * 2.3)) +
            0.15 * Math.sin(x * 0.017 + seed * 3.1) * 0.5 +
            0.08)
      );
    }
    return base - amp * (0.5 + 0.35 * Math.sin(x * 0.0031 + seed) + 0.15 * Math.sin(x * 0.0113 + seed * 1.7));
  };
  let d = `M0,400 L0,${r1(yAt(0))}`;
  for (let x = 20; x <= W; x += 20) d += ` L${x},${r1(yAt(x))}`;
  d += ` L${W},400 Z`;
  return { d, yAt };
}

function pines(yAt: (x: number) => number, seed: number) {
  const rand = rng(seed);
  let d = "";
  let x = 30;
  while (x < W - 30) {
    const w = 9 + rand() * 9;
    const h = 40 + rand() * 46;
    const y = yAt(x) + 3;
    const f = (a: number, b: number) => `${r1(x + a * w)},${r1(y - b * h)}`;
    d += `M${f(-1, 0)} L${f(-0.35, 0.35)} L${f(-0.7, 0.35)} L${f(-0.2, 0.7)} L${f(-0.45, 0.7)} L${f(0, 1)} L${f(0.45, 0.7)} L${f(0.2, 0.7)} L${f(0.7, 0.35)} L${f(0.35, 0.35)} L${f(1, 0)}Z `;
    x += 14 + rand() * 40;
  }
  return d;
}

function useGeometry() {
  return useMemo(() => {
    const far = ridge(1.3, 330, 250, true);
    const mid = ridge(4.1, 345, 190, true);
    const near = ridge(7.7, 352, 120, false);
    const front = ridge(2.2, 372, 60, false);
    const rand = rng(99);
    const stars = Array.from({ length: 70 }, (_, i) => ({
      x: r1(rand() * W),
      y: r1(rand() * 62),
      r: r1(0.5 + rand() * 1.1),
      tw: i % 6 === 0,
      delay: r1(rand() * 5),
    }));
    return { far: far.d, mid: mid.d, near: near.d, front: front.d, pines: pines(front.yAt, 5), stars };
  }, []);
}

/* ---------- component ---------- */

const EASE = "cubic-bezier(0.45, 0.05, 0.2, 1)";

function Layer({
  factor,
  pos,
  children,
  className = "",
  style,
}: {
  factor: number;
  pos: number;
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={`absolute left-0 top-0 h-full ${className}`}
      style={{
        width: "300vw",
        transform: `translate3d(calc(${r1(-pos * 200 * factor)}vw + var(--px, 0) * ${r1(-4 * factor)}vw), calc(var(--py, 0) * ${r1(-1.2 * factor)}vh), 0)`,
        transition: `transform 1.7s ${EASE}`,
        willChange: "transform",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function Cloud({ left, top, scale, anim, delay }: { left: number; top: number; scale: number; anim: string; delay: number }) {
  return (
    <div
      className="absolute"
      style={{
        left: `${left}vw`,
        top: `${top}%`,
        width: `${28 * scale}vw`,
        height: `${7 * scale}vw`,
        animation: `${anim} ${160 + delay * 20}s ease-in-out infinite alternate`,
        animationDelay: `-${delay * 17}s`,
        opacity: "calc(0.55 - var(--stars) * 0.4)",
        background:
          "radial-gradient(ellipse 34% 50% at 28% 62%, var(--cloud) 0%, transparent 100%), radial-gradient(ellipse 30% 70% at 52% 42%, var(--cloud) 0%, transparent 100%), radial-gradient(ellipse 38% 48% at 74% 64%, var(--cloud) 0%, transparent 100%)",
      }}
    />
  );
}

export default function Panorama({ pos = 0 }: { pos?: number }) {
  const geo = useGeometry();
  const rootRef = useRef<HTMLDivElement>(null);
  const [hour, setHour] = useState(12);

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setHour(d.getHours() + d.getMinutes() / 60);
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--px", String(+(e.clientX / window.innerWidth - 0.5).toFixed(3)));
        el.style.setProperty("--py", String(+(e.clientY / window.innerHeight - 0.5).toFixed(3)));
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, []);

  const vars = paletteAt(hour);

  // sun by day, moon by night: travels across the sky
  const isDay = hour >= 6 && hour < 19.5;
  const prog = isDay ? (hour - 6) / 13.5 : ((hour >= 19.5 ? hour - 19.5 : hour + 4.5) / 10.5);
  const bodyX = 12 + prog * 76; // vw
  const bodyY = 58 - Math.sin(prog * Math.PI) * 46; // % from top

  const rootStyle = {
    ...vars,
    "--cloud": "color-mix(in srgb, #ffffff 72%, var(--sky-bottom))",
    transition:
      "--sky-top 8s linear, --sky-mid 8s linear, --sky-bottom 8s linear, --ridge-1 8s linear, --ridge-2 8s linear, --ridge-3 8s linear, --ridge-4 8s linear, --body-color 8s linear, --stars 8s linear",
    background: "linear-gradient(to bottom, var(--sky-top) 0%, var(--sky-mid) 52%, var(--sky-bottom) 100%)",
  } as CSSProperties;

  const ridgeBox = (heightPct: number): CSSProperties => ({ position: "absolute", left: 0, bottom: 0, width: "100%", height: `${heightPct}%` });

  return (
    <div ref={rootRef} aria-hidden className="fixed inset-0 -z-10 overflow-hidden" style={rootStyle}>
      {/* stars */}
      <Layer factor={0.12} pos={pos} style={{ opacity: "var(--stars)" }}>
        <svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" className="absolute left-0 top-0 h-[70%] w-full">
          {geo.stars.map((s, i) => (
            <circle
              key={i}
              cx={s.x}
              cy={s.y}
              r={s.r}
              fill="#fff"
              style={s.tw ? { animation: `twinkle ${3 + s.delay}s ease-in-out infinite`, animationDelay: `${s.delay}s` } : { opacity: 0.8 }}
            />
          ))}
        </svg>
      </Layer>

      {/* sun / moon */}
      <Layer factor={0.08} pos={pos}>
        <div
          className="absolute rounded-full"
          style={{
            left: `${bodyX}vw`,
            top: `${bodyY}%`,
            width: "11vmin",
            height: "11vmin",
            marginLeft: "-5.5vmin",
            transition: "left 40s linear, top 40s linear",
            background: "radial-gradient(circle, var(--body-color) 0%, var(--body-color) 22%, color-mix(in srgb, var(--body-color) 40%, transparent) 38%, transparent 70%)",
            boxShadow: "0 0 8vmin 3vmin color-mix(in srgb, var(--body-color) 28%, transparent)",
          }}
        />
      </Layer>

      {/* clouds */}
      <Layer factor={0.22} pos={pos}>
        <Cloud left={8} top={14} scale={1.1} anim="drift" delay={1} />
        <Cloud left={70} top={26} scale={0.8} anim="drift-slow" delay={2} />
        <Cloud left={135} top={10} scale={1.3} anim="drift" delay={3} />
        <Cloud left={190} top={30} scale={0.9} anim="drift-slow" delay={4} />
        <Cloud left={250} top={16} scale={1.1} anim="drift" delay={5} />
      </Layer>

      {/* mountains, far -> near */}
      <Layer factor={0.35} pos={pos}>
        <svg viewBox={`0 0 ${W} 400`} preserveAspectRatio="none" style={ridgeBox(66)}>
          <path d={geo.far} style={{ fill: "var(--ridge-1)", transition: "fill 8s linear" }} />
        </svg>
      </Layer>
      <Layer factor={0.55} pos={pos}>
        <svg viewBox={`0 0 ${W} 400`} preserveAspectRatio="none" style={ridgeBox(54)}>
          <path d={geo.mid} style={{ fill: "var(--ridge-2)" }} />
        </svg>
      </Layer>

      {/* drifting mist between ridges */}
      <div
        className="absolute inset-x-0 bottom-0"
        style={{
          height: "36%",
          background: "linear-gradient(to top, color-mix(in srgb, var(--sky-bottom) 50%, transparent), transparent)",
        }}
      />

      <Layer factor={0.8} pos={pos}>
        <svg viewBox={`0 0 ${W} 400`} preserveAspectRatio="none" style={ridgeBox(40)}>
          <path d={geo.near} style={{ fill: "var(--ridge-3)" }} />
        </svg>
      </Layer>
      <Layer factor={1} pos={pos}>
        <svg viewBox={`0 0 ${W} 400`} preserveAspectRatio="none" style={ridgeBox(27)}>
          <path d={geo.front} style={{ fill: "var(--ridge-4)" }} />
          <path d={geo.pines} style={{ fill: "var(--ridge-4)" }} />
        </svg>
      </Layer>

      {/* vignette keeps the UI readable on bright skies */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.38) 100%), linear-gradient(to bottom, rgba(0,0,0,0.25), transparent 30%)",
        }}
      />
    </div>
  );
}
