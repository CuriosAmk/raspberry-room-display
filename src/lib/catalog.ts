/**
 * Shared (client + server) description of the clothing types we know about.
 * `clip` is the text prompt used by the in-browser classifier on the PC.
 */

export type Category = "top" | "bottom" | "outer" | "dress" | "shoes" | "accessory";

export type Kind = {
  key: string;
  label: string;
  category: Category;
  /** 0 (airy) .. 5 (very warm) */
  warmth: number;
  /** 0 (lounge) .. 4 (dressy) */
  formality: number;
  clip: string;
};

export const KINDS: Kind[] = [
  { key: "tshirt", label: "T-shirt", category: "top", warmth: 1, formality: 1, clip: "a t-shirt" },
  { key: "tank", label: "Tank top", category: "top", warmth: 0, formality: 0, clip: "a sleeveless tank top" },
  { key: "polo", label: "Polo shirt", category: "top", warmth: 1, formality: 2, clip: "a polo shirt" },
  { key: "shirt", label: "Shirt / blouse", category: "top", warmth: 2, formality: 3, clip: "a button-up dress shirt" },
  { key: "longsleeve", label: "Long sleeve", category: "top", warmth: 2, formality: 1, clip: "a long sleeve shirt" },
  { key: "sweater", label: "Sweater", category: "top", warmth: 4, formality: 2, clip: "a knitted sweater" },
  { key: "hoodie", label: "Hoodie", category: "top", warmth: 4, formality: 0, clip: "a hooded sweatshirt hoodie" },
  { key: "jeans", label: "Jeans", category: "bottom", warmth: 2, formality: 1, clip: "a pair of jeans" },
  { key: "trousers", label: "Trousers", category: "bottom", warmth: 2, formality: 3, clip: "a pair of trousers" },
  { key: "joggers", label: "Joggers", category: "bottom", warmth: 2, formality: 0, clip: "a pair of sweatpants" },
  { key: "shorts", label: "Shorts", category: "bottom", warmth: 0, formality: 0, clip: "a pair of shorts" },
  { key: "skirt", label: "Skirt", category: "bottom", warmth: 1, formality: 2, clip: "a skirt" },
  { key: "jacket", label: "Jacket", category: "outer", warmth: 3, formality: 1, clip: "a jacket" },
  { key: "raincoat", label: "Rain jacket", category: "outer", warmth: 2, formality: 0, clip: "a waterproof rain jacket" },
  { key: "coat", label: "Coat", category: "outer", warmth: 5, formality: 3, clip: "a long winter coat" },
  { key: "blazer", label: "Blazer", category: "outer", warmth: 2, formality: 4, clip: "a suit blazer" },
  { key: "cardigan", label: "Cardigan", category: "outer", warmth: 3, formality: 2, clip: "a cardigan" },
  { key: "dress", label: "Dress", category: "dress", warmth: 1, formality: 3, clip: "a dress" },
  { key: "sneakers", label: "Sneakers", category: "shoes", warmth: 1, formality: 1, clip: "a pair of sneakers" },
  { key: "boots", label: "Boots", category: "shoes", warmth: 3, formality: 2, clip: "a pair of boots" },
  { key: "sandals", label: "Sandals", category: "shoes", warmth: 0, formality: 0, clip: "a pair of sandals" },
  { key: "dressshoes", label: "Dress shoes", category: "shoes", warmth: 1, formality: 4, clip: "a pair of leather dress shoes" },
  { key: "cap", label: "Cap", category: "accessory", warmth: 0, formality: 0, clip: "a baseball cap" },
  { key: "beanie", label: "Beanie", category: "accessory", warmth: 3, formality: 0, clip: "a knitted beanie hat" },
  { key: "scarf", label: "Scarf", category: "accessory", warmth: 3, formality: 1, clip: "a scarf" },
];

export const CATEGORIES: { key: Category; label: string }[] = [
  { key: "top", label: "Tops" },
  { key: "bottom", label: "Bottoms" },
  { key: "outer", label: "Outerwear" },
  { key: "dress", label: "Dresses" },
  { key: "shoes", label: "Shoes" },
  { key: "accessory", label: "Extras" },
];

export function getKind(key: string): Kind | undefined {
  return KINDS.find((k) => k.key === key);
}

/* ---------- colour helpers ---------- */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  if (Number.isNaN(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** h: 0..360, s,l: 0..1 */
export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function colorName(hex: string): string {
  const { h, s, l } = hexToHsl(hex);
  if (l < 0.12) return "Black";
  if (l > 0.92 && s < 0.4) return "White";
  if (s < 0.12) return l < 0.3 ? "Charcoal" : l < 0.62 ? "Grey" : "Light grey";
  if (h >= 15 && h < 50 && l < 0.4) return "Brown";
  if (h >= 25 && h < 50 && s < 0.5 && l > 0.65) return "Beige";
  if (h < 15 || h >= 345) return l > 0.7 ? "Pink" : "Red";
  if (h < 40) return "Orange";
  if (h < 65) return "Yellow";
  if (h < 160) return l < 0.3 ? "Dark green" : "Green";
  if (h < 190) return "Teal";
  if (h < 250) return l < 0.3 ? "Navy" : "Blue";
  if (h < 290) return "Purple";
  return "Pink";
}
