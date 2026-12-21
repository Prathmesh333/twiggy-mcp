import pg from "pg";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { z } from "zod";
export const digest = (x: string | Buffer) =>
  createHash("sha256").update(x).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export function pool() {
  if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}
export async function tx<T>(db: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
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
export async function migrate(db: pg.Pool) {
  const sql = await readFile("schema.sql", "utf8");
  await tx(db, async (c) => {
    await c.query("select pg_advisory_xact_lock(789123)");
    await c.query(sql);
  });
}
export async function seed(db: pg.Pool) {
  const file = await readFile(process.env.DATASET_PATH || "twiggy-v1.zip");
  if (
    digest(file) !==
    "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
  )
    throw Error("Unexpected dataset");
  const zip = unzipSync(file);
  const load = (name: string) =>
    JSON.parse(
      Buffer.from(zip["twiggy_genie_v1/" + name + ".json"]).toString(),
    );
  const rs = z.array(restaurant).length(120).parse(load("restaurants"));
  const ds = z.array(dish).length(3000).parse(load("dishes"));
  if (rs.some((r) => ds.filter((d) => d.restaurant_id === r.id).length !== 25))
    throw Error("Invalid menu");
  await tx(db, async (c) => {
    await c.query(
      "insert into restaurants select x->>'id',x->>'city',x from jsonb_array_elements($1) x on conflict(id) do update set city=excluded.city,data=excluded.data",
      [JSON.stringify(rs)],
    );
    await c.query(
      "insert into dishes select x->>'id',x->>'restaurant_id',x from jsonb_array_elements($1) x on conflict(id) do update set restaurant_id=excluded.restaurant_id,data=excluded.data",
      [JSON.stringify(ds)],
    );
  });
}
