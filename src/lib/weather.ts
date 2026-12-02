export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export type DayForecast = {
  date: string;
  kind: WeatherKind;
  label: string;
  max: number;
  min: number;
  rain: number;
};

export type Weather = {
  city: string;
  temp: number;
  feels: number;
  kind: WeatherKind;
  label: string;
  isDay: boolean;
  max: number;
  min: number;
  rain: number;
  wind: number;
  daily: DayForecast[];
};

export function describe(code: number): { kind: WeatherKind; label: string } {
  if (code === 0) return { kind: "clear", label: "Clear" };
  if (code <= 2) return { kind: "partly", label: "Partly cloudy" };
  if (code === 3) return { kind: "cloudy", label: "Overcast" };
  if (code === 45 || code === 48) return { kind: "fog", label: "Fog" };
  if (code >= 51 && code <= 57) return { kind: "drizzle", label: "Drizzle" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { kind: "rain", label: "Rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: "snow", label: "Snow" };
  if (code >= 95) return { kind: "storm", label: "Thunderstorm" };
  return { kind: "cloudy", label: "Cloudy" };
}

type Loc = { name: string; lat: number; lon: number };

const cache = new Map<string, { at: number; data: Weather }>();
const TTL = 15 * 60 * 1000;

export async function getWeather(loc: Loc): Promise<Weather | null> {
  const key = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return { ...hit.data, city: loc.name };

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&forecast_days=5&timezone=auto`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) throw new Error(`weather ${res.status}`);
    const j = await res.json();
    const cur = describe(j.current.weather_code);
    const daily: DayForecast[] = j.daily.time.map((date: string, i: number) => {
      const d = describe(j.daily.weather_code[i]);
      return {
        date,
        kind: d.kind,
        label: d.label,
        max: Math.round(j.daily.temperature_2m_max[i]),
        min: Math.round(j.daily.temperature_2m_min[i]),
        rain: j.daily.precipitation_probability_max[i] ?? 0,
      };
    });
    const data: Weather = {
      city: loc.name,
      temp: Math.round(j.current.temperature_2m),
      feels: Math.round(j.current.apparent_temperature),
      kind: cur.kind,
      label: cur.label,
      isDay: j.current.is_day === 1,
      max: daily[0].max,
      min: daily[0].min,
      rain: daily[0].rain,
      wind: Math.round(j.current.wind_speed_10m),
      daily,
    };
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch {
    // serve stale data rather than nothing
    return hit ? { ...hit.data, city: loc.name } : null;
  }
}

export type GeoResult = { name: string; lat: number; lon: number };

export async function geocode(q: string): Promise<GeoResult[]> {
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`,
      { signal: AbortSignal.timeout(8000), cache: "no-store" },
    );
    if (!res.ok) return [];
    const j = await res.json();
    return (j.results ?? []).map((r: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }) => ({
      name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
      lat: r.latitude,
      lon: r.longitude,
    }));
  } catch {
    return [];
  }
}
