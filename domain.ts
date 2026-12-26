import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
export const digest = (x: string | Buffer) =>
  createHash("sha256").update(x).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export const cities = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
]);
export const labels = z.enum([
  "tree_nut",
  "dairy",
  "egg",
  "soy",
  "gluten",
  "peanut",
  "shellfish",
]);
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const allergens = z
  .array(z.string().trim().toLowerCase())
  .max(30)
  .transform((xs) => [
    ...new Set(
      xs.flatMap((x) =>
        ["nuts", "nut"].includes(x)
          ? ["tree_nut", "peanut"]
          : [x.replace(/ /g, "_").replace(/^(peanut|tree_nut|egg)s$/, "$1")],
      ),
    ),
  ])
  .pipe(z.array(labels));
export const base = z.strictObject({
  city: z
    .string()
    .transform((x) => (x === "Bangalore" ? "Bengaluru" : x))
    .pipe(cities),
  budget: z.int().positive(),
  diet,
  allergens,
});
export const profile = base.extend({
  address: z.string().trim().min(1).max(500),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const common = { name: z.string(), rating: z.number().min(0).max(5) };
export const restaurant = z.object({
  ...common,
  id: z.string().regex(/^R\d{3}$/),
  city: cities,
  cuisine: z.string(),
  lat: profile.shape.lat,
  lng: profile.shape.lng,
  is_open: z.boolean(),
  open_hours: z.string(),
  price_band: z.int(),
});
export const dish = z.object({
  ...common,
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  price: z.int().positive(),
  prep_minutes: z.int().positive(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  allergens: z.array(labels),
  spice_level: z.int().min(0).max(5),
  jain_friendly: z.boolean(),
});
export type Restaurant = z.infer<typeof restaurant>;
export type Dish = z.infer<typeof dish>;
export type Profile = z.infer<typeof profile>;
