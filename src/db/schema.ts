import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** Simple key/value store: config JSON, password hash, session secret ... */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const clothes = pgTable("clothes", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** key from the catalog, e.g. "tshirt", "jeans" */
  kind: text("kind").notNull(),
  /** top | bottom | outer | dress | shoes | accessory */
  category: text("category").notNull(),
  color: text("color").notNull().default("#808080"),
  warmth: integer("warmth").notNull().default(2),
  formality: integer("formality").notNull().default(1),
  /** false = in the laundry, never suggested */
  available: boolean("available").notNull().default(true),
  imageFile: text("image_file").notNull(),
  imageMime: text("image_mime").notNull().default("image/webp"),
  timesWorn: integer("times_worn").notNull().default(0),
  lastWorn: text("last_worn"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const outfitLog = pgTable("outfit_log", {
  id: serial("id").primaryKey(),
  day: text("day").notNull(),
  itemIds: text("item_ids").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
