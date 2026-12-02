"use client";

import { ChevronLeft, WeatherIcon } from "@/components/icons";
import type { Weather } from "@/lib/weather";

export type WeatherState = { weather: Weather | null; hasLocation: boolean; loaded: boolean };

export default function WeatherApp({ state, onBack, onSettings }: { state: WeatherState; onBack: () => void; onSettings: () => void }) {
  const w = state.weather;
  return (
    <div className="flex h-full flex-col px-[1.8rem] pb-[1.4rem] pt-[1.3rem]">
      <header className="mb-[1rem] flex shrink-0 items-center gap-[1.1rem]">
        <button onClick={onBack} aria-label="Back" className="press glass flex h-[3.6rem] w-[3.6rem] items-center justify-center rounded-full">
          <ChevronLeft className="h-[2rem] w-[2rem]" />
        </button>
        <div className="text-[1.6rem] font-semibold">{w?.city ?? "Weather"}</div>
      </header>

      {!w ? (
        <div className="pop flex flex-1 flex-col items-center justify-center gap-[1rem] text-center">
          <WeatherIcon kind="partly" className="h-[6rem] w-[6rem] opacity-70" />
          <div className="text-[1.4rem] text-white/70">
            {!state.loaded ? "Loading…" : state.hasLocation ? "Can't reach the weather service right now." : "No city set yet."}
          </div>
          {state.loaded && !state.hasLocation && (
            <button onClick={onSettings} className="press rounded-full bg-white px-[1.8rem] py-[0.9rem] text-[1.4rem] font-semibold text-slate-900">
              Choose city
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-[1.2rem]">
          <div className="glass pop flex flex-1 flex-col items-center justify-center rounded-[1.8rem] p-[1.2rem]">
            <WeatherIcon kind={w.kind} className="h-[7rem] w-[7rem]" style={{ animation: "breathe 5s ease-in-out infinite" }} />
            <div className="mt-[0.4rem] text-[7.5rem] font-extralight leading-none">{w.temp}°</div>
            <div className="mt-[0.5rem] text-[1.6rem]">{w.label}</div>
            <div className="mt-[0.3rem] text-[1.2rem] text-white/60">
              Feels {w.feels}° · Wind {w.wind} km/h · Rain {w.rain}%
            </div>
          </div>
          <div className="glass-dark flex w-[15rem] shrink-0 flex-col justify-between rounded-[1.8rem] p-[1rem]">
            {w.daily.slice(0, 5).map((d, i) => (
              <div key={d.date} className="rise flex items-center gap-[0.7rem]" style={{ "--d": `${150 + i * 80}ms` } as React.CSSProperties}>
                <div className="w-[3.2rem] text-[1.25rem] text-white/70">
                  {i === 0 ? "Today" : new Date(d.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short" })}
                </div>
                <WeatherIcon kind={d.kind} className="h-[2.2rem] w-[2.2rem]" />
                <div className="ml-auto text-[1.25rem]">
                  {d.max}° <span className="text-white/45">{d.min}°</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
