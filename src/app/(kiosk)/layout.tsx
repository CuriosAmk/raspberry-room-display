import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "../globals.css";

export const metadata: Metadata = {
  title: "Room Clock",
  description: "Digital clock and outfit of the day on a Raspberry Pi.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#05070f",
};

export default function KioskLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-ui="kiosk">
      <body>{children}</body>
    </html>
  );
}
