import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;

const base = (p: P): P => ({
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  ...p,
});

/** Minimalistic black t-shirt, designed to sit on a white tile. */
export function TeeIcon(p: P) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...p}>
      <path d="M8.2 3.2 3 5.6a1 1 0 0 0-.5 1.3l1.6 3.6a1 1 0 0 0 1.3.5L7 10.4V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-9.6l1.6.6a1 1 0 0 0 1.3-.5l1.6-3.6a1 1 0 0 0-.5-1.3l-5.2-2.4c-.3 1.3-1.9 2.2-3.8 2.2S8.5 4.5 8.2 3.2Z" />
    </svg>
  );
}

export function SunIcon(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </svg>
  );
}
export function CloudIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 8.6 4.7 4.7 0 0 0 7 18Z" />
    </svg>
  );
}
export function PartlyIcon(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="8.5" cy="8.5" r="3" />
      <path d="M8.5 2.5v1.2M2.5 8.5h1.2M4.3 4.3l.9.9M12.7 4.3l-.9.9" />
      <path d="M9 20h8.5a3.5 3.5 0 0 0 .4-6.97 4.8 4.8 0 0 0-9.1 1.3A3.4 3.4 0 0 0 9 20Z" />
    </svg>
  );
}
export function RainIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 5.6 4.7 4.7 0 0 0 7 15Z" />
      <path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" />
    </svg>
  );
}
export function SnowIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
      <path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2" />
    </svg>
  );
}
export function StormIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 4.6 4.7 4.7 0 0 0 7 14Z" />
      <path d="m12.5 14-2 4h3l-2 4" />
    </svg>
  );
}
export function FogIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M4 9h16M3 13h14M6 17h14" />
    </svg>
  );
}

export function WeatherIcon({ kind, ...p }: P & { kind: string }) {
  switch (kind) {
    case "clear":
      return <SunIcon {...p} />;
    case "partly":
      return <PartlyIcon {...p} />;
    case "drizzle":
    case "rain":
      return <RainIcon {...p} />;
    case "snow":
      return <SnowIcon {...p} />;
    case "storm":
      return <StormIcon {...p} />;
    case "fog":
      return <FogIcon {...p} />;
    default:
      return <CloudIcon {...p} />;
  }
}

export function MoonIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
    </svg>
  );
}
export function SlidersIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}
export function ChevronLeft(p: P) {
  return (
    <svg {...base({ strokeWidth: 2, ...p })}>
      <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
    </svg>
  );
}
export function RefreshIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M20 11a8 8 0 0 0-14.3-4.2L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.2L20 15.5M20 20v-4.5h-4.5" />
    </svg>
  );
}
export function CheckIcon(p: P) {
  return (
    <svg {...base({ strokeWidth: 2.2, ...p })}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}
export function TrashIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />
    </svg>
  );
}
export function PlusIcon(p: P) {
  return (
    <svg {...base({ strokeWidth: 2, ...p })}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
export function WifiIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M2.5 9a15 15 0 0 1 19 0M5.5 12.5a10.5 10.5 0 0 1 13 0M8.6 16a6 6 0 0 1 6.8 0" />
      <circle cx="12" cy="19.2" r="1" fill="currentColor" />
    </svg>
  );
}
export function BackspaceIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M9 5h10a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 19 19H9l-6-7 6-7Z" />
      <path d="m12.5 9.5 5 5m0-5-5 5" />
    </svg>
  );
}
export function ShiftIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 4 4.5 12H9v7h6v-7h4.5L12 4Z" />
    </svg>
  );
}
export function UploadIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 16V4M7 9l5-5 5 5M5 15v4h14v-4" />
    </svg>
  );
}
export function SparkIcon(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />
    </svg>
  );
}
