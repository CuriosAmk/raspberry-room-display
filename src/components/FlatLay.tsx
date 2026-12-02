"use client";

import type { PublicItem } from "@/lib/outfit";

/** Neat "flat lay" arrangement: outer layer | top over bottom | shoes + extras */
export default function FlatLay({ items, animKey }: { items: PublicItem[]; animKey: string }) {
  const by = (c: string) => items.filter((i) => i.category === c);
  const outer = by("outer");
  const dress = by("dress");
  const tops = by("top");
  const bottoms = by("bottom");
  const shoes = by("shoes");
  const extras = by("accessory");

  const body = dress.length ? dress : [...tops, ...bottoms];
  const columns: PublicItem[][] = [];
  if (outer.length) columns.push(outer);
  if (body.length) columns.push(body);
  const side = [...shoes, ...extras];
  if (side.length) columns.push(side);

  let n = 0;
  return (
    <div
      key={animKey}
      className="flex h-full w-full gap-[0.4rem] rounded-[1.6rem] p-[1rem]"
      style={{
        background: "linear-gradient(145deg, #e7e3db 0%, #d3cec4 100%)",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.5), inset 0 -1.4rem 3rem rgba(0,0,0,0.08), 0 1rem 3rem rgba(0,0,0,0.35)",
      }}
    >
      {columns.map((col, ci) => (
        <div key={ci} className="flex min-w-0 flex-1 flex-col gap-[0.4rem]" style={{ flexGrow: col === side && col.length === 1 ? 0.75 : 1 }}>
          {col.map((item) => {
            const delay = 120 + n++ * 130;
            return (
              <div key={item.id} className="flex min-h-0 flex-1 items-center justify-center p-[0.3rem]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  draggable={false}
                  className="rise max-h-full max-w-full object-contain"
                  style={
                    {
                      "--d": `${delay}ms`,
                      "--r": `${(n % 2 ? -1 : 1) * 3}deg`,
                      filter: "drop-shadow(0 0.5rem 0.6rem rgba(0,0,0,0.28))",
                    } as React.CSSProperties
                  }
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
