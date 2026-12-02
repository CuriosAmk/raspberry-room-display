"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import ClothingApp from "@/components/ClothingApp";
import { MoonIcon, SlidersIcon, TeeIcon, WeatherIcon, WifiIcon } from "@/components/icons";
import Panorama from "@/components/Panorama";
import SettingsApp from "@/components/SettingsApp";
import WeatherApp, { type WeatherState } from "@/components/WeatherApp";
import { api, inNightWindow, useNow } from "@/lib/client";
import type { Config } from "@/lib/settings";
import type { Weather } from "@/lib/weather";

type Screen = "clock" | "clothing" | "weather" | "settings";

const BASE_POS: Record<Screen, number> = { clock: 0, clothing: 0.45, weather: 0.75, settings: 1 };
const IDLE_BACK_MS = 90_000;
const MENU_IDLE_MS = 10_000;

export default function KioskApp({ initialConfig }: { initialConfig: Config }) {
  const now = useNow(1000);
  const [config, setConfig] = useState<Config>(initialConfig);
  const [screen, setScreen] = useState<Screen>("clock");
  const [leaving, setLeaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pan, setPan] = useState(0);
  const [weather, setWeather] = useState<WeatherState>({ weather: null, hasLocation: !!initialConfig.location, loaded: false });
  const [manualSleep, setManualSleep] = useState(false);
  const [awakeUntil, setAwakeUntil] = useState(0);
  const lastActivity = useRef(Date.now());

  /* ---------------- weather ---------------- */
  const loadWeather = useCallback(async () => {
    try {
      const r = await api<{ weather: Weather | null; hasLocation: boolean }>("/api/weather");
      setWeather({ weather: r.weather, hasLocation: r.hasLocation, loaded: true });
    } catch {
      setWeather((w) => ({ ...w, loaded: true }));
    }
  }, []);
  useEffect(() => {
    loadWeather();
    const id = setInterval(loadWeather, 15 * 60 * 1000);
    return () => clearInterval(id);
  }, [loadWeather]);

  /* ---------------- navigation ---------------- */
  const go = useCallback((next: Screen) => {
    setLeaving(true);
    setMenu(false);
    setTimeout(() => {
      setPan(0);
      setScreen(next);
      setLeaving(false);
    }, 280);
  }, []);

  // idle: close the dock after a while, return to the clock after a longer while
  useEffect(() => {
    const id = setInterval(() => {
      const idle = Date.now() - lastActivity.current;
      if (menu && idle > MENU_IDLE_MS) setMenu(false);
      if (screen !== "clock" && !leaving && idle > IDLE_BACK_MS) go("clock");
    }, 2000);
    return () => clearInterval(id);
  }, [menu, screen, leaving, go]);

  /* ---------------- night mode ---------------- */
  const nowMs = now?.getTime() ?? 0;
  const inWindow = now ? inNightWindow(now, config.nightStart, config.nightEnd) : false;
  const night = config.nightMode !== "none" && inWindow;
  const peeking = awakeUntil > nowMs;
  let alpha = 0;
  if (manualSleep) alpha = 1;
  else if (night) alpha = config.nightMode === "off" && !peeking ? 1 : config.dimLevel;

  const lastAlpha = useRef(0);
  const fadeSeconds = alpha < lastAlpha.current ? 0.6 : 6;
  useEffect(() => {
    lastAlpha.current = alpha;
  }, [alpha]);

  // hardware backlight (best effort, only does something on the real Pi)
  const hwLevel = alpha >= 1 ? 0 : +(1 - alpha * 0.6).toFixed(2);
  const firstHw = useRef(true);
  useEffect(() => {
    if (firstHw.current) {
      firstHw.current = false;
      if (hwLevel === 1) return;
    }
    const id = setTimeout(() => {
      api("/api/display", { method: "POST", json: { level: hwLevel } }).catch(() => {});
    }, 800);
    return () => clearTimeout(id);
  }, [hwLevel]);

  const wake = () => {
    if (manualSleep) setManualSleep(false);
    else setAwakeUntil(Date.now() + 20_000);
  };

  /* ---------------- render ---------------- */
  const pos = Math.min(1, Math.max(0, BASE_POS[screen] + (screen === "clock" && menu ? 0.1 : 0) + pan));
  const onPan = useCallback((o: number) => setPan(o), []);
  const onHostingChange = useCallback((v: boolean) => setConfig((c) => (c.remoteEnabled === v ? c : { ...c, remoteEnabled: v })), []);

  return (
    <div
      className="relative h-screen w-screen overflow-hidden"
      onPointerDownCapture={() => {
        lastActivity.current = Date.now();
        if (night && config.nightMode === "off" && !manualSleep) setAwakeUntil(Date.now() + 20_000);
      }}
    >
      <Panorama pos={pos} />

      <div key={screen} className={`absolute inset-0 ${leaving ? "screen-out" : "screen-in"}`}>
        {screen === "clock" && (
          <ClockScreen
            now={now}
            config={config}
            weather={weather.weather}
            menu={menu}
            onToggleMenu={() => setMenu((m) => !m)}
            onOpen={(s) => go(s)}
            onSleep={() => {
              setMenu(false);
              setTimeout(() => setManualSleep(true), 350);
            }}
          />
        )}
        {screen === "clothing" && <ClothingApp onBack={() => go("clock")} onPan={onPan} onHostingChange={onHostingChange} />}
        {screen === "weather" && <WeatherApp state={weather} onBack={() => go("clock")} onSettings={() => go("settings")} />}
        {screen === "settings" && (
          <SettingsApp config={config} onConfig={setConfig} onBack={() => go("clock")} onLocationChanged={loadWeather} />
        )}
      </div>

      {/* night veil: warm black, fades in slowly, lifts quickly */}
      <div
        className="fixed inset-0 z-50"
        style={{
          background: "rgb(5,2,2)",
          opacity: alpha,
          transition: `opacity ${fadeSeconds}s ease-in-out`,
          pointerEvents: alpha >= 1 ? "auto" : "none",
        }}
        onPointerDown={wake}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ClockScreen({
  now,
  config,
  weather,
  menu,
  onToggleMenu,
  onOpen,
  onSleep,
}: {
  now: Date | null;
  config: Config;
  weather: Weather | null;
  menu: boolean;
  onToggleMenu: () => void;
  onOpen: (s: Screen) => void;
  onSleep: () => void;
}) {
  const h = now?.getHours() ?? 0;
  const m = now?.getMinutes() ?? 0;
  const s = now?.getSeconds() ?? 0;
  const hh = config.use24h ? String(h).padStart(2, "0") : String(h % 12 || 12);
  const mm = String(m).padStart(2, "0");
  const date = now?.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const tiles: { key: string; label: string; icon: ReactNode; white?: boolean; action: () => void }[] = [
    { key: "clothing", label: "Outfit", white: true, icon: <TeeIcon className="h-[4.6rem] w-[4.6rem] text-black" />, action: () => onOpen("clothing") },
    {
      key: "weather",
      label: weather ? `${weather.temp}°` : "Weather",
      icon: <WeatherIcon kind={weather?.kind ?? "partly"} className="h-[4rem] w-[4rem]" />,
      action: () => onOpen("weather"),
    },
    { key: "sleep", label: "Sleep", icon: <MoonIcon className="h-[3.8rem] w-[3.8rem]" />, action: onSleep },
    { key: "settings", label: "Settings", icon: <SlidersIcon className="h-[3.8rem] w-[3.8rem]" />, action: () => onOpen("settings") },
  ];

  return (
    <div className="relative h-full w-full" onClick={onToggleMenu}>
      {/* clock block */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-center"
        style={{
          transform: menu ? "translate3d(0,-7.2rem,0) scale(0.58)" : "translate3d(0,0,0) scale(1)",
          transition: "transform 0.95s cubic-bezier(0.65,0,0.2,1)",
          willChange: "transform",
        }}
      >
        <div
          className="flex items-baseline font-extralight leading-none"
          style={{
            fontSize: "15.5rem",
            letterSpacing: "-0.03em",
            fontVariantNumeric: "tabular-nums",
            textShadow: "0 0.5rem 4rem rgba(0,0,0,0.35)",
            opacity: now ? 1 : 0,
            transition: "opacity 1.2s ease",
          }}
        >
          <span>{hh}</span>
          <span style={{ animation: "breathe 2s ease-in-out infinite", margin: "0 0.02em", transform: "translateY(-0.06em)" }}>:</span>
          <span>{mm}</span>
          {!config.use24h && <span className="ml-[0.8rem] text-[3rem] tracking-normal text-white/70">{h < 12 ? "AM" : "PM"}</span>}
        </div>

        <div className="mt-[1.2rem] flex items-center gap-[1.2rem] text-[2rem] text-white/85" style={{ textShadow: "0 0.2rem 1.2rem rgba(0,0,0,0.5)", opacity: now ? 1 : 0, transition: "opacity 1.6s ease" }}>
          <span>{date}</span>
          {weather && (
            <>
              <span className="text-white/40">·</span>
              <span className="flex items-center gap-[0.5rem]">
                <WeatherIcon kind={weather.kind} className="h-[2.4rem] w-[2.4rem]" />
                {weather.temp}°
              </span>
            </>
          )}
          {config.remoteEnabled && <WifiIcon className="h-[2.2rem] w-[2.2rem] text-emerald-300" style={{ animation: "breathe 3s ease-in-out infinite" }} />}
        </div>

        {config.showSeconds && (
          <div className="mt-[1.6rem] h-[0.3rem] w-[22rem] overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-white/80"
              style={{ width: `${((s + 1) / 60) * 100}%`, transition: s === 0 ? "none" : "width 1s linear" }}
            />
          </div>
        )}
      </div>

      {/* dock */}
      <div className="absolute inset-x-0 bottom-[1.6rem] flex justify-center gap-[1.6rem]" onClick={(e) => e.stopPropagation()} style={{ pointerEvents: menu ? "auto" : "none" }}>
        {tiles.map((t, i) => (
          <button
            key={t.key}
            onClick={t.action}
            tabIndex={menu ? 0 : -1}
            className="press flex flex-col items-center gap-[0.6rem]"
            style={
              {
                opacity: menu ? 1 : 0,
                transform: menu ? "translate3d(0,0,0) scale(1)" : "translate3d(0,3.4rem,0) scale(0.6)",
                transition: `transform 0.7s cubic-bezier(0.34,1.4,0.64,1) ${menu ? 160 + i * 70 : 0}ms, opacity 0.5s ease ${menu ? 160 + i * 70 : 0}ms`,
              } as CSSProperties
            }
          >
            <span
              className={`flex h-[8.2rem] w-[8.2rem] items-center justify-center rounded-[2.4rem] ${t.white ? "" : "glass"}`}
              style={t.white ? { background: "#fff", boxShadow: "0 0.8rem 2.4rem rgba(0,0,0,0.4)" } : undefined}
            >
              {t.icon}
            </span>
            <span className="text-[1.3rem] font-medium text-white/90" style={{ textShadow: "0 0.1rem 0.8rem rgba(0,0,0,0.6)" }}>
              {t.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
