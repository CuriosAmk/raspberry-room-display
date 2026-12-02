import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../globals.css";

export const metadata: Metadata = {
  title: "Wardrobe Studio",
  description: "Add clothes to your Raspberry Pi wardrobe.",
};

export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-ui="studio">
      <body>{children}</body>
    </html>
  );
}
